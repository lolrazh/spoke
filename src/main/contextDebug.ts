import { app, ipcMain, shell } from "electron";
import path from "node:path";
import { ContextDebugStore } from "./contextDebugStore";

let store: ContextDebugStore | undefined;
const getStore = () => store ??= new ContextDebugStore(path.join(app.getPath("userData"), "context-debug"));

// The dictation whose text is about to be pasted, and the last one that was.
let awaitingPaste: { id: string; text: string } | undefined;
let lastPasted: string | undefined;

export function beginContextDebug(id: string, data: Record<string, unknown>): boolean {
  // A set can span weeks of builds, so each run names the one that made it.
  return store?.begin(id, { ...data, appVersion: app.getVersion() }) ?? false;
}

/** The renderer's final text for a recorded dictation. Its paste follows. */
export function recordContextOutcome(id: string, text: string): void {
  if (!store?.has(id)) return;
  store.record(id, "renderer-final", { text: text.slice(0, 20_000) });
  awaitingPaste = { id, text };
}

/**
 * The recorded dictation this paste belongs to, if any. A paste of other text,
 * such as the paste-last shortcut, belongs to no run.
 */
export function claimContextPaste(text: string): string | undefined {
  lastPasted = awaitingPaste?.text === text ? awaitingPaste.id : undefined;
  awaitingPaste = undefined;
  return lastPasted;
}

/** What the user changed the pasted text to. The native watcher follows only the latest paste. */
export function recordContextEdit(event: unknown): void {
  if (!lastPasted || !event || typeof event !== "object") return;
  const { before, after, verified, startedAt } = event as Record<string, unknown>;
  if (typeof before !== "string" || typeof after !== "string") return;
  store?.record(lastPasted, "edit-after-paste", { before: before.slice(0, 20_000), after: after.slice(0, 20_000), verified, startedAt });
}
export function contextDebugEnabled(id?: string): boolean { return store?.has(id) ?? false; }
export function recordContextDebug(id: string | undefined, stage: string, data: Record<string, unknown>): void { store?.record(id, stage, data); }
export function recordContextAudio(id: string | undefined, pcm: Buffer): void { store?.appendAudio(id, pcm); }
export function finishContextAudio(id?: string): void { store?.flushAudio(id); }
export function recordNativeContextDebug(id: string, value: Record<string, unknown>): void {
  if (!store?.has(id)) return;
  const { png, ...details } = value;
  store.record(id, "native-context", details);
  store.image(id, png);
}

/** A development launch can explicitly opt into the same bounded local test set. */
export async function startDevelopmentContextDebug(): Promise<void> {
  const label = process.env.SPOKE_CONTEXT_TEST_SET;
  if (!label?.trim() || app.isPackaged) return;
  try {
    await getStore().start(label, process.env.SPOKE_CONTEXT_TEST_AUDIO === "1");
    console.info("[ContextDebug] Local development test recording started");
  } catch (error) {
    console.warn("[ContextDebug] Could not start local test recording", error);
  }
}

/**
 * Continue the set that was recording at the last quit. Only builds that show
 * the recorder's controls do this, so no other build can record unseen.
 */
export async function resumeContextDebug(): Promise<void> {
  const flag = process.env.SF_DEVTOOLS;
  if (flag !== "1" && flag !== "true") return;
  if (await getStore().resume()) console.info("[ContextDebug] Local test recording resumed");
}

export function registerContextDebugIpc(): void {
  void resumeContextDebug().then(startDevelopmentContextDebug);
  ipcMain.handle("context-debug:start", async (_event, label: unknown, audio: unknown) => {
    await getStore().start(typeof label === "string" ? label : "Context test", audio === true);
    return getStore().overview();
  });
  ipcMain.handle("context-debug:stop", () => { getStore().stop(); return getStore().overview(); });
  ipcMain.handle("context-debug:overview", (_event, setId?: string) => getStore().overview(setId));
  ipcMain.handle("context-debug:read", (_event, setId: string, id: string) => getStore().read(setId, id));
  ipcMain.handle("context-debug:annotate", (_event, setId: string, id: string, expected: unknown, notes: unknown) => getStore().annotate(setId, id, typeof expected === "string" ? expected : "", typeof notes === "string" ? notes : ""));
  ipcMain.handle("context-debug:remove", (_event, setId: string, id: string) => getStore().remove(setId, id));
  ipcMain.handle("context-debug:open", async (_event, setId?: string) => {
    const error = await shell.openPath(getStore().folder(setId));
    if (error) throw new Error(error);
  });
}
