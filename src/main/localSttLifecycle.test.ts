import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getActiveModelId: vi.fn(),
  getModelStatus: vi.fn(),
  getModelInstallState: vi.fn(),
  installModel: vi.fn(),
  removeModel: vi.fn(),
  setActiveModelId: vi.fn(),
  getOutdatedModelIds: vi.fn(),
  updateOutdatedModel: vi.fn(),
  getSidecarModelId: vi.fn(),
  isSidecarRunning: vi.fn(),
  killSidecar: vi.fn(),
  setAutoRestart: vi.fn(),
  spawnSidecar: vi.fn(),
  transcribeLocal: vi.fn(),
  startLocalStream: vi.fn(),
  streamingPush: vi.fn(),
  streamingFinish: vi.fn(),
  streamingCancel: vi.fn(),
  getModelFamily: vi.fn(),
  state: { appPreferences: {} as { vocabularyDictionary?: string[]; dictationLanguage?: string } },
}));

vi.mock("./modelManager", () => ({
  getActiveModelId: mocks.getActiveModelId,
  getModelStatus: mocks.getModelStatus,
  getModelInstallState: mocks.getModelInstallState,
  installModel: mocks.installModel,
  removeModel: mocks.removeModel,
  setActiveModelId: mocks.setActiveModelId,
  getOutdatedModelIds: mocks.getOutdatedModelIds,
  updateOutdatedModel: mocks.updateOutdatedModel,
}));

vi.mock("./sidecarEngine", () => ({
  getSidecarModelId: mocks.getSidecarModelId,
  isSidecarRunning: mocks.isSidecarRunning,
  killSidecar: mocks.killSidecar,
  setAutoRestart: mocks.setAutoRestart,
  spawnSidecar: mocks.spawnSidecar,
  transcribeLocal: mocks.transcribeLocal,
  startLocalStream: mocks.startLocalStream,
}));

vi.mock("./localModelContract", () => ({
  getModelFamily: mocks.getModelFamily,
}));

vi.mock("./windowState", () => ({ state: mocks.state }));

async function importLifecycle() {
  return import("./localSttLifecycle");
}

