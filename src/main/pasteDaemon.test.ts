import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("child_process", () => ({ spawn: mocks.spawn, default: { spawn: mocks.spawn } }));
vi.mock("fs", () => ({ existsSync: () => true, default: { existsSync: () => true } }));
vi.mock("./helperPaths", () => ({ getHelperPath: () => "/fixture/helper" }));

describe("paste helper replies", () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); });
  async function setup() {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn(), killed: false });
    const writes: string[] = [];
    child.stdin.on("data", chunk => writes.push(chunk.toString()));
    mocks.spawn.mockReturnValue(child);
    const daemon = await import("./pasteDaemon");
    daemon.preSpawnPasteHelper();
    child.stdout.emit("data", "paste-daemon-ready\n");
    return { child, writes, daemon };
  }
  it("completes paste on ACK and reports the clipboard read", async () => {
    const { child, writes, daemon } = await setup();
    const pasted = daemon.insertViaPasteDaemon("hello", 42);
    await vi.waitFor(() => expect(writes.some(line => line.startsWith("paste-text:42:"))).toBe(true));
    child.stdout.emit("data", "clipboard-token:7\nclipboard-read:7\npaste-done\n");
    const result = await pasted;
    expect(await result.clipboardRead).toBe(true);
    child.emit("exit");
  });
  it("reports an unread paste at once and counts a read that arrives late", async () => {
    const { child, writes, daemon } = await setup();
    vi.useFakeTimers();
    try {
      const pasted = daemon.insertViaPasteDaemon("hello", 42);
      await vi.waitFor(() => expect(writes.some(line => line.startsWith("paste-text:42:"))).toBe(true));
      child.stdout.emit("data", "clipboard-token:3\npaste-done\n");
      const result = await pasted;
      await vi.advanceTimersByTimeAsync(daemon.CLIPBOARD_READ_TIMEOUT_MS);
      expect(await result.clipboardRead).toBe(false);
      expect(result.clipboardWasRead()).toBe(false);
      child.stdout.emit("data", "clipboard-read:3\n");
      expect(result.clipboardWasRead()).toBe(true);
      expect(result.clipboardWasRead()).toBe(true);
    } finally {
      vi.useRealTimers();
      child.emit("exit");
    }
  });
});
