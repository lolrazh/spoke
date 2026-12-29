"""Loader and faster transcription loop for Cohere Transcribe 2.0.

mlx-audio waits for the GPU after every encoder layer and every token, and
rebuilds the decoder graph from Python each time. This runs the same weights
with a compiled decoder step, and prepares the next token while the current one
is still being computed. The text is the same.
"""

from __future__ import annotations

import json
from pathlib import Path

import mlx.core as mx
import mlx.nn as nn
from mlx_audio.stt import load
from mlx_audio.stt.models.cohere_asr_v2 import cohere_asr_v2
from mlx_audio.stt.models.cohere_asr_v2.alignment import (
    _is_chinese_or_japanese_script,
)

SAMPLE_RATE = 16_000
# Long audio is split at its quietest 100 ms between 30 and 35 seconds, as in
# mlx-audio.
CHUNK_SAMPLES = 35 * SAMPLE_RATE
SEARCH_SAMPLES = 5 * SAMPLE_RATE
WINDOW_SAMPLES = 1600
MAX_TOKENS = 1024
# Decoder cache slots. A full cache doubles, which compiles the step once more.
CACHE_SIZE = 256
# Encoder layers sent to the GPU at a time. More layers use more memory.
ENCODER_EVAL_INTERVAL = 4


class LinearConvolution(cohere_asr_v2.Convolution):
    """The encoder convolution with its width-1 convolutions as Linear layers.

    The maths is the same, but MLX can only quantize the Linear form.
    """

    def __init__(self, config) -> None:
        super().__init__(config)
        size, bias = config.hidden_size, config.convolution_bias
        self.pointwise_conv1 = nn.Linear(size, 2 * size, bias=bias)
        self.pointwise_conv2 = nn.Linear(size, size, bias=bias)


def load_model(weights_dir: str | Path):
    """Load Spoke's 6-bit checkpoint, or the 8-bit one it replaces.

    An existing install keeps its 8-bit files until the new ones have arrived.
    """
    config = json.loads((Path(weights_dir) / "config.json").read_text())
    if config.get("pointwise_layers") != "linear":
        return load(str(weights_dir), lazy=False)

    original = cohere_asr_v2.Convolution
    cohere_asr_v2.Convolution = LinearConvolution
    try:
        return load(str(weights_dir), lazy=False, strict=True)
    finally:
        cohere_asr_v2.Convolution = original


def next_chunk_end(waveform: mx.array, position: int) -> int:
    end = position + CHUNK_SAMPLES
    if end >= waveform.shape[0]:
        return waveform.shape[0]
    start = end - SEARCH_SAMPLES
    # The last window is left out because mlx-audio never considers it.
    count = SEARCH_SAMPLES // WINDOW_SAMPLES - 1
    windows = waveform[start : start + count * WINDOW_SAMPLES].reshape(count, -1)
    return start + int(mx.argmin(mx.mean(windows**2, axis=1)).item()) * WINDOW_SAMPLES


