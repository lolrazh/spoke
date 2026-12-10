// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ContextDebugStore } from "./contextDebugStore";

let temp: string;
beforeEach(async () => { temp = await fs.mkdtemp(path.join(os.tmpdir(), "spoke-debug-test-")); });
afterEach(async () => { await fs.rm(temp, { recursive: true, force: true }); });
describe("local debug datasets", () => {
  it("writes nothing until explicitly started", async () => {
    const store = new ContextDebugStore(path.join(temp, "sets"));
    expect(store.begin("test", {})).toBe(false);
    store.record("test", "raw", { text: "private" });
    expect((await store.overview()).recording).toBe(false);
    expect(await fs.readdir(temp)).toEqual([]);
  });
  it("persists trace and labels, reopens after restart, and keeps audio opt-in", async () => {
    const store = new ContextDebugStore(temp);
    await store.start("App test", false);
    expect(store.begin("run-a", {})).toBe(true);
    store.record("run-a", "correction", { raw: "D flash two", corrected: "DFlash2 two" });
    store.appendAudio("run-a", Buffer.alloc(32)); store.flushAudio("run-a");
    const overview = await store.overview();
    await store.annotate(overview.setId!, "run-a", "DFlash2", "Visible in heading");
    store.stop();
    expect(store.begin("run-b", {})).toBe(false);
    await store.overview();
    const reopened = new ContextDebugStore(temp);
    expect(await reopened.resume()).toBe(false);
    const saved = await reopened.overview();
    expect(saved.recording).toBe(false);
    expect(saved.sets[0].label).toBe("App test");
    const { run } = await reopened.read(saved.setId!, "run-a");
    expect(run.expected).toBe("DFlash2"); expect(run.audio).toEqual([]);
    expect(run.events[1].data.raw).toBe("D flash two");
    expect((await fs.stat(path.join(temp, saved.setId!, "run-a.json"))).mode & 0o777).toBe(0o600);
  });
  it("saves valid WAV clips and deletes all artifacts for a removed run", async () => {
    const store = new ContextDebugStore(temp);
    await store.start("Audio test", true); store.begin("run-a", {});
    store.appendAudio("run-a", Buffer.from([1, 2, 3, 4])); store.flushAudio("run-a");
    store.image("run-a", "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR9sAAAAASUVORK5CYII=");
    const { setId } = await store.overview();
    const { run, image } = await store.read(setId!, "run-a");
    expect(image).toMatch(/^data:image\/png;base64,/u);
    const wav = await fs.readFile(path.join(temp, setId!, run.audio[0]));
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF"); expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.subarray(44)).toEqual(Buffer.from([1, 2, 3, 4]));
    await store.remove(setId!, "run-a");
    store.record("run-a", "late", { text: "should not return" });
    expect((await store.overview()).runs).toEqual([]);
    expect(await fs.readdir(path.join(temp, setId!))).toEqual(["manifest.json"]);
  });
  it("has no run limit and rejects path traversal", async () => {
    const store = new ContextDebugStore(temp);
    await store.start("Long test", false);
    for (let i = 0; i < 120; i++) {
      expect(store.begin(`run-${i}`, {})).toBe(true);
      store.record(`run-${i}`, "end", {});
      // Real dictations are seconds apart; let the queued writes finish.
      if (i % 20 === 19) await store.overview();
    }
    const overview = await store.overview();
    expect(overview.recording).toBe(true); expect(overview.runs).toHaveLength(120);
    expect(overview.runs[0].id).toBe("run-119");
    await expect(store.read("../outside", "run")).rejects.toThrow("Invalid test ID");
    await expect(store.read(overview.setId!, "../../secret")).rejects.toThrow("Invalid test ID");
  });
  it("keeps recording into the same set after a restart, until stopped", async () => {
    const store = new ContextDebugStore(temp);
    await store.start("Daily use", true);
    store.begin("monday", {}); store.record("monday", "end", {});
    const { setId } = await store.overview();

    const restarted = new ContextDebugStore(temp);
    expect(await restarted.resume()).toBe(true);
    expect(restarted.begin("monday", {})).toBe(false);
    expect(restarted.begin("tuesday", {})).toBe(true);
    restarted.appendAudio("tuesday", Buffer.from([1, 2])); restarted.flushAudio("tuesday");
    const overview = await restarted.overview();
    expect(overview.setId).toBe(setId);
    expect(overview.runs.map(run => run.id)).toEqual(["tuesday", "monday"]);
    expect((await restarted.read(setId!, "tuesday")).run.audio).toHaveLength(1);

    restarted.stop();
    await restarted.overview();
    expect(await new ContextDebugStore(temp).resume()).toBe(false);
  });
  it("adds the paste and later edits to a run that has already ended", async () => {
    const store = new ContextDebugStore(temp);
    await store.start("Late events", false);
    store.begin("run-a", {});
    store.record("run-a", "end", {});
    expect(store.has("run-a")).toBe(true);
    store.record("run-a", "edit-after-paste", { before: "Ask Prianka.", after: "Ask Priyanka." });
    const overview = await store.overview();
    expect(overview.runs[0].stages).toEqual(["begin", "end", "edit-after-paste"]);
    const { run } = await store.read(overview.setId!, "run-a");
    expect(run.events[2].data.after).toBe("Ask Priyanka.");
    await store.annotate(overview.setId!, "run-a", "Ask Priyanka.", "");
    expect((await store.overview()).runs[0].expected).toBe("Ask Priyanka.");
    expect((await store.read(overview.setId!, "run-a")).run.events).toHaveLength(3);
  });
  it("records when a very long dictation loses audio", async () => {
    const store = new ContextDebugStore(temp);
    await store.start("Long audio", true);
    store.begin("run-a", {});
    const minute = Buffer.alloc(16000 * 2 * 60);
    for (let i = 0; i < 31; i++) store.appendAudio("run-a", minute);
    store.flushAudio("run-a");
    const overview = await store.overview();
    expect(overview.runs[0].stages).toEqual(["begin", "audio-truncated"]);
    const { run } = await store.read(overview.setId!, "run-a");
    const clip = await fs.stat(path.join(temp, overview.setId!, run.audio[0]));
    expect(clip.size).toBe(44 + 16000 * 2 * 1800);
  });
});
