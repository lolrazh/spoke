import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

try:
    import mlx.core as mx
    import numpy as np
    from mlx_audio.stt.models.cohere_asr_v2 import cohere_asr_v2
    from mlx_audio.stt.models.cohere_asr_v2.cohere_asr_v2 import Model

    import cohere_fast
    from cohere_fast import CHUNK_SAMPLES, FastCohere, next_chunk_end
except ImportError:
    mx = None


class FakeTokenizer:
    def encode(self, text, add_special_tokens=False):
        return type("Encoding", (), {"ids": [5, 6, 7, 8, 9]})()

    def decode(self, tokens, skip_special_tokens=True):
        return " ".join(map(str, tokens))


def tiny_model(eos_token_id=3, max_positions=400):
    """Random weights in the real architecture. No download needed."""
    shared = {
        "num_attention_heads": 2,
        "rms_norm_eps": 1e-6,
        "rope_parameters": {"rope_theta": 10000.0},
        "attention_bias": False,
    }
    mx.random.seed(0)
    model = Model(
        {
            "vocab_size": 64,
            "eos_token_id": eos_token_id,
            "decoder_start_token_id": 4,
            "encoder_config": {
                **shared,
                "hidden_size": 32,
                "num_hidden_layers": 5,
                "intermediate_size": 48,
                "mlp_bias": True,
                "convolution_bias": True,
                "conv_kernel_size": 9,
                "subsampling_factor": 8,
                "subsampling_conv_channels": 8,
                "subsampling_conv_kernel_size": 3,
                "subsampling_conv_stride": 2,
                "num_mel_bins": 128,
            },
            "decoder_config": {
                **shared,
                "vocab_size": 64,
                "hidden_size": 32,
                "encoder_hidden_size": 32,
                "num_hidden_layers": 2,
                "num_key_value_heads": 1,
                "intermediate_size": 48,
                "mlp_bias": False,
                "max_position_embeddings": max_positions,
            },
        }
    )
    model.eval()
    mx.eval(model.parameters())
    model._tokenizer = FakeTokenizer()
    return model


@unittest.skipIf(mx is None, "requires mlx-audio with Cohere Transcribe 2.0")
class FastCohereTests(unittest.TestCase):
    def assert_same(self, model, audio, language="en"):
        expected = model.generate(
            mx.array(audio), language=language, transcript_mode="clean"
        )
        actual = FastCohere(model).transcribe(
            audio, language=language, transcript_mode="clean"
        )
        self.assertEqual(actual, expected.text)
        return expected

    def audio(self, samples):
        return np.random.default_rng(1).normal(0, 0.1, samples).astype(np.float32)

    def test_matches_library_past_one_full_cache(self):
        # An unreachable end token decodes to the 400-position limit, so the
        # 256-slot cache has to grow.
        result = self.assert_same(tiny_model(eos_token_id=-1), self.audio(20_000))
        self.assertEqual(result.generation_tokens, 394)

    def test_stops_at_the_end_token(self):
        model = tiny_model(eos_token_id=-1)
        audio = self.audio(20_000)
        first = model.generate(mx.array(audio), transcript_mode="clean").text.split()
        model.config.eos_token_id = int(first[-1])
        result = self.assert_same(model, audio)
        self.assertLess(result.generation_tokens, 394)

    def test_long_audio_uses_the_same_chunks(self):
        audio = self.audio(CHUNK_SAMPLES * 2 + 5_000)
        audio[31 * 16_000 : 31 * 16_000 + 4_000] = 0
        waveform = mx.array(audio)
        self.assertEqual(next_chunk_end(waveform, 0), 31 * 16_000)
        self.assertEqual(next_chunk_end(waveform, 60 * 16_000), len(audio))
        model = tiny_model(eos_token_id=-1, max_positions=30)
        self.assertEqual(len(self.assert_same(model, audio, "ja").segments), 3)

    def test_audio_shorter_than_a_frame_is_empty(self):
        fast = FastCohere(tiny_model())
        for samples in (0, 100):
            self.assertEqual(
                fast.transcribe(
                    self.audio(samples), language="en", transcript_mode="clean"
                ),
                "",
            )

    def test_linear_convolution_matches_the_original(self):
        config = SimpleNamespace(
            hidden_size=32, conv_kernel_size=9, convolution_bias=True
        )
        original = cohere_asr_v2.Convolution(config)
        linear = cohere_fast.LinearConvolution(config)
        linear.depthwise_conv = original.depthwise_conv
        linear.norm = original.norm
        for name in ("pointwise_conv1", "pointwise_conv2"):
            source, target = getattr(original, name), getattr(linear, name)
            target.weight, target.bias = source.weight[:, 0, :], source.bias
        original.eval()
        linear.eval()
        x, valid = mx.random.normal((1, 20, 32)), mx.ones((1, 20), dtype=mx.bool_)
        self.assertTrue(
            mx.allclose(original(x, valid), linear(x, valid), atol=1e-5).item()
        )

    def test_loads_both_checkpoint_layouts(self):
        original = cohere_asr_v2.Convolution
        for config, expected in (
            ({}, original),
            ({"pointwise_layers": "linear"}, cohere_fast.LinearConvolution),
        ):
            seen = []
            with (
                self.subTest(config=config),
                tempfile.TemporaryDirectory() as folder,
                mock.patch.object(
                    cohere_fast,
                    "load",
                    lambda *_args, **_options: seen.append(cohere_asr_v2.Convolution),
                ),
            ):
                (Path(folder) / "config.json").write_text(json.dumps(config))
                cohere_fast.load_model(folder)
                self.assertEqual(seen, [expected])
                self.assertIs(cohere_asr_v2.Convolution, original)


if __name__ == "__main__":
    unittest.main()
