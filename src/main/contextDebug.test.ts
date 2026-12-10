import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  app: { isPackaged: false, getPath: () => "/tmp/spoke-test", getVersion: () => "9.9.9" },
  start: vi.fn(), resume: vi.fn(), begin: vi.fn(), record: vi.fn(), has: vi.fn(),
}));
vi.mock("electron", () => ({ app: mocks.app, ipcMain: {}, shell: {} }));
vi.mock("./contextDebugStore", () => ({ ContextDebugStore: class {
  start = mocks.start; resume = mocks.resume; begin = mocks.begin; record = mocks.record; has = mocks.has;
} }));
import { resumeContextDebug, startDevelopmentContextDebug } from "./contextDebug";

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
  it("resumes only in builds that show the recorder's controls", async () => {
    vi.stubEnv("SF_DEVTOOLS", "");
    await resumeContextDebug();
    expect(mocks.resume).not.toHaveBeenCalled();
    vi.stubEnv("SF_DEVTOOLS", "1");
    await resumeContextDebug();
    expect(mocks.resume).toHaveBeenCalledOnce();
  });
});
