import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { getHelperPath } from "./helperPaths";
import { screenContextSession } from "./screenContextSession";
import { contextDictionary, clearContextVocabulary } from "./contextVocabulary";
import { contextDebugEnabled, recordContextDebug, recordNativeContextDebug } from "./contextDebug";

let child: ChildProcessWithoutNullStreams | null = null;
let deadline: ReturnType<typeof setTimeout> | undefined;
let pendingId: string | null = null;
let retryAfter = 0;
// Bound capture work. Prompt creation and final correction use only results
// already available; this deadline never extends decode or paste time.
const DEADLINE_MS = 8000;
// macOS deletes the compiled model for accurate screenshot reading when the
// disk runs low, and only a new process compiles it again. The worker reports
// a failed read, or a failed first attempt, and keeps going in fast mode.
// Replace it between dictations. Each new worker compiles the model again,
// which takes about half a minute of background work, so do this at most
// once an hour: while the disk stays low the model is deleted again within
// minutes. A request inside that hour waits for the first dictation after it.
const REPLACE_GAP_MS = 60 * 60_000;
let replaceRequested = false;
let replacedAt = Number.NEGATIVE_INFINITY;

function replaceWorkerWhenIdle(): void {
  if (!replaceRequested || screenContextSession.active) return;
  if (Date.now() - replacedAt < REPLACE_GAP_MS) return;
  replacedAt = Date.now();
  console.info("[Context] Replacing the capture worker after a failed accurate read");
  stopScreenContext();
  startWorker(true);
}

export function stopScreenContext(): void {
  clearContextVocabulary();
  screenContextSession.clear();
  clearTimeout(deadline);
  const previous = child;
  child = null;
  pendingId = null;
  previous?.kill("SIGKILL");
}

// Keep one idle worker while enabled. Cancel stops screen watching; retaining
// the process avoids repeating macOS capture startup after each short pause.
export function prewarmScreenContext(): void {
  startWorker(true);
}

function startWorker(warmVision: boolean): void {
  if (child || process.platform !== "darwin") return;
  // A broken helper must not enter a restart loop on each key event.
  if (Date.now() < retryAfter) return;
  const path = getHelperPath();
  if (!existsSync(path)) return;
  const worker = spawn(path, ["--mode=context-daemon"], { stdio: "pipe" });
  replaceRequested = false;
  worker.stderr.resume();
  child = worker;
  let buffer = "";
  worker.stdout.setEncoding("utf8");
  worker.stdout.on("data", (chunk: string) => {
    if (child !== worker) return;
    buffer += chunk;
    if (buffer.length > 4_200_000) { stopScreenContext(); return; }
    let end: number;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      try {
        const result = JSON.parse(line);
        if (result.event === "warm-ready") continue;
        if (result.event === "accurate-failed") { replaceRequested = true; replaceWorkerWhenIdle(); continue; }
        if (result.event === "debug-stage") { recordContextDebug(result.id, "capture-stage", { stage: result.stage, nativeMs: result.ms }); continue; }
        if (result.event === "debug") { recordNativeContextDebug(result.id, result); continue; }
        recordContextDebug(result.id, "capture-result", { source: result.source, status: result.status, nativeMs: result.ms, terms: result.terms });
        if (result.status === "target-changed") {
          screenContextSession.invalidate(result.id);
          clearContextVocabulary();
        }
        if (result.id !== pendingId) continue;
        // A quick Accessibility result can arrive before the full-window OCR.
        // Keep the deadline until the final result; never wait on the transcription path.
        if (result.status !== "partial") {
          clearTimeout(deadline);
          pendingId = null;
        }
        const accepted = screenContextSession.accept(result.id, result.terms);
        recordContextDebug(result.id, "context-acceptance", { accepted, terms: screenContextSession.read(result.id) });
        if (accepted) contextDictionary(result.id);
        // Never log pixels, screen text, window titles, or the extracted terms.
        console.info("[Context] Local capture", {
          source: result.source, status: result.status, ms: result.ms,
          terms: Array.isArray(result.terms) ? result.terms.length : 0, accepted,
        });
      } catch { /* Ignore non-protocol startup output. */ }
    }
  });
  const failed = () => {
    if (child !== worker) return;
    retryAfter = Date.now() + 5000;
    stopScreenContext();
  };
  worker.stdin.on("error", failed);
  worker.on("error", failed);
  worker.on("exit", failed);
  // Idle preparation reads no screen. An on-demand capture must not queue
  // behind a synthetic OCR job, especially when Accessibility is sufficient.
  if (warmVision) worker.stdin.write('{"command":"warm"}\n');
}

export function beginScreenContext(id: string): void {
  clearTimeout(deadline);
  // Supersede blocked capture rather than queue work from a previous utterance.
  if (pendingId) stopScreenContext();
  clearContextVocabulary();
  screenContextSession.begin(id);
  startWorker(false);
  if (!child) { recordContextDebug(id, "capture-unavailable", {}); return; }
  pendingId = id;
  child.stdin.write(JSON.stringify({ command: "capture", id, debug: contextDebugEnabled(id) }) + "\n");
  deadline = setTimeout(() => {
    recordContextDebug(id, "capture-timeout", { deadlineMs: DEADLINE_MS });
    screenContextSession.freeze(id);
    stopScreenContext();
  }, DEADLINE_MS);
  deadline.unref?.();
}

export function markScreenContextSpeechStopped(id: string): void {
  if (screenContextSession.owns(id)) recordContextDebug(id, "speech-stopped", { termsReady: screenContextSession.read(id) });
}

/** Take what is ready at the point of use. Never wait for the capture worker. */
export function freezeScreenContext(id: string): void {
  if (!screenContextSession.owns(id)) return;
  recordContextDebug(id, "context-frozen", { termsReady: screenContextSession.read(id) });
  screenContextSession.freeze(id);
}

export function endScreenContext(id: string): void {
  if (!screenContextSession.owns(id)) return;
  screenContextSession.end(id);
  clearContextVocabulary();
  child?.stdin.write(JSON.stringify({ command: "cancel", id }) + "\n");
  if (pendingId === id) { stopScreenContext(); startWorker(true); }
  replaceWorkerWhenIdle();
}
