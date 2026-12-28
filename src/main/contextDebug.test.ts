import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  app: { isPackaged: false, getPath: () => "/tmp/spoke-test", getVersion: () => "9.9.9" },
  start: vi.fn(), resume: vi.fn(), begin: vi.fn(), record: vi.fn(), has: vi.fn(),
}));
vi.mock("electron", () => ({ app: mocks.app }));
vi.mock("./contextDebugStore", () => ({ ContextDebugStore: class {
  start = mocks.start; resume = mocks.resume; begin = mocks.begin; record = mocks.record; has = mocks.has;
} }));
import {
  beginContextDebug, claimContextPaste, recordContextEdit, recordContextOutcome,
  resumeContextDebug, startDevelopmentContextDebug,
} from "./contextDebug";

beforeEach(() => {
  vi.clearAllMocks(); mocks.app.isPackaged = false; mocks.start.mockResolvedValue(undefined);
  mocks.resume.mockResolvedValue(true); mocks.begin.mockReturnValue(true); mocks.has.mockReturnValue(true);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("development context test recording", () => {
  it("does not record without an explicit test label", async () => {
    vi.stubEnv("SPOKE_CONTEXT_TEST_SET", "");
    await startDevelopmentContextDebug();
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("ignores launch flags in packaged apps", async () => {
    mocks.app.isPackaged = true;
    vi.stubEnv("SPOKE_CONTEXT_TEST_SET", "Local test");
    await startDevelopmentContextDebug();
    expect(mocks.start).not.toHaveBeenCalled();
  });
  it("keeps audio opt-in separate from screen traces", async () => {
    vi.stubEnv("SPOKE_CONTEXT_TEST_SET", "Local test");
    vi.stubEnv("SPOKE_CONTEXT_TEST_AUDIO", "");
    await startDevelopmentContextDebug();
    expect(mocks.start).toHaveBeenLastCalledWith("Local test", false);
    vi.stubEnv("SPOKE_CONTEXT_TEST_AUDIO", "1");
    await startDevelopmentContextDebug();
    expect(mocks.start).toHaveBeenLastCalledWith("Local test", true);
  });
});

describe("continuous test recording", () => {
  it("resumes only in development launches", async () => {
    vi.stubEnv("SF_DEVTOOLS", "");
    await resumeContextDebug();
    expect(mocks.resume).not.toHaveBeenCalled();
    vi.stubEnv("SF_DEVTOOLS", "1");
    await resumeContextDebug();
    expect(mocks.resume).toHaveBeenCalledOnce();
  });
  it("never resumes in a packaged app, even with the development flag", async () => {
    mocks.app.isPackaged = true;
    vi.stubEnv("SF_DEVTOOLS", "1");
    await resumeContextDebug();
    expect(mocks.resume).not.toHaveBeenCalled();
  });
  it("names the build that made each run", () => {
    beginContextDebug("run-a", { screenContext: true });
    expect(mocks.begin).toHaveBeenCalledWith("run-a", { screenContext: true, appVersion: "9.9.9" });
  });
  it("ties a later edit to the dictation whose text was pasted", () => {
    recordContextOutcome("run-a", "Ask Prianka.");
    expect(mocks.record).toHaveBeenLastCalledWith("run-a", "renderer-final", { text: "Ask Prianka." });
    expect(claimContextPaste("Ask Prianka.")).toBe("run-a");
    recordContextEdit({ before: "Ask Prianka.", after: "Ask Priyanka.", verified: true, startedAt: 5 });
    expect(mocks.record).toHaveBeenLastCalledWith("run-a", "edit-after-paste", { before: "Ask Prianka.", after: "Ask Priyanka.", verified: true, startedAt: 5 });
  });
  it("keeps a paste of other text out of the run", () => {
    recordContextOutcome("run-a", "Ask Prianka.");
    expect(claimContextPaste("An older transcript")).toBeUndefined();
    mocks.record.mockClear();
    recordContextEdit({ before: "An older transcript", after: "A newer one" });
    expect(mocks.record).not.toHaveBeenCalled();
    // The claim is spent: the same text pasted again later belongs to no run.
    expect(claimContextPaste("Ask Prianka.")).toBeUndefined();
  });
});
