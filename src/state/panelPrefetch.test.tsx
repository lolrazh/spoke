import { render } from "@testing-library/react";
import React, { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DictionaryViewChunk,
  ModelsListChunk,
  TranscriptionHistoryViewChunk,
} from "../components/panelChunks";
import { prefetchPanel } from "./panelPrefetch";

const MODEL = {
  modelId: "model-a", family: "parakeet", displayName: "Model A", tagline: "",
  languageCount: 1, quantization: "8-bit", totalBytes: 1, isDefault: true, streaming: false,
};

describe("panel prefetch", () => {
  beforeEach(() => {
    Object.assign(window, {
      electron: { getVocabularyDictionary: vi.fn(async () => ({ dictionary: ["Alpha"] })) },
      stt: {
        getModelInfos: vi.fn(async () => [MODEL]),
        getActiveModel: vi.fn(async () => MODEL.modelId),
        getModelStatuses: vi.fn(async () => [{ ...MODEL, state: "ready", error: null }]),
      },
      transcriptions: {
        getPage: vi.fn(async () => ({
          items: [{ id: "1", text: "Earlier words", timestamp: 1, mode: "dictation" }],
          hasMore: false,
        })),
      },
    });
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  });

  it("lets every section paint its content and icons on its first frame", async () => {
    await prefetchPanel();
    const sections: [React.ComponentType<any>, string][] = [
      [DictionaryViewChunk, "Alpha"],
      [ModelsListChunk, "Model A"],
      [TranscriptionHistoryViewChunk, "Earlier words"],
    ];
    for (const [Section, text] of sections) {
      const { container, unmount } = render(
        <Suspense fallback="waiting"><Section /></Suspense>,
      );
      // Read straight after render: nothing here waits.
      expect(container.textContent).toContain(text);
      expect(container.textContent).not.toContain("waiting");
      const icons = container.querySelectorAll('span[aria-hidden="true"]');
      expect(icons.length).toBeGreaterThan(0);
      for (const icon of icons) expect(icon.querySelector("svg")).toBeTruthy();
      unmount();
    }
  });
});
