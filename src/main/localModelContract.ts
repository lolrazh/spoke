/**
 * Local model registry.
 *
 * Each selectable on-device ASR model is described by a download manifest
 * (files + URLs + SHA256 for integrity) plus UI-facing metadata. The model
 * manager reads this registry by modelId; nothing else should hardcode a
 * single model.
 */

import type {
  LocalModelFamily,
  LocalModelInfo,
  ModelManifest,
} from "../types/shared";

export const LOCAL_MODEL_MANIFEST_VERSION = 1;

function hfResolveBase(modelId: string, version: string): string {
  return `https://huggingface.co/${modelId}/resolve/${version}`;
}

function totalBytes(manifest: ModelManifest): number {
  return manifest.files.reduce((sum, file) => sum + file.size, 0);
}

// ── Whisper large-v3 turbo (4-bit) ────────────────────────────────────

const WHISPER_ID = "spokedotso/whisper-large-v3-turbo-4bit";
const WHISPER_VERSION = "7bf3b66db8320cbf31d31a9e8a9d4a453bc62f52";
const WHISPER_BASE = hfResolveBase(WHISPER_ID, WHISPER_VERSION);

const WHISPER_MANIFEST: ModelManifest = {
  manifestVersion: LOCAL_MODEL_MANIFEST_VERSION,
  family: "whisper",
  modelId: WHISPER_ID,
  displayName: "Whisper Large-v3 Turbo",
  version: WHISPER_VERSION,
  files: [
    {
      role: "config",
      path: "config.json",
      url: `${WHISPER_BASE}/config.json`,
      sha256:
        "538e24557b8f9bc504700add5e7bbe32087c2353001ff563e64772ad4398671a",
      size: 341,
    },
    {
      role: "weights",
      path: "weights.safetensors",
      url: `${WHISPER_BASE}/model.safetensors`,
      sha256:
        "e2d6146b49644c13ed7467060d3c43c402bbdfca1f01f1c21f6fbeda23b6567e",
      size: 463462982,
    },
    {
      role: "tokenizer",
      path: "multilingual.tiktoken",
      url: `${WHISPER_BASE}/multilingual.tiktoken`,
      sha256:
        "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126",
      size: 816730,
    },
  ],
};

// ── Cohere Transcribe (4-bit) ─────────────────────────────────────────

const COHERE_ID = "spokedotso/cohere-transcribe-03-2026-mlx-4bit";
const COHERE_VERSION = "064e51eab6db47066cbeaa85e2894b5691bd8d12";
const COHERE_BASE = hfResolveBase(COHERE_ID, COHERE_VERSION);

// Cohere loads through mlx-speech's CohereAsrModel.from_path(), which expects
// the full processor + tokenizer set alongside the weights, so all files are
// downloaded verbatim (no rename, unlike Whisper's model->weights mapping).
const COHERE_MANIFEST: ModelManifest = {
  manifestVersion: LOCAL_MODEL_MANIFEST_VERSION,
  family: "cohere",
  modelId: COHERE_ID,
  displayName: "Cohere Transcribe 03-2026",
  version: COHERE_VERSION,
  files: [
    {
      role: "config",
      path: "config.json",
      url: `${COHERE_BASE}/config.json`,
      sha256:
        "c9f2934c33c22014a339d2451493c72f2fddff289ca83c62cd07c6502fcc092d",
      size: 1218,
    },
    {
      role: "weights",
      path: "model.safetensors",
      url: `${COHERE_BASE}/model.safetensors`,
      sha256:
        "ae947c13ba1cb8ce24c8bf72ded2520dcda1894ebf5a54fbb803c03bc28ef7fb",
      size: 1505759837,
    },
    {
      role: "tokenizer",
      path: "tokenizer.json",
      url: `${COHERE_BASE}/tokenizer.json`,
      sha256:
        "780ccca2de2ccd289971b1fb7d4f0b5ec2dc908872f6e350181c7eba9db3fa9f",
      size: 1816694,
    },
    {
      role: "tokenizer",
      path: "tokenizer.model",
      url: `${COHERE_BASE}/tokenizer.model`,
      sha256:
        "6d21e6a83b2d0d3e1241a7817e4bef8eb63bcb7cfe4a2675af9a35ff3bbf0e14",
      size: 492827,
    },
    {
      role: "aux",
      path: "tokenizer_config.json",
      url: `${COHERE_BASE}/tokenizer_config.json`,
      sha256:
        "b462e16e04c9dbae82289b6ef9b080d8dbad331586ece3ebded0bd09996db636",
      size: 48138,
    },
    {
      role: "aux",
      path: "generation_config.json",
      url: `${COHERE_BASE}/generation_config.json`,
      sha256:
        "a4837377b5696b1d04033536f25a6d0a11d5e613c6d7d75bf20ffc463ae642c6",
      size: 234,
    },
    {
      role: "aux",
      path: "preprocessor_config.json",
      url: `${COHERE_BASE}/preprocessor_config.json`,
      sha256:
        "9f297d330646ecc8ebb9dc5784f48b7c35b118c913e306a1ccd0192f2c976332",
      size: 420,
    },
    {
      role: "aux",
      path: "processor_config.json",
      url: `${COHERE_BASE}/processor_config.json`,
      sha256:
        "d5eff85971bab7f42480856f8fb397d8dd966858d67049def99aa8a665aa87d5",
      size: 131,
    },
    {
      role: "aux",
      path: "special_tokens_map.json",
      url: `${COHERE_BASE}/special_tokens_map.json`,
      sha256:
        "1814ce01458ff6a72b04a6618e75f18ce627be4dc17619cd3a7cd7f71e137f0f",
      size: 4091,
    },
  ],
};