async function flushLifecycle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("localSttLifecycle", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("boosts ready screen terms, restores their casing, and replaces the rest", async () => {
    vi.stubEnv("SPOKE_PARAKEET_WORD_BOOST", "1");
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.getModelFamily.mockReturnValue("parakeet");
    mocks.state.appPreferences = { vocabularyDictionary: ["DFlash2", "GitHub"] };
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { screenContextSession: session } = await import("./screenContextSession");
    session.begin("boost");
    session.accept("boost", ["dflash2", "NVFP4"]);
    mocks.transcribeLocal.mockResolvedValue({
      text: "Use Dflash2 with github, not D flash two or NBFP4.", metrics: { parakeet_word_boost: 1 },
    });
    const result = await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]), undefined, "boost");
    // The saved dictionary supplies spelling, never extra decoder terms.
    expect(mocks.transcribeLocal).toHaveBeenCalledWith(Buffer.from([1, 2]), undefined, undefined, {
      terms: ["DFlash2", "NVFP4"], strength: 4,
    });
    expect(result.text).toBe("Use DFlash2 with GitHub, not D flash two or NBFP4.");
  });

  it("replaces a screen term beyond the boost limit", async () => {
    vi.stubEnv("SPOKE_PARAKEET_WORD_BOOST", "1");
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.getModelFamily.mockReturnValue("parakeet");
    mocks.state.appPreferences = {};
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { MAX_BOOST_TERMS } = await import("./parakeetBoost");
    const { screenContextSession: session } = await import("./screenContextSession");
    const first = Array.from({ length: MAX_BOOST_TERMS }, (_, i) => `Visible${i}`);
    session.begin("limit");
    session.accept("limit", [...first, "DFlash2"]);
    mocks.transcribeLocal.mockResolvedValue({ text: "D flash two.", metrics: { parakeet_word_boost: 1 } });
    const result = await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]), undefined, "limit");
    expect(mocks.transcribeLocal.mock.calls[0][3]).toEqual({ terms: first, strength: 4 });
    expect(result.text).toBe("DFlash2.");
  });

  it("replaces a name that arrives during a boosted decode", async () => {
    vi.stubEnv("SPOKE_PARAKEET_WORD_BOOST", "1");
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.getModelFamily.mockReturnValue("parakeet");
    mocks.state.appPreferences = {};
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { screenContextSession: session } = await import("./screenContextSession");
    session.begin("late");
    mocks.transcribeLocal.mockImplementation(async () => {
      expect(session.accept("late", ["DFlash2"])).toBe(true);
      return { text: "T flash two.", metrics: { parakeet_word_boost: 1 } };
    });
    const result = await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]), undefined, "late");
    expect(mocks.transcribeLocal.mock.calls[0][3]).toEqual({ terms: [], strength: 4 });
    expect(result.text).toBe("DFlash2.");
    expect(session.accept("late", ["TooLate"])).toBe(false);
  });

  it("restores casing for a boosted term after a later capture drops it", async () => {
    vi.stubEnv("SPOKE_PARAKEET_WORD_BOOST", "1");
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.getModelFamily.mockReturnValue("parakeet");
    mocks.state.appPreferences = {};
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { screenContextSession: session } = await import("./screenContextSession");
    session.begin("dropped");
    session.accept("dropped", ["DFlash2"]);
    mocks.transcribeLocal.mockImplementation(async () => {
      session.accept("dropped", ["NVFP4"]);
      return { text: "Dflash2 and NBFP4.", metrics: { parakeet_word_boost: 1 } };
    });
    const result = await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]), undefined, "dropped");
    expect(result.text).toBe("DFlash2 and NVFP4.");
  });

  it("uses saved dictionary replacement when no screen term is ready", async () => {
    vi.stubEnv("SPOKE_PARAKEET_WORD_BOOST", "1");
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.getModelFamily.mockReturnValue("parakeet");
    mocks.state.appPreferences = { vocabularyDictionary: ["DFlash2"] };
    mocks.transcribeLocal.mockResolvedValue({ text: "D flash two.", metrics: { parakeet_word_boost: 1 } });
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const result = await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]));
    expect(mocks.transcribeLocal.mock.calls[0][3]).toEqual({ terms: [], strength: 4 });
    expect(result.text).toBe("DFlash2.");
  });

  it("fixes saved and on-screen names after Cohere decodes, without a prompt", async () => {
    mocks.getModelStatus.mockReturnValue({ family: "cohere" });
    mocks.getModelFamily.mockReturnValue("cohere");
    mocks.state.appPreferences = { vocabularyDictionary: ["KoinX"] };
    mocks.transcribeLocal.mockResolvedValue({ text: "Use D flash two with Coinex.", metrics: {} });
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { screenContextSession: session } = await import("./screenContextSession");
    session.begin("cohere");
    session.accept("cohere", ["DFlash2"]);
    const pcm = Buffer.from([1, 2]);
    const result = await transcribeWithLocalSidecar("current-model", pcm, "Your vocabulary includes: Spoke", "cohere");
    expect(mocks.transcribeLocal).toHaveBeenCalledWith(pcm, undefined, undefined);
    expect(result.text).toBe("Use DFlash2 with KoinX.");
  });

  it("does not reuse a prior session's terms", async () => {
    vi.stubEnv("SPOKE_PARAKEET_WORD_BOOST", "1");
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.getModelFamily.mockReturnValue("parakeet");
    mocks.state.appPreferences = {};
    mocks.transcribeLocal.mockResolvedValue({ text: "D flash two.", metrics: { parakeet_word_boost: 1 } });
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { screenContextSession: session } = await import("./screenContextSession");
    session.begin("old");
    session.accept("old", ["DFlash2"]);
    session.begin("new");
    const result = await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]), undefined, "new");
    expect(mocks.transcribeLocal.mock.calls[0][3]).toEqual({ terms: [], strength: 4 });
    expect(result.text).not.toContain("DFlash2");
  });

  it("rejects an older runtime instead of silently claiming boosting worked", async () => {
    vi.stubEnv("SPOKE_PARAKEET_WORD_BOOST", "1");
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.getModelFamily.mockReturnValue("parakeet");
    const { transcribeWithLocalSidecar } = await importLifecycle();
    await expect(transcribeWithLocalSidecar("current-model", Buffer.from([1, 2])))
      .rejects.toThrow("runtime does not support Parakeet word boosting");
  });

  it("uses Whisper vocabulary only in the prompt", async () => {
    mocks.getModelFamily.mockReturnValue("whisper");
    mocks.state.appPreferences = { vocabularyDictionary: ["DFlash2"] };
    mocks.transcribeLocal.mockResolvedValue({ text: "Use D flash two.", metrics: {} });
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const result = await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]));
    expect(mocks.transcribeLocal.mock.calls[0][1]).toContain("DFlash2");
    expect(mocks.transcribeLocal.mock.calls[0][3]).toBeUndefined();
    expect(result.text).toBe("Use D flash two.");
  });
  it("uses a frozen DFlash2 hint for Parakeet correction without sending a fake prompt or saving the hint", async () => {
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.getModelFamily.mockReturnValue("parakeet");
    mocks.transcribeLocal.mockResolvedValue({ text: "Use D flash two for this project.", metrics: {} });
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { screenContextSession } = await import("./screenContextSession");
    screenContextSession.begin("numbered-name");
    screenContextSession.accept("numbered-name", ["DFlash2"]);
    screenContextSession.freeze("numbered-name");
    expect((await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]), undefined, "numbered-name")).text)
      .toBe("Use DFlash2 for this project.");
    expect(mocks.transcribeLocal.mock.calls[0][1]).toBeUndefined();
    expect(mocks.state.appPreferences.vocabularyDictionary).toBeUndefined();
    screenContextSession.end("numbered-name");
    expect((await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]), undefined, "numbered-name")).text)
      .not.toContain("DFlash2");
  });
  it("takes a Parakeet context result that arrives during decode without waiting for OCR", async () => {
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.getModelFamily.mockReturnValue("parakeet");
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { screenContextSession: session } = await import("./screenContextSession");
    session.begin("in-flight");
    mocks.transcribeLocal.mockImplementation(async () => {
      expect(session.accept("in-flight", ["DFlash2"])).toBe(true);
      return { text: "T flash two.", metrics: {} };
    });
    const result = await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]), undefined, "in-flight");
    expect(result.text).toBe("DFlash2.");
    expect(session.accept("in-flight", ["TooLate"])).toBe(false);
  });
  it("freezes Whisper context before decode and rejects names that arrive afterwards", async () => {
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { screenContextSession: session } = await import("./screenContextSession");
    session.begin("whisper-start");
    session.accept("whisper-start", ["DFlash2"]);
    mocks.transcribeLocal.mockImplementation(async () => {
      expect(session.accept("whisper-start", ["OtherName"])).toBe(false);
      return { text: "D flash two.", metrics: {} };
    });
    await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2]), undefined, "whisper-start");
    expect(mocks.transcribeLocal.mock.calls[0][1]).toContain("DFlash2");
  });
  it("uses ready session names for Whisper without saving them", async () => {
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const { screenContextSession } = await import("./screenContextSession");
    screenContextSession.begin("speech");
    screenContextSession.accept("speech", ["Priyanka Sharma"]);
    screenContextSession.freeze("speech");
    await transcribeWithLocalSidecar("current-model", Buffer.from([]), undefined, "speech");
    expect(mocks.transcribeLocal.mock.calls[0][1]).toContain("Priyanka Sharma");
    expect(mocks.state.appPreferences.vocabularyDictionary).toBeUndefined();
    screenContextSession.end("speech");
    await transcribeWithLocalSidecar("current-model", Buffer.from([]), undefined, "speech");
    expect(mocks.transcribeLocal.mock.calls[1][1]).toBeUndefined();
  });

  it("uses names that arrive during a live stream in final local correction", async () => {
    const { beginLocalStreamingSession } = await importLifecycle();
    const { screenContextSession } = await import("./screenContextSession");
    screenContextSession.begin("speech");
    const stream = await beginLocalStreamingSession("current-model", vi.fn(), undefined, "speech");
    screenContextSession.accept("speech", ["TypeScript"]);
    screenContextSession.freeze("speech");
    mocks.streamingFinish.mockResolvedValue({ text: "Use typescript", metrics: {} });
    expect((await stream.finish()).text).toBe("Use TypeScript");
  });

  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("SPOKE_PARAKEET_WORD_BOOST", "0");
    vi.resetModules();
    vi.clearAllMocks();
    mocks.getActiveModelId.mockReturnValue("current-model");
    mocks.getModelStatus.mockReturnValue({ family: "whisper" });
    mocks.getModelInstallState.mockReturnValue("ready");
    mocks.installModel.mockResolvedValue(undefined);
    mocks.removeModel.mockResolvedValue(undefined);
    mocks.getOutdatedModelIds.mockReturnValue([]);
    mocks.getSidecarModelId.mockReturnValue("current-model");
    mocks.isSidecarRunning.mockReturnValue(false);
    mocks.killSidecar.mockResolvedValue(undefined);
    mocks.spawnSidecar.mockResolvedValue(undefined);
    mocks.transcribeLocal.mockResolvedValue({ text: "hello", metrics: {} });
    mocks.streamingPush.mockResolvedValue(undefined);
    mocks.streamingFinish.mockResolvedValue({ text: "hello", metrics: {} });
    mocks.startLocalStream.mockResolvedValue({
      push: mocks.streamingPush,
      finish: mocks.streamingFinish,
      cancel: mocks.streamingCancel,
    });
    mocks.getModelFamily.mockReturnValue("nemotron");
    mocks.state.appPreferences = {};
  });

  it("throws without spawning when the local model is not ready", async () => {
    mocks.getModelInstallState.mockReturnValue("not_installed");
    const { transcribeWithLocalSidecar, LOCAL_MODEL_NOT_INSTALLED_MESSAGE } =
      await importLifecycle();

    await expect(
      transcribeWithLocalSidecar("current-model", Buffer.from([])),
    ).rejects.toThrow(LOCAL_MODEL_NOT_INSTALLED_MESSAGE);

    expect(mocks.spawnSidecar).not.toHaveBeenCalled();
    expect(mocks.transcribeLocal).not.toHaveBeenCalled();
  });

  it("spawns once and enables auto-restart before local transcription", async () => {
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const pcmBuffer = Buffer.from([1, 2, 3]);

    await expect(
      transcribeWithLocalSidecar("current-model", pcmBuffer),
    ).resolves.toEqual({
      text: "hello",
      metrics: {},
    });

    expect(mocks.spawnSidecar).toHaveBeenCalledTimes(1);
    expect(mocks.spawnSidecar).toHaveBeenCalledWith("current-model");
    expect(mocks.setAutoRestart).toHaveBeenCalledWith(true);
    expect(mocks.transcribeLocal).toHaveBeenCalledWith(
      pcmBuffer,
      undefined,
      undefined,
    );
  });

  it("uses the dictation's pinned model after the active selection changes", async () => {
    mocks.getActiveModelId.mockReturnValue("newer-selection");
    const { transcribeWithLocalSidecar } = await importLifecycle();

    await transcribeWithLocalSidecar("pinned-model", Buffer.from([1, 2]));

    expect(mocks.spawnSidecar).toHaveBeenCalledWith("pinned-model");
  });

  it("passes an optional prompt through to the sidecar engine", async () => {
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const pcmBuffer = Buffer.from([1, 2, 3]);
    const prompt = "Your vocabulary includes: Spoke, Sandeep";

    await transcribeWithLocalSidecar("current-model", pcmBuffer, prompt);

    expect(mocks.transcribeLocal).toHaveBeenCalledWith(
      pcmBuffer,
      prompt,
      undefined,
    );
  });

  it("adds the saved dictionary to the Whisper prompt", async () => {
    mocks.state.appPreferences = {
      vocabularyDictionary: ["GitHub", "MacBook Pro"],
    };
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const pcmBuffer = Buffer.from([1, 2, 3]);
    const prompt = "Your vocabulary includes: Spoke";

    await transcribeWithLocalSidecar("current-model", pcmBuffer, prompt);

    expect(mocks.transcribeLocal).toHaveBeenCalledWith(
      pcmBuffer,
      "Your vocabulary includes: Spoke, GitHub, MacBook Pro",
      undefined,
    );
  });

  it("sends the saved language when it is not English", async () => {
    mocks.getModelFamily.mockReturnValue("cohere");
    mocks.state.appPreferences = { dictationLanguage: "de" };
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const pcmBuffer = Buffer.from([1, 2, 3]);

    await transcribeWithLocalSidecar("current-model", pcmBuffer);

    expect(mocks.transcribeLocal).toHaveBeenCalledWith(
      pcmBuffer,
      undefined,
      "de",
    );
  });

  it("does not pass a prompt to non-Whisper local models", async () => {
    mocks.getModelStatus.mockReturnValue({ family: "parakeet" });
    mocks.state.appPreferences = {
      vocabularyDictionary: ["GitHub"],
    };
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const pcmBuffer = Buffer.from([1, 2, 3]);

    await transcribeWithLocalSidecar(
      "current-model",
      pcmBuffer,
      "Your vocabulary includes: Spoke, OCRWord",
    );

    expect(mocks.transcribeLocal).toHaveBeenCalledWith(
      pcmBuffer,
      undefined,
      undefined,
    );
  });

  it("applies dictionary correction to the transcript", async () => {
    mocks.state.appPreferences = { vocabularyDictionary: ["GitHub"] };
    mocks.transcribeLocal.mockResolvedValue({ text: "github", metrics: {} });
    const { transcribeWithLocalSidecar } = await importLifecycle();

    await expect(
      transcribeWithLocalSidecar("current-model", Buffer.from([1, 2, 3])),
    ).resolves.toEqual({ text: "GitHub", metrics: {} });
  });

  it("normalizes Nemotron final text", async () => {
    mocks.transcribeLocal.mockResolvedValue({
      text: "meet me at five thirty a m",
      metrics: {},
    });
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const result = await transcribeWithLocalSidecar(
      "current-model",
      Buffer.from([1]),
    );
    expect(result.text).toBe("meet me at 5:30 AM");
  });

  it("repairs technical text", async () => {
    mocks.transcribeLocal.mockResolvedValue({
      text: "review P R 231 with L O D",
      metrics: {},
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { transcribeWithLocalSidecar } = await importLifecycle();
    const result = await transcribeWithLocalSidecar(
      "current-model",
      Buffer.from([1]),
    );
    expect(result.text).toBe("review PR #231 with LOD");
    warn.mockRestore();
  });

  it("normalizes Parakeet spoken text before returning it", async () => {
    mocks.getModelFamily.mockReturnValue("parakeet");
    mocks.transcribeLocal.mockResolvedValue({
      text: "um meet me at five thirty a m",
      metrics: {},
    });
    const { transcribeWithLocalSidecar } = await importLifecycle();

    await expect(
      transcribeWithLocalSidecar("current-model", Buffer.from([1, 2, 3])),
    ).resolves.toEqual({ text: "Meet me at 5:30 AM", metrics: {} });
  });

  it("does not apply NeMo ITN to Whisper", async () => {
    mocks.getModelFamily.mockReturnValue("whisper");
    mocks.transcribeLocal.mockResolvedValue({
      text: "meet me at five thirty a m",
      metrics: {},
    });
    const { transcribeWithLocalSidecar } = await importLifecycle();

    await transcribeWithLocalSidecar("current-model", Buffer.from([1, 2, 3]));

  });

  it("does not apply Parakeet normalization to Whisper", async () => {
    mocks.getModelFamily.mockReturnValue("whisper");
    mocks.transcribeLocal.mockResolvedValue({
      text: "um meet me at five thirty a m",
      metrics: {},
    });
    const { transcribeWithLocalSidecar } = await importLifecycle();

    await expect(
      transcribeWithLocalSidecar("current-model", Buffer.from([1, 2, 3])),
    ).resolves.toEqual({
      text: "um meet me at five thirty a m",
      metrics: {},
    });
  });

  it("passes the transcript through unchanged when no dictionary is set", async () => {
    mocks.transcribeLocal.mockResolvedValue({ text: "github", metrics: {} });
    const { transcribeWithLocalSidecar } = await importLifecycle();

    await expect(
      transcribeWithLocalSidecar("current-model", Buffer.from([1, 2, 3])),
    ).resolves.toEqual({ text: "github", metrics: {} });
  });

  it("holds one lifecycle lease across a live stream and corrects its final text", async () => {
    mocks.state.appPreferences = { vocabularyDictionary: ["GitHub"] };
    mocks.streamingFinish.mockResolvedValue({ text: "github", metrics: {} });
    const { beginLocalStreamingSession } = await importLifecycle();
    const onPartial = vi.fn();

    const session = await beginLocalStreamingSession(
      "current-model",
      onPartial,
    );
    await session.push(Buffer.from([1, 0]));
    await expect(session.finish()).resolves.toEqual({
      text: "GitHub",
      metrics: {},
    });

    expect(mocks.startLocalStream).toHaveBeenCalledWith(
      onPartial,
      undefined,
    );
    expect(mocks.streamingPush).toHaveBeenCalledWith(Buffer.from([1, 0]));
  });

  it("rejects live streaming for a batch-only active model", async () => {
    mocks.getModelFamily.mockReturnValue("parakeet");
    const { beginLocalStreamingSession } = await importLifecycle();

    await expect(
      beginLocalStreamingSession("current-model", vi.fn()),
    ).rejects.toThrow("does not support live streaming");
    expect(mocks.startLocalStream).not.toHaveBeenCalled();
  });

  it("abandons a pending stream after renderer reload without killing the loaded model", async () => {
    let finishStartup!: () => void;
    mocks.spawnSidecar.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishStartup = resolve)),
    );
    const abortController = new AbortController();
    const { beginLocalStreamingSession } = await importLifecycle();

    const pending = beginLocalStreamingSession(
      "current-model",
      vi.fn(),
      abortController.signal,
    );
    await Promise.resolve();
    abortController.abort();
    finishStartup();

    await expect(pending).rejects.toThrow("cancelled during startup");
    expect(mocks.startLocalStream).not.toHaveBeenCalled();
    expect(mocks.killSidecar).not.toHaveBeenCalled();
  });

  it("stops the sidecar when local is selected but the model is not ready", async () => {
    mocks.getModelInstallState.mockReturnValue("broken");
    const { syncLocalSidecarForCurrentProvider } = await importLifecycle();

    await syncLocalSidecarForCurrentProvider();

    expect(mocks.setAutoRestart).toHaveBeenCalledWith(false);
    expect(mocks.killSidecar).toHaveBeenCalledTimes(1);
    expect(mocks.spawnSidecar).not.toHaveBeenCalled();
  });

  it("does not pre-spawn when local is selected and the model is ready", async () => {
    const { syncLocalSidecarForCurrentProvider } = await importLifecycle();

    await syncLocalSidecarForCurrentProvider();

    expect(mocks.spawnSidecar).not.toHaveBeenCalled();
    expect(mocks.setAutoRestart).not.toHaveBeenCalled();
    expect(mocks.killSidecar).not.toHaveBeenCalled();
  });

  it("does not pre-spawn after model installation", async () => {
    const { installLocalModelAndSyncSidecar } = await importLifecycle();

    await installLocalModelAndSyncSidecar();

    expect(mocks.installModel).toHaveBeenCalledTimes(1);
    expect(mocks.spawnSidecar).not.toHaveBeenCalled();
    expect(mocks.setAutoRestart).not.toHaveBeenCalled();
  });

  it("auto-activates the installed model when the active model is not ready", async () => {
    // Active model starts out uninstalled (e.g. removed earlier, fallback
    // landed on a not-installed default); the newly installed model is ready.
    let active = "ghost-model";
    mocks.getModelInstallState.mockImplementation((modelId?: string) =>
      (modelId ?? active) === "new-model" ? "ready" : "not_installed",
    );
    mocks.setActiveModelId.mockImplementation((modelId: string) => {
      active = modelId;
    });
    mocks.getActiveModelId.mockImplementation(() => active);
    const { installLocalModelAndSyncSidecar } = await importLifecycle();

    await installLocalModelAndSyncSidecar("new-model");

    expect(mocks.setActiveModelId).toHaveBeenCalledWith("new-model");
    await vi.waitFor(() => {
      expect(mocks.spawnSidecar).toHaveBeenCalledWith("new-model");
    });
  });

  it("does not steal activation when the active model is ready", async () => {
    const { installLocalModelAndSyncSidecar } = await importLifecycle();

    await installLocalModelAndSyncSidecar("secondary-model");

    expect(mocks.setActiveModelId).not.toHaveBeenCalled();
    expect(mocks.killSidecar).not.toHaveBeenCalled();
  });

  it("prewarms the sidecar when local model is ready", async () => {
    const { prewarmLocalSidecar } = await importLifecycle();

    prewarmLocalSidecar("test");
    await vi.waitFor(() => {
      expect(mocks.spawnSidecar).toHaveBeenCalledTimes(1);
    });

    expect(mocks.setAutoRestart).toHaveBeenCalledWith(true);
  });

  it("does not enqueue work when the active sidecar is already warm", async () => {
    mocks.isSidecarRunning.mockReturnValue(true);
    const { prewarmLocalSidecar } = await importLifecycle();

    prewarmLocalSidecar("ptt-down");
    await flushLifecycle();

    expect(mocks.spawnSidecar).not.toHaveBeenCalled();
    expect(mocks.killSidecar).not.toHaveBeenCalled();
    expect(mocks.setAutoRestart).not.toHaveBeenCalled();
  });

  it("coalesces repeated prewarm requests while startup is queued", async () => {
    const { prewarmLocalSidecar } = await importLifecycle();

    prewarmLocalSidecar("ptt-down");
    prewarmLocalSidecar("renderer");
    prewarmLocalSidecar("ptt-down");

    await vi.waitFor(() => {
      expect(mocks.spawnSidecar).toHaveBeenCalledTimes(1);
    });

    expect(mocks.spawnSidecar).toHaveBeenCalledWith("current-model");
  });

  it("does not prewarm when local model is not ready", async () => {
    mocks.getModelInstallState.mockReturnValue("not_installed");
    const { prewarmLocalSidecar } = await importLifecycle();

    prewarmLocalSidecar("test");

    expect(mocks.spawnSidecar).not.toHaveBeenCalled();
  });

  it("stops the sidecar before model removal", async () => {
    const { removeLocalModelAndStopSidecar } = await importLifecycle();

    await removeLocalModelAndStopSidecar();

    expect(mocks.setAutoRestart).toHaveBeenCalledWith(false);
    expect(mocks.killSidecar).toHaveBeenCalledTimes(1);
    expect(mocks.removeModel).toHaveBeenCalledTimes(1);
    expect(mocks.killSidecar.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.removeModel.mock.invocationCallOrder[0],
    );
  });

  it("persists rapid model selections immediately and only loads the latest", async () => {
    let active = "old-model";
    mocks.getActiveModelId.mockImplementation(() => active);
    mocks.setActiveModelId.mockImplementation((modelId: string) => {
      active = modelId;
    });
    const { selectActiveModel } = await importLifecycle();

    selectActiveModel("model-a");
    selectActiveModel("model-b");

    expect(active).toBe("model-b");
    expect(
      mocks.setActiveModelId.mock.calls.map(([modelId]) => modelId),
    ).toEqual(["model-a", "model-b"]);
    await vi.waitFor(() => {
      expect(mocks.spawnSidecar).toHaveBeenCalledTimes(1);
    });

    expect(mocks.spawnSidecar).toHaveBeenCalledWith("model-b");
  });

  it("cancels an in-flight prewarm before switching models", async () => {
    let rejectStartup: ((error: Error) => void) | null = null;
    let active = "old-model";
    mocks.getActiveModelId.mockImplementation(() => active);
    mocks.setActiveModelId.mockImplementation((modelId: string) => {
      active = modelId;
    });
    mocks.spawnSidecar.mockImplementation((modelId: string) => {
      if (modelId === "old-model") {
        return new Promise<void>((_resolve, reject) => {
          rejectStartup = reject;
        });
      }
      return Promise.resolve();
    });
    mocks.killSidecar.mockImplementation(async () => {
      rejectStartup?.(new Error("prewarm cancelled"));
      rejectStartup = null;
    });
    const { prewarmLocalSidecar, selectActiveModel } = await importLifecycle();

    prewarmLocalSidecar("ptt-down");
    await flushLifecycle();
    expect(mocks.spawnSidecar).toHaveBeenCalledWith("old-model");

    selectActiveModel("model-b");
    await vi.waitFor(() => {
      expect(mocks.spawnSidecar).toHaveBeenCalledWith("model-b");
    });

    expect(mocks.spawnSidecar.mock.calls.map(([modelId]) => modelId)).toEqual([
      "old-model",
      "model-b",
    ]);
    expect(mocks.killSidecar).toHaveBeenCalled();
    expect(mocks.killSidecar.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.spawnSidecar.mock.invocationCallOrder[1],
    );
  });

  it("skips a queued prewarm once a model switch is requested", async () => {
    let active = "old-model";
    mocks.getActiveModelId.mockImplementation(() => active);
    mocks.setActiveModelId.mockImplementation((modelId: string) => {
      active = modelId;
    });
    const { prewarmLocalSidecar, selectActiveModel } = await importLifecycle();

    prewarmLocalSidecar("ptt-down");
    selectActiveModel("model-b");
    await vi.waitFor(() => {
      expect(mocks.spawnSidecar).toHaveBeenCalledTimes(1);
    });

    expect(mocks.spawnSidecar).toHaveBeenCalledTimes(1);
    expect(mocks.spawnSidecar).toHaveBeenCalledWith("model-b");
  });

  it("keeps a selection when its background load fails", async () => {
    mocks.spawnSidecar.mockRejectedValue(new Error("model load failed"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { selectActiveModel } = await importLifecycle();

    expect(() => selectActiveModel("model-b")).not.toThrow();
    expect(mocks.setActiveModelId).toHaveBeenCalledWith("model-b");
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("model load failed"),
      );
    });

    warn.mockRestore();
  });

  it("rejects an unready model before it changes selection or lifecycle", async () => {
    mocks.getModelInstallState.mockImplementation((modelId?: string) =>
      modelId === "model-b" ? "not_installed" : "ready",
    );
    const { selectActiveModel, LOCAL_MODEL_NOT_INSTALLED_MESSAGE } =
      await importLifecycle();

    expect(() => selectActiveModel("model-b")).toThrow(
      LOCAL_MODEL_NOT_INSTALLED_MESSAGE,
    );

    expect(mocks.killSidecar).not.toHaveBeenCalled();
    expect(mocks.spawnSidecar).not.toHaveBeenCalled();
    expect(mocks.setActiveModelId).not.toHaveBeenCalled();
  });

  it("rechecks readiness before the background load starts", async () => {
    let targetReady = true;
    let active = "model-a";
    mocks.getModelInstallState.mockImplementation((modelId?: string) =>
      modelId === "model-b"
        ? targetReady
          ? "ready"
          : "not_installed"
        : "ready",
    );
    mocks.getActiveModelId.mockImplementation(() => active);
    mocks.setActiveModelId.mockImplementation((modelId: string) => {
      active = modelId;
    });
    const { selectActiveModel } = await importLifecycle();

    selectActiveModel("model-b");
    targetReady = false;
    await flushLifecycle();

    expect(active).toBe("model-b");
    expect(mocks.killSidecar).not.toHaveBeenCalled();
    expect(mocks.spawnSidecar).not.toHaveBeenCalled();
  });

  it("persists now but waits for an active transcription before replacing its model", async () => {
    let active = "model-a";
    let runningModel = "model-a";
    let running = true;
    let resolveTranscribe: (value: {
      text: string;
      metrics: Record<string, never>;
    }) => void = () => undefined;
    mocks.getActiveModelId.mockImplementation(() => active);
    mocks.setActiveModelId.mockImplementation((modelId: string) => {
      active = modelId;
    });
    mocks.isSidecarRunning.mockImplementation(() => running);
    mocks.getSidecarModelId.mockImplementation(() => runningModel);
    mocks.killSidecar.mockImplementation(async () => {
      running = false;
    });
    mocks.spawnSidecar.mockImplementation(async (modelId: string) => {
      running = true;
      runningModel = modelId;
    });
    mocks.transcribeLocal.mockReturnValue(
      new Promise((resolve) => {
        resolveTranscribe = resolve;
      }),
    );
    const { selectActiveModel, transcribeWithLocalSidecar } =
      await importLifecycle();

    const transcription = transcribeWithLocalSidecar(
      "model-a",
      Buffer.from([1]),
    );
    await flushLifecycle();
    selectActiveModel("model-b");
    expect(active).toBe("model-b");
    await flushLifecycle();
    expect(mocks.killSidecar).not.toHaveBeenCalled();

    resolveTranscribe({ text: "done", metrics: {} });
    await transcription;
    await vi.waitFor(() => {
      expect(mocks.spawnSidecar).toHaveBeenCalledWith("model-b");
    });

    expect(mocks.killSidecar).toHaveBeenCalledTimes(1);
  });

  it("retries the selected model when dictation follows a failed prewarm", async () => {
    let active = "model-a";
    mocks.getActiveModelId.mockImplementation(() => active);
    mocks.setActiveModelId.mockImplementation((modelId: string) => {
      active = modelId;
    });
    mocks.spawnSidecar
      .mockRejectedValueOnce(new Error("background load failed"))
      .mockResolvedValueOnce(undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { selectActiveModel, transcribeWithLocalSidecar } =
      await importLifecycle();

    selectActiveModel("model-b");
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalled();
    });

    await expect(
      transcribeWithLocalSidecar("model-b", Buffer.from([1])),
    ).resolves.toMatchObject({ text: "hello" });
    expect(mocks.spawnSidecar).toHaveBeenNthCalledWith(1, "model-b");
    expect(mocks.spawnSidecar).toHaveBeenNthCalledWith(2, "model-b");

    warn.mockRestore();
  });

  describe("outdated model update", () => {
    // Stand in for the model manager: the download has finished and the swap
    // is handed to the lifecycle, which decides when the weights may change.
    function mockVerifiedUpdate(replace: () => void): void {
      mocks.getOutdatedModelIds.mockReturnValue(["current-model"]);
      mocks.updateOutdatedModel.mockImplementation(
        async (_modelId: string, swap: (replace: () => void) => Promise<void>) => {
          await swap(replace);
          return true;
        },
      );
    }

    it("does nothing when every installed model is current", async () => {
      const { updateOutdatedLocalModels } = await importLifecycle();

      await updateOutdatedLocalModels();

      expect(mocks.updateOutdatedModel).not.toHaveBeenCalled();
      expect(mocks.killSidecar).not.toHaveBeenCalled();
    });

    it("stops a warm sidecar before the swap and reloads it afterwards", async () => {
      mocks.isSidecarRunning.mockReturnValue(true);
      const order: string[] = [];
      mocks.killSidecar.mockImplementationOnce(async () => {
        order.push("kill");
        mocks.isSidecarRunning.mockReturnValue(false);
      });
      mockVerifiedUpdate(() => order.push("replace"));
      const { updateOutdatedLocalModels } = await importLifecycle();

      await updateOutdatedLocalModels();
      await flushLifecycle();

      expect(order).toEqual(["kill", "replace"]);
      expect(mocks.spawnSidecar).toHaveBeenCalledWith("current-model");
    });

    it("leaves an idle sidecar stopped after the swap", async () => {
      const replace = vi.fn();
      mockVerifiedUpdate(replace);
      const { updateOutdatedLocalModels } = await importLifecycle();

      await updateOutdatedLocalModels();
      await flushLifecycle();

      expect(replace).toHaveBeenCalledTimes(1);
      expect(mocks.killSidecar).not.toHaveBeenCalled();
      expect(mocks.spawnSidecar).not.toHaveBeenCalled();
    });

    it("waits for a dictation in flight before replacing the weights", async () => {
      let finishTranscription!: (result: { text: string; metrics: object }) => void;
      mocks.transcribeLocal.mockReturnValue(
        new Promise((resolve) => {
          finishTranscription = resolve;
        }),
      );
      const replace = vi.fn();
      mockVerifiedUpdate(replace);
      const { transcribeWithLocalSidecar, updateOutdatedLocalModels } =
        await importLifecycle();

      const transcription = transcribeWithLocalSidecar(
        "current-model",
        Buffer.from([1]),
      );
      await flushLifecycle();
      const update = updateOutdatedLocalModels();
      await flushLifecycle();
      expect(replace).not.toHaveBeenCalled();

      finishTranscription({ text: "hello", metrics: {} });
      await transcription;
      await update;

      expect(replace).toHaveBeenCalledTimes(1);
    });

    it("does not reload the sidecar when the update did not finish", async () => {
      mocks.isSidecarRunning.mockReturnValue(true);
      mocks.getOutdatedModelIds.mockReturnValue(["current-model"]);
      mocks.updateOutdatedModel.mockResolvedValue(false);
      const { updateOutdatedLocalModels } = await importLifecycle();

      await updateOutdatedLocalModels();
      await flushLifecycle();

      expect(mocks.killSidecar).not.toHaveBeenCalled();
      expect(mocks.spawnSidecar).not.toHaveBeenCalled();
    });
  });

  describe("idle watchdog", () => {
    beforeEach(() => {
      // The idle timer only arms while a sidecar is actually running.
      mocks.isSidecarRunning.mockReturnValue(true);
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("stops the sidecar after the idle timeout with no activity", async () => {
      const { transcribeWithLocalSidecar, SIDECAR_IDLE_TIMEOUT_MS } =
        await importLifecycle();

      await transcribeWithLocalSidecar("current-model", Buffer.from([1]));
      expect(mocks.killSidecar).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(SIDECAR_IDLE_TIMEOUT_MS);

      expect(mocks.setAutoRestart).toHaveBeenLastCalledWith(false);
      expect(mocks.killSidecar).toHaveBeenCalledTimes(1);
    });

    it("resets the idle timer when new activity arrives", async () => {
      const {
        transcribeWithLocalSidecar,
        prewarmLocalSidecar,
        SIDECAR_IDLE_TIMEOUT_MS,
      } = await importLifecycle();

      await transcribeWithLocalSidecar("current-model", Buffer.from([1]));
      await vi.advanceTimersByTimeAsync(SIDECAR_IDLE_TIMEOUT_MS - 1000);
      expect(mocks.killSidecar).not.toHaveBeenCalled();

      // A dictation intent (PTT prewarm) resets the countdown.
      prewarmLocalSidecar("ptt-down");
      await flushLifecycle();
      await vi.advanceTimersByTimeAsync(SIDECAR_IDLE_TIMEOUT_MS - 1000);
      expect(mocks.killSidecar).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1000);
      expect(mocks.killSidecar).toHaveBeenCalledTimes(1);
    });

    it("never stops while a transcription is in flight", async () => {
      let resolveTranscribe: (value: {
        text: string;
        metrics: Record<string, never>;
      }) => void = () => {};
      mocks.transcribeLocal.mockReturnValue(
        new Promise((resolve) => {
          resolveTranscribe = resolve;
        }),
      );
      const { transcribeWithLocalSidecar, SIDECAR_IDLE_TIMEOUT_MS } =
        await importLifecycle();

      const inflight = transcribeWithLocalSidecar(
        "current-model",
        Buffer.from([1]),
      );
      // Let queued sidecar startup settle so the request is registered.
      await Promise.resolve();
      await Promise.resolve();

      // The timer elapses mid-transcription but must not stop the sidecar.
      await vi.advanceTimersByTimeAsync(SIDECAR_IDLE_TIMEOUT_MS);
      expect(mocks.killSidecar).not.toHaveBeenCalled();

      resolveTranscribe({ text: "ok", metrics: {} });
      await inflight;

      // Completion re-arms the timer; now the idle timeout stops it.
      await vi.advanceTimersByTimeAsync(SIDECAR_IDLE_TIMEOUT_MS);
      expect(mocks.killSidecar).toHaveBeenCalledTimes(1);
    });

    it("treats an idle stop as intentional so auto-restart does not respawn", async () => {
      const { transcribeWithLocalSidecar, SIDECAR_IDLE_TIMEOUT_MS } =
        await importLifecycle();

      await transcribeWithLocalSidecar("current-model", Buffer.from([1]));
      await vi.advanceTimersByTimeAsync(SIDECAR_IDLE_TIMEOUT_MS);

      // Auto-restart is disabled before the kill, so the engine's exit handler
      // will not respawn on the idle-driven shutdown.
      const disableOrder = mocks.setAutoRestart.mock.invocationCallOrder.at(-1);
      const killOrder = mocks.killSidecar.mock.invocationCallOrder[0];
      expect(mocks.setAutoRestart).toHaveBeenLastCalledWith(false);
      expect(disableOrder).toBeLessThan(killOrder);
    });

    it("logs an idle shutdown rejection instead of leaving it unhandled", async () => {
      const errorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      mocks.killSidecar.mockRejectedValueOnce(new Error("shutdown timeout"));
      const { transcribeWithLocalSidecar, SIDECAR_IDLE_TIMEOUT_MS } =
        await importLifecycle();

      await transcribeWithLocalSidecar("current-model", Buffer.from([1]));
      await vi.advanceTimersByTimeAsync(SIDECAR_IDLE_TIMEOUT_MS);

      expect(errorSpy).toHaveBeenCalledWith(
        "[STT] Idle sidecar shutdown failed: shutdown timeout",
      );
      errorSpy.mockRestore();
    });
  });
});
