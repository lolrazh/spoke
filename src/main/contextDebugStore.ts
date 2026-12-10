import * as fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { ContextDebugOverview, ContextDebugRun } from "../../shared/contextDebug";

const validId = (id: string) => /^[\w-]{1,80}$/u.test(id);
// Thirty minutes of 16 kHz mono 16-bit audio per dictation.
const MAX_AUDIO_BYTES = 16000 * 2 * 1800;
const MARKER = "recording.json";

type RunSummary = ContextDebugOverview["runs"][number];
const summarize = (run: ContextDebugRun): RunSummary =>
  ({ id: run.id, createdAt: run.createdAt, expected: run.expected, stages: run.events.map(event => event.stage) });

function wav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF"); header.writeUInt32LE(pcm.length + 36, 4); header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24); header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function writeRun(file: string, run: ContextDebugRun): Promise<void> {
  await fs.writeFile(`${file}.tmp`, JSON.stringify(run, null, 2), { mode: 0o600 });
  await fs.rename(`${file}.tmp`, file);
}

/**
 * Opt-in test data. Disk work is queued and is never awaited by dictation.
 *
 * A set has no run limit and keeps recording across restarts until it is
 * stopped, so it can collect weeks of ordinary dictation. Only runs still in
 * progress are held in memory; a finished run leaves a short summary behind.
 */
export class ContextDebugStore {
  private recording = false;
  private setId: string | null = null;
  private includeAudio = false;
  private runs = new Map<string, ContextDebugRun>();
  private done = new Map<string, RunSummary>();
  private audio = new Map<string, { chunks: Buffer[]; bytes: number; part: number; truncated?: boolean }>();
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private error?: string;

  constructor(readonly root: string) {}

  private location(setId: string, id?: string): string {
    if (!validId(setId) || (id !== undefined && !validId(id))) throw new Error("Invalid test ID.");
    return path.join(this.root, setId, ...(id ? [`${id}.json`] : []));
  }

  private enqueue(work: () => Promise<void>): void {
    if (this.pending >= 128) { this.error = "Debug storage is busy. Capture stopped."; this.recording = false; return; }
    this.pending++;
    this.queue = this.queue.then(work).catch(() => {
      this.error = "Could not save debug data. Capture stopped.";
      this.recording = false;
    }).finally(() => { this.pending--; });
  }

  private save(run: ContextDebugRun): void {
    if (!this.setId) return;
    const file = this.location(this.setId, run.id);
    this.enqueue(() => writeRun(file, run));
  }

  /** Change a run of the current set, whether it is in progress or already on disk. */
  private edit(id: string | undefined, change: (run: ContextDebugRun) => void): void {
    if (!id || !this.setId) return;
    const live = this.runs.get(id);
    if (live) { change(live); this.save(live); return; }
    const summary = this.done.get(id);
    if (!summary) return;
    const file = this.location(this.setId, id);
    this.enqueue(async () => {
      const run = JSON.parse(await fs.readFile(file, "utf8")) as ContextDebugRun;
      change(run);
      Object.assign(summary, summarize(run));
      await writeRun(file, run);
    });
  }