// ── Cohere Transcribe 2.0 Nano (8-bit) ───────────────────────────────

const COHERE_NANO_ID = "spokedotso/cohere-transcribe-2.0-nano-mlx-8bit";
const COHERE_NANO_VERSION = "4ac796e8038c6f3e92c557b956800de49f93c5d7";
const COHERE_NANO_BASE = hfResolveBase(COHERE_NANO_ID, COHERE_NANO_VERSION);

// Loads through mlx-audio. The upstream repo also ships an alignment tokenizer
// for word timestamps, which dictation does not use.
const COHERE_NANO_MANIFEST: ModelManifest = {
  manifestVersion: LOCAL_MODEL_MANIFEST_VERSION,
  family: "cohere-nano",
  modelId: COHERE_NANO_ID,
  displayName: "Cohere Transcribe 2.0 Nano",
  version: COHERE_NANO_VERSION,
  files: [
    {
      role: "config",
      path: "config.json",
      url: `${COHERE_NANO_BASE}/config.json`,
      sha256:
        "1d19bb6e8606415cc7471971fc8dd9fb06793167c2205a926584f1e98a73bc59",
      size: 2422,
    },
    {
      role: "weights",
      path: "model.safetensors",
      url: `${COHERE_NANO_BASE}/model.safetensors`,
      sha256:
        "f2f6c7d47702ff49b4b17d94f1876d92e136d6abfd74cc2364ddf0769764790f",
      size: 564756357,
    },
    {
      role: "tokenizer",
      path: "tokenizer.json",
      url: `${COHERE_NANO_BASE}/tokenizer.json`,
      sha256:
        "e1d0e811976d86979b8d4320d26b52c626b45588b1d9bb39846613bdb054fee5",
      size: 1816684,
    },
    {
      role: "aux",
      path: "processor_config.json",
      url: `${COHERE_NANO_BASE}/processor_config.json`,
      sha256:
        "c6b8badb39b4621af0348edf9c2fca088ff178d8b6e664933c5023ced493b773",
      size: 1187,
    },
  ],
};

// ── Parakeet TDT 0.6B v2 (8-bit) ──────────────────────────────────────

// The 6-bit build shipped first. Installs that still hold it resolve to this
// model and have their weights replaced in the background (see modelManager).
const LEGACY_PARAKEET_ID = "spokedotso/parakeet-tdt-0.6b-v2-mlx-6bit";
const PARAKEET_ID = "spokedotso/parakeet-tdt-0.6b-v2-mlx-8bit";
const PARAKEET_VERSION = "29c2904d71424486b18b0325ef888b334f6a5983";
const PARAKEET_BASE = hfResolveBase(PARAKEET_ID, PARAKEET_VERSION);

