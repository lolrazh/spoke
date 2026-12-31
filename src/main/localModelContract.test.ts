import { describe, expect, it } from "vitest";

import {
  DEFAULT_MODEL_ID,
  LOCAL_MODEL_IDS,
  listModelInfos,
  resolveLocalModelId,
} from "./localModelContract";

const COHERE_ID = "spokedotso/cohere-transcribe-2.0-nano-mlx-6bit";
const LEGACY_COHERE_ID = "spokedotso/cohere-transcribe-2.0-nano-mlx-8bit";
const WHISPER_ID = "spokedotso/whisper-large-v3-turbo-4bit";
const PARAKEET_ID = "spokedotso/parakeet-tdt-0.6b-v2-mlx-8bit";
const LEGACY_PARAKEET_ID = "spokedotso/parakeet-tdt-0.6b-v2-mlx-6bit";
const NEMOTRON_ID = "spokedotso/nemotron-3.5-asr-streaming-0.6b-8bit";
const LEGACY_NEMOTRON_ID =
  "mlx-community/nemotron-3.5-asr-streaming-0.6b-8bit";

describe("localModelContract", () => {
  it("lists Cohere Nano first and marks it as the only recommended model", () => {
    const infos = listModelInfos();

    expect(DEFAULT_MODEL_ID).toBe(COHERE_ID);
    expect(LOCAL_MODEL_IDS).toEqual([
      COHERE_ID,
      NEMOTRON_ID,
      PARAKEET_ID,
      WHISPER_ID,
    ]);
    expect(infos[0]).toMatchObject({
      modelId: COHERE_ID,
      quantization: "6-bit",
      isDefault: true,
      streaming: false,
    });
    expect(infos[1]).toMatchObject({
      modelId: NEMOTRON_ID,
      isDefault: false,
    });
    expect(infos.filter((info) => info.isDefault)).toHaveLength(1);
  });

  it("resolves the previous Nemotron repository ID to the canonical model", () => {
    expect(resolveLocalModelId(LEGACY_NEMOTRON_ID)).toBe(NEMOTRON_ID);
    expect(resolveLocalModelId(NEMOTRON_ID)).toBe(NEMOTRON_ID);
  });

  it("resolves the earlier 8-bit Cohere Nano ID to the 6-bit model", () => {
    expect(resolveLocalModelId(LEGACY_COHERE_ID)).toBe(COHERE_ID);
    expect(resolveLocalModelId(COHERE_ID)).toBe(COHERE_ID);
  });

  it("resolves the earlier 6-bit Parakeet ID to the 8-bit model", () => {
    expect(resolveLocalModelId(LEGACY_PARAKEET_ID)).toBe(PARAKEET_ID);
    expect(resolveLocalModelId(PARAKEET_ID)).toBe(PARAKEET_ID);
  });
});
