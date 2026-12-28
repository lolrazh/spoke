import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  family: "whisper" as string | undefined,
  saveAppPreferences: vi.fn(() => true),
  state: { appPreferences: {} as { dictationLanguage?: string } },
}));

vi.mock("./modelManager", () => ({ getActiveModelId: () => "active" }));
vi.mock("./localModelContract", () => ({ getModelFamily: () => mocks.family }));
vi.mock("./preferences", () => ({
  saveAppPreferences: mocks.saveAppPreferences,
}));
vi.mock("./windowState", () => ({ state: mocks.state }));

import {
  getDictationLanguage,
  getDictationLanguages,
  setDictationLanguage,
} from "./dictationLanguage";

const codes = () => getDictationLanguages().map(({ code }) => code);

describe("dictationLanguage", () => {
  beforeEach(() => {
    mocks.family = "whisper";
    mocks.state.appPreferences = {};
    mocks.saveAppPreferences.mockClear();
  });

  it("defaults to English", () => {
    expect(getDictationLanguage()).toBe("en");
  });

  it("offers only what the active model can transcribe", () => {
    mocks.family = "parakeet";
    expect(codes()).toEqual(["en"]);
    mocks.family = "cohere";
    expect(codes()).toHaveLength(14);
    expect(codes()).not.toContain("auto");
    mocks.family = "cohere-nano";
    expect(codes()).toHaveLength(15);
    expect(codes()[0]).toBe("auto");
  });

  it("saves a choice and keeps it while a model without it is active", () => {
    setDictationLanguage("de");
    expect(mocks.saveAppPreferences).toHaveBeenCalledWith({
      dictationLanguage: "de",
    });
    mocks.family = "parakeet";
    expect(getDictationLanguage()).toBe("en");
    mocks.family = "cohere-nano";
    expect(getDictationLanguage()).toBe("de");
  });

  it("ignores a language the active model does not offer", () => {
    mocks.family = "parakeet";
    setDictationLanguage("de");
    expect(mocks.saveAppPreferences).not.toHaveBeenCalled();
  });
});