// Parakeet's tokenizer vocabulary lives inside config.json (NeMo-style
// config), so there is no separate tokenizer file. mel_filters.npy is the
// precomputed mel filterbank the sidecar uses in place of librosa.
const PARAKEET_MANIFEST: ModelManifest = {
  manifestVersion: LOCAL_MODEL_MANIFEST_VERSION,
  family: "parakeet",
  modelId: PARAKEET_ID,
  displayName: "Parakeet TDT 0.6B v2",
  version: PARAKEET_VERSION,
  files: [
    {
      role: "config",
      path: "config.json",
      url: `${PARAKEET_BASE}/config.json`,
      sha256:
        "9bd323e60afe2615c983a5d9fc3a2c0470df2a03edf90c0f861bd59509d07264",
      size: 36176,
    },
    {
      role: "weights",
      path: "model.safetensors",
      url: `${PARAKEET_BASE}/model.safetensors`,
      sha256:
        "70b58526218a9666fca7523612e5c7c34e3c52ae44d47c83afb619ceaeddfe72",
      size: 734255954,
    },
    {
      role: "aux",
      path: "mel_filters.npy",
      url: `${PARAKEET_BASE}/mel_filters.npy`,
      sha256:
        "63d8ddc9c24726f43b867a48037f9ccf9607e0ed59a1cd3e899c678a4f693f80",
      size: 131712,
    },
  ],
};

// ── Nemotron 3.5 ASR Streaming 0.6B (8-bit) ──────────────────────────

const LEGACY_NEMOTRON_ID =
  "mlx-community/nemotron-3.5-asr-streaming-0.6b-8bit";
const NEMOTRON_ID = "spokedotso/nemotron-3.5-asr-streaming-0.6b-8bit";
const NEMOTRON_VERSION = "878a3877a0dbf2aa942070fec21a909b14f3c893";
const NEMOTRON_BASE = hfResolveBase(NEMOTRON_ID, NEMOTRON_VERSION);

const NEMOTRON_MANIFEST: ModelManifest = {
  manifestVersion: LOCAL_MODEL_MANIFEST_VERSION,
  family: "nemotron",
  modelId: NEMOTRON_ID,
  displayName: "Nemotron 3.5 ASR Streaming 0.6B",
  version: NEMOTRON_VERSION,
  files: [
    {
      role: "config",
      path: "config.json",
      url: `${NEMOTRON_BASE}/config.json`,
      sha256:
        "f30c7bc469fc01fd5483172b4d7c75075030ddb60f347589c44e216b0a5ea9b6",
      size: 159605,
    },
    {
      role: "weights",
      path: "model.safetensors",
      url: `${NEMOTRON_BASE}/model.safetensors`,
      sha256:
        "a64a4da048e7d28dde4cd4ff61ce59308a63314bb5563e73e06c24aae50ea941",
      size: 755598923,
    },
    {
      role: "tokenizer",
      path: "tokenizer.model",
      url: `${NEMOTRON_BASE}/tokenizer.model`,
      sha256:
        "ce3895e40806f02a26c3a225161b96ef682d6c0054bae32a245dec4258d7d291",
      size: 406554,
    },
    {
      role: "tokenizer",
      path: "vocab.txt",
      url: `${NEMOTRON_BASE}/vocab.txt`,
      sha256:
        "d74b60edd1cad792cfce25dcb7e1048d78d717cf4f29acaae2854262d5189f4f",
      size: 78294,
    },
  ],
};

// ── Registry ──────────────────────────────────────────────────────────

export type LocalModelEntry = {
  manifest: ModelManifest;
  info: LocalModelInfo;
  /** Files that must exist on disk for the model to count as installed. */
  requiredFilePaths: readonly string[];
};

/** The model pre-selected in onboarding and used for fresh installs. */
export const DEFAULT_MODEL_ID = PARAKEET_ID;