  private async readRuns(setId: string): Promise<ContextDebugRun[]> {
    const folder = this.location(setId);
    const files = await fs.readdir(folder);
    const runs = (await Promise.all(files.filter(file => file.endsWith(".json") && file !== "manifest.json").map(async file => {
      try { return JSON.parse(await fs.readFile(path.join(folder, file), "utf8")) as ContextDebugRun; } catch { return null; }
    }))).filter((run): run is ContextDebugRun => !!run && Array.isArray(run.events) && typeof run.createdAt === "string");
    return runs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async start(label: string, includeAudio: boolean): Promise<void> {
    this.recording = false;
    for (const id of this.audio.keys()) this.flushAudio(id);
    await this.queue;
    const id = `${new Date().toISOString().replace(/[:.]/gu, "-")}-${randomUUID().slice(0, 8)}`;
    const folder = this.location(id);
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    await fs.writeFile(path.join(folder, "manifest.json"), JSON.stringify({ schema: 1, id, label: label.trim().slice(0, 120) || "Context test", createdAt: new Date().toISOString(), includeAudio, sampleRate: 16000 }, null, 2), { mode: 0o600 });
    await fs.writeFile(path.join(this.root, MARKER), JSON.stringify({ setId: id, includeAudio }), { mode: 0o600 });
    this.runs.clear(); this.done.clear(); this.audio.clear(); this.error = undefined;
    this.setId = id; this.includeAudio = includeAudio; this.recording = true;
  }

  /** Continue the set that was recording when the app last quit. */
  async resume(): Promise<boolean> {
    if (this.recording) return true;
    try {
      const marker = JSON.parse(await fs.readFile(path.join(this.root, MARKER), "utf8")) as { setId?: unknown; includeAudio?: unknown };
      if (typeof marker.setId !== "string") return false;
      await fs.access(path.join(this.location(marker.setId), "manifest.json"));
      const saved = await this.readRuns(marker.setId);
      this.runs.clear(); this.done.clear(); this.audio.clear(); this.error = undefined;
      for (const run of saved) this.done.set(run.id, summarize(run));
      this.setId = marker.setId; this.includeAudio = marker.includeAudio === true; this.recording = true;
      return true;
    } catch { return false; }
  }

  stop(): void {
    this.recording = false;
    this.enqueue(() => fs.rm(path.join(this.root, MARKER), { force: true }));
  }

  begin(id: string, data: Record<string, unknown>): boolean {
    if (!this.recording || !validId(id) || this.runs.has(id) || this.done.has(id)) return false;
    const run: ContextDebugRun = { schema: 1, id, createdAt: new Date().toISOString(), expected: "", notes: "", events: [], audio: [] };
    this.runs.set(id, run);
    this.record(id, "begin", data);
    return true;
  }

  /** True for any run of the current set, including one that has already ended. */
  has(id?: string): boolean { return !!id && (this.runs.has(id) || this.done.has(id)); }

  record(id: string | undefined, stage: string, data: Record<string, unknown>): void {
    const at = Date.now();
    this.edit(id, run => {
      if (run.events.length < 256) run.events.push({ atMs: at - Date.parse(run.createdAt), stage, data });
    });
    // The paste and any later edit can still arrive; they are added on disk.
    const live = id && stage === "end" ? this.runs.get(id) : undefined;
    if (live) { this.done.set(live.id, summarize(live)); this.runs.delete(live.id); this.audio.delete(live.id); }
  }

  image(id: string, base64: unknown): void {
    if (!this.has(id) || !this.setId || typeof base64 !== "string" || base64.length > 4_000_000) return;
    const bytes = Buffer.from(base64, "base64");
    if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return;
    const file = path.join(this.location(this.setId), `${id}.png`);
    this.enqueue(() => fs.writeFile(file, bytes, { mode: 0o600 }));
    this.edit(id, run => { run.image = `${id}.png`; });
  }

  appendAudio(id: string | undefined, pcm: Buffer): void {
    if (!id || !this.includeAudio || !this.runs.has(id)) return;
    const current = this.audio.get(id) ?? { chunks: [], bytes: 0, part: 0 };
    this.audio.set(id, current);
    if (current.bytes + pcm.length > MAX_AUDIO_BYTES) {
      // Never drop audio silently: a short clip would look like a model error.
      if (!current.truncated) { current.truncated = true; this.record(id, "audio-truncated", { keptBytes: current.bytes }); }
      return;
    }
    current.chunks.push(Buffer.from(pcm)); current.bytes += pcm.length;
  }

  flushAudio(id?: string): void {
    if (!id || !this.setId) return;
    const audio = this.audio.get(id), run = this.runs.get(id);
    if (!audio?.chunks.length || !run) return;
    const name = `${id}-audio-${audio.part++}.wav`;
    const file = path.join(this.location(this.setId), name);
    const chunks = audio.chunks; audio.chunks = [];
    run.audio.push(name);
    this.enqueue(() => fs.writeFile(file, wav(Buffer.concat(chunks)), { mode: 0o600 }));
    this.save(run);
  }

  async overview(selected?: string): Promise<ContextDebugOverview> {
    await this.queue;
    const entries = await fs.readdir(this.root, { withFileTypes: true }).catch(() => []);
    const sets = (await Promise.all(entries.filter(entry => entry.isDirectory() && validId(entry.name)).map(async entry => {
      try { const data = JSON.parse(await fs.readFile(path.join(this.location(entry.name), "manifest.json"), "utf8")); return { id: entry.name, label: String(data.label).slice(0, 120) }; } catch { return null; }
    }))).filter((item): item is { id: string; label: string } => !!item).sort((a, b) => b.id.localeCompare(a.id));
    const setId = selected ?? this.setId ?? sets[0]?.id ?? null;
    let runs: RunSummary[] = [];
    if (setId === this.setId) runs = [...this.done.values(), ...[...this.runs.values()].map(summarize)];
    else if (setId) runs = (await this.readRuns(setId)).map(summarize);
    return { recording: this.recording, setId, root: this.root, error: this.error, sets, runs: runs.reverse() };
  }

  async read(setId: string, id: string): Promise<{ run: ContextDebugRun; image?: string }> {
    await this.queue;
    const run = JSON.parse(await fs.readFile(this.location(setId, id), "utf8")) as ContextDebugRun;
    const png = await fs.readFile(path.join(this.location(setId), `${id}.png`)).catch(() => undefined);
    return { run, ...(png ? { image: `data:image/png;base64,${png.toString("base64")}` } : {}) };
  }

  async annotate(setId: string, id: string, expected: string, notes: string): Promise<void> {
    const { run } = await this.read(setId, id);
    const current = setId === this.setId ? this.runs.get(id) ?? run : run;
    current.expected = expected.slice(0, 4000); current.notes = notes.slice(0, 4000);
    const summary = setId === this.setId ? this.done.get(id) : undefined;
    if (summary) summary.expected = current.expected;
    const file = this.location(setId, id);
    this.enqueue(() => writeRun(file, current));
    await this.queue;
  }

  async remove(setId: string, id: string): Promise<void> {
    this.location(setId, id);
    if (setId === this.setId) { this.runs.delete(id); this.done.delete(id); this.audio.delete(id); }
    await this.queue;
    const folder = this.location(setId);
    for (const file of await fs.readdir(folder)) {
      if (file === `${id}.json` || file === `${id}.png` || file === `${id}.json.tmp` || (file.startsWith(`${id}-audio-`) && file.endsWith(".wav"))) await fs.unlink(path.join(folder, file));
    }
  }

  folder(setId?: string): string { return setId ? this.location(setId) : this.root; }
}