class FastCohere:
    def __init__(self, model) -> None:
        self.model = model
        self.encoder = model.model["encoder"]
        self.decoder = model.model["decoder"]
        self.dtype = self.encoder.subsampler.layers[0].weight.dtype
        self._step = mx.compile(self._decode_step)

    def transcribe(self, audio, *, language: str, transcript_mode: str) -> str:
        waveform = mx.array(audio, dtype=mx.float32)
        prompt = self.model.prompt_tokens(language, transcript_mode)
        texts = []
        position = 0
        while position < waveform.shape[0]:
            end = next_chunk_end(waveform, position)
            memory = self._encode(waveform[position:end])
            if memory is not None:
                tokens = self._decode(prompt, memory)
                texts.append(
                    self.model._tokenizer.decode(
                        tokens, skip_special_tokens=True
                    ).strip()
                )
            position = end

        no_space = language in ("ja", "zh") or (
            language == "auto" and _is_chinese_or_japanese_script("".join(texts))
        )
        return ("" if no_space else " ").join(texts)

    def _encode(self, waveform: mx.array) -> mx.array | None:
        frames = waveform.shape[0] // self.model._frontend.config.hop_length
        features, lengths = self.model._frontend([waveform])
        x, _ = self.encoder.subsampler(features.astype(self.dtype), lengths)

        # Drop the padded last frame, which mlx-audio masks out in every layer.
        for layer in self.encoder.subsampler.layers:
            if "stride" in layer and layer.stride[0] != 1:
                frames = (frames - 1) // layer.stride[0] + 1
        if frames <= 0:
            return None
        x = x[:, :frames]
        valid = mx.ones((1, frames), dtype=mx.bool_)
        for index, layer in enumerate(self.encoder.layers, start=1):
            x = layer(x, valid)
            if index % ENCODER_EVAL_INTERVAL == 0:
                mx.async_eval(x)
        return self.decoder.proj(self.encoder.out_norm(x))

    def _decode(self, prompt: list[int], memory: mx.array) -> list[int]:
        cross = [self._cross_keys_values(layer, memory) for layer in self.decoder.layers]
        attention = self.decoder.layers[0].self_attn
        shape = (1, attention.kv_heads, CACHE_SIZE, attention.head_dim)
        caches = [
            (mx.zeros(shape, memory.dtype), mx.zeros(shape, memory.dtype))
            for _ in self.decoder.layers
        ]
        offset = 0

        def step(ids: mx.array) -> mx.array:
            nonlocal caches, offset
            if offset + ids.shape[1] > caches[0][0].shape[2]:
                caches = [
                    tuple(mx.concatenate([x, mx.zeros_like(x)], axis=2) for x in pair)
                    for pair in caches
                ]
            token, caches = self._step(ids, cross, caches, mx.array([offset]))
            offset += ids.shape[1]
            mx.async_eval(token)
            return token

        limit = min(
            MAX_TOKENS,
            self.model.config.decoder_config.get("max_position_embeddings", 4096)
            - len(prompt),
        )
        tokens: list[int] = []
        current = step(mx.array([prompt]))
        while len(tokens) < limit:
            following = step(current[:, None])
            token = int(current.item())
            if token == self.model.config.eos_token_id:
                break
            tokens.append(token)
            current = following
        return tokens

    @staticmethod
    def _cross_keys_values(layer, memory: mx.array) -> tuple[mx.array, mx.array]:
        attention = layer.encoder_attn
        shape = (1, -1, attention.kv_heads, attention.head_dim)
        keys = attention.k_norm(attention.k_proj(memory).reshape(shape))
        values = attention.v_proj(memory).reshape(shape)
        return keys.transpose(0, 2, 1, 3), values.transpose(0, 2, 1, 3)

    def _decode_step(self, ids, cross, caches, offset):
        count = ids.shape[1]
        slots = mx.arange(caches[0][0].shape[2])
        mask = slots[None, :] <= (offset + mx.arange(count))[:, None]
        x = self.decoder.embed_tokens(ids)
        updated = []
        for layer, (cross_keys, cross_values), (keys, values) in zip(
            self.decoder.layers, cross, caches
        ):
            attention = layer.self_attn
            hidden = layer.input_layernorm(x)
            own = (1, count, attention.kv_heads, attention.head_dim)
            q = self._queries(attention, hidden)
            k = attention.k_norm(attention.k_proj(hidden).reshape(own))
            v = attention.v_proj(hidden).reshape(own).transpose(0, 2, 1, 3)
            q = attention.rope(q, offset=offset)
            k = attention.rope(k.transpose(0, 2, 1, 3), offset=offset)
            keys = mx.slice_update(keys, k, offset, axes=(2,))
            values = mx.slice_update(values, v, offset, axes=(2,))
            updated.append((keys, values))
            x = x + self._attend(attention, q, keys, values, mask)

            attention = layer.encoder_attn
            q = self._queries(attention, layer.post_attention_layernorm(x))
            x = x + self._attend(attention, q, cross_keys, cross_values, None)
            x = x + layer.mlp(layer.final_layernorm(x))

        last = self.decoder.norm(x[:, -1:])
        if self.model.config.tie_word_embeddings:
            logits = self.decoder.embed_tokens.as_linear(last)
        else:
            logits = self.model.proj_out(last)
        return mx.argmax(logits[:, -1], axis=-1), updated

    @staticmethod
    def _queries(attention, x: mx.array) -> mx.array:
        shape = (1, x.shape[1], attention.heads, attention.head_dim)
        return attention.q_norm(attention.q_proj(x).reshape(shape)).transpose(0, 2, 1, 3)

    @staticmethod
    def _attend(attention, q, k, v, mask) -> mx.array:
        y = mx.fast.scaled_dot_product_attention(
            q, k, v, scale=attention.scale, mask=mask
        )
        return attention.o_proj(y.transpose(0, 2, 1, 3).reshape(1, q.shape[2], -1))