function makeInfo(
  manifest: ModelManifest,
  extra: {
    tagline: string;
    languageCount: number;
    quantization: string;
    isDefault: boolean;
    streaming?: boolean;
    streamingChunkMs?: number;
  },
): LocalModelInfo {
  return {
    modelId: manifest.modelId,
    family: manifest.family,
    displayName: manifest.displayName,
    tagline: extra.tagline,
    languageCount: extra.languageCount,
    quantization: extra.quantization,
    totalBytes: totalBytes(manifest),
    isDefault: extra.isDefault,
    streaming: extra.streaming ?? false,
    ...(extra.streamingChunkMs
      ? { streamingChunkMs: extra.streamingChunkMs }
      : {}),
  };
}

const LOCAL_MODELS: Record<string, LocalModelEntry> = {
  [NEMOTRON_ID]: {
    manifest: NEMOTRON_MANIFEST,
    info: makeInfo(NEMOTRON_MANIFEST, {
      tagline: "Multilingual live transcription with low-latency partials.",
      languageCount: 40,
      quantization: "8-bit",
      isDefault: false,
      streaming: true,
      streamingChunkMs: 560,
    }),
    requiredFilePaths: [
      "config.json",
      "model.safetensors",
      "tokenizer.model",
      "vocab.txt",
    ],
  },
  [PARAKEET_ID]: {
    manifest: PARAKEET_MANIFEST,
    info: makeInfo(PARAKEET_MANIFEST, {
      tagline: "English-only speech recognition built for speed.",
      languageCount: 1,
      quantization: "8-bit",
      isDefault: true,
    }),
    requiredFilePaths: ["config.json", "model.safetensors", "mel_filters.npy"],
  },
  [COHERE_NANO_ID]: {
    manifest: COHERE_NANO_MANIFEST,
    info: makeInfo(COHERE_NANO_MANIFEST, {
      tagline: "Multilingual speech recognition that leaves out filler words.",
      languageCount: 14,
      quantization: "8-bit",
      isDefault: false,
    }),
    requiredFilePaths: [
      "config.json",
      "model.safetensors",
      "tokenizer.json",
      "processor_config.json",
    ],
  },
  [COHERE_ID]: {
    manifest: COHERE_MANIFEST,
    info: makeInfo(COHERE_MANIFEST, {
      tagline: "Multilingual speech recognition tuned for accuracy.",
      languageCount: 14,
      quantization: "4-bit",
      isDefault: false,
    }),
    requiredFilePaths: [
      "config.json",
      "model.safetensors",
      "tokenizer.json",
      "tokenizer.model",
    ],
  },
  [WHISPER_ID]: {
    manifest: WHISPER_MANIFEST,
    info: makeInfo(WHISPER_MANIFEST, {
      tagline: "Broad multilingual speech recognition optimized for coverage.",
      languageCount: 99,
      quantization: "4-bit",
      isDefault: false,
    }),
    requiredFilePaths: [
      "config.json",
      "weights.safetensors",
      "multilingual.tiktoken",
    ],
  },
};

/** Ordered list of model ids (default first), for stable UI rendering. */
export const LOCAL_MODEL_IDS: string[] = [
  PARAKEET_ID,
  NEMOTRON_ID,
  COHERE_NANO_ID,
  COHERE_ID,
  WHISPER_ID,
];

export function getModelEntry(modelId: string): LocalModelEntry | undefined {
  return LOCAL_MODELS[modelId];
}

export function isKnownModelId(modelId: string | null | undefined): boolean {
  return !!modelId && modelId in LOCAL_MODELS;
}

const RENAMED_MODEL_IDS: Record<string, string> = {
  [LEGACY_NEMOTRON_ID]: NEMOTRON_ID,
  [LEGACY_PARAKEET_ID]: PARAKEET_ID,
};

/** Resolve model IDs renamed between releases without losing installed state. */
export function resolveLocalModelId(
  modelId: string | null | undefined,
): string | undefined {
  if (!modelId) return undefined;
  const canonicalId = RENAMED_MODEL_IDS[modelId] ?? modelId;
  return isKnownModelId(canonicalId) ? canonicalId : undefined;
}

export function getModelFamily(modelId: string): LocalModelFamily | undefined {
  return LOCAL_MODELS[modelId]?.manifest.family;
}

export function listModelInfos(): LocalModelInfo[] {
  return LOCAL_MODEL_IDS.map((id) => LOCAL_MODELS[id].info);
}
