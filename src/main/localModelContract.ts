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

// ── Cohere Transcribe 2.0 Nano (6-bit) ───────────────────────────────

const COHERE_ID = "spokedotso/cohere-transcribe-2.0-nano-mlx-6bit";
// Replaced by the 6-bit Nano. Installed copies move to it through the
// background update.
const LEGACY_COHERE_IDS = [
  "spokedotso/cohere-transcribe-2.0-nano-mlx-8bit",
  "spokedotso/cohere-transcribe-03-2026-mlx-4bit",
];
const COHERE_VERSION = "4a62637aa35a24df2fde52e9532758f403bc84ca";
const COHERE_BASE = hfResolveBase(COHERE_ID, COHERE_VERSION);

// Loads through mlx-audio with a small change (local-stt/cohere_fast.py). The
// word timestamp parts of the original model are left out.
const COHERE_MANIFEST: ModelManifest = {
  manifestVersion: LOCAL_MODEL_MANIFEST_VERSION,
  family: "cohere",
  modelId: COHERE_ID,
  displayName: "Cohere Transcribe 2.0 Nano",
  version: COHERE_VERSION,
  files: [
    {
      role: "config",
      path: "config.json",
      url: `${COHERE_BASE}/config.json`,
      sha256:
        "8a292101b1b92937d3de1ae4358fa21fcd0c57e92910bf2b898abfbdd5f0b5c7",
      size: 2897,
    },
    {
      role: "weights",
      path: "model.safetensors",
      url: `${COHERE_BASE}/model.safetensors`,
      sha256:
        "cb6bdc356eedb322c60b8e7c0c5d237129cdb1d57b0be2208e8ee1b9081b0fc6",
      size: 365906536,
    },
    {
      role: "tokenizer",
      path: "tokenizer.json",
      url: `${COHERE_BASE}/tokenizer.json`,
      sha256:
        "e1d0e811976d86979b8d4320d26b52c626b45588b1d9bb39846613bdb054fee5",
      size: 1816684,
    },
    {
      role: "aux",
      path: "processor_config.json",
      url: `${COHERE_BASE}/processor_config.json`,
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
export const DEFAULT_MODEL_ID = COHERE_ID;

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
      isDefault: false,
    }),
    requiredFilePaths: ["config.json", "model.safetensors", "mel_filters.npy"],
  },
  [COHERE_ID]: {
    manifest: COHERE_MANIFEST,
    info: makeInfo(COHERE_MANIFEST, {
      tagline: "Multilingual speech recognition that leaves out filler words.",
      languageCount: 14,
      quantization: "6-bit",
      isDefault: true,
    }),
    requiredFilePaths: [
      "config.json",
      "model.safetensors",
      "tokenizer.json",
      "processor_config.json",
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
  COHERE_ID,
  NEMOTRON_ID,
  PARAKEET_ID,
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
  ...Object.fromEntries(LEGACY_COHERE_IDS.map((id) => [id, COHERE_ID])),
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
