// Local integration probe. Synthetic images and supplied ASR text only.
// Usage: node scripts/test-context-pipeline.mjs [asr-json]
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const temp = await fs.mkdtemp(path.join(os.tmpdir(), "spoke-pipeline-"));
try {
  const test = path.join(temp, "native-test");
  execFileSync("clang", ["-x", "objective-c", "-fobjc-arc", "-mmacosx-version-min=14.0",
    ...["AppKit", "ApplicationServices", "Vision", "NaturalLanguage", "ScreenCaptureKit"].flatMap(name => ["-framework", name]),
    path.join(root, "native/tests/screen-context-test.m"), "-o", test]);
  const matrix = JSON.parse(execFileSync(test, { encoding: "utf8", timeout: 20_000, maxBuffer: 2_000_000 }));
  const modulePath = path.join(temp, "pipeline.mjs");
  await build({ stdin: { contents: [
    'export { normalizeTranscript, prepareTranscriptPostprocessing } from "./src/main/transcriptPostprocessing";',
    'export { ScreenContextSession } from "./src/main/screenContextSession";',
    'export { editLearningCandidate } from "./src/main/editLearningCandidate";',
  ].join("\n"), resolveDir: root }, outfile: modulePath, bundle: true, platform: "node", format: "esm" });
  const { normalizeTranscript, prepareTranscriptPostprocessing, ScreenContextSession, editLearningCandidate } = await import(pathToFileURL(modulePath).href);
  const session = new ScreenContextSession();
  const raw = process.argv[2] ? JSON.parse(await fs.readFile(process.argv[2], "utf8")).results[0].raw : "Use D flash two for this project.";
  const expected = raw.replace(/D flash(?: two|2)/u, "DFlash2");
  assert.ok(expected.includes("DFlash2"), "Probe input must include D flash two or D flash2");
  const rows = [];
  for (const [index, sample] of matrix.cases.entries()) {
    const id = `fixture-${index}`;
    session.begin(id);
    session.accept(id, sample.ocr.selectedTerms);
    session.freeze(id);
    const dictionary = session.read(id);
    prepareTranscriptPostprocessing(dictionary);
    const start = performance.now();
    const corrected = normalizeTranscript(raw, "parakeet", dictionary);
    const correctionMs = performance.now() - start;
    assert.equal(session.accept(id, ["StaleName"]), false, "Frozen context accepted a late result");
    session.end(id);
    assert.deepEqual(session.read(id), [], "Context leaked into the next dictation");
    if (sample.scale === 1.5) assert.equal(corrected, expected, "OCR to final text failed at fixture scale");
    rows.push({ fontPoints: sample.fontPoints, scale: sample.scale, dark: sample.dark, ocrMs: sample.ms, correctionMs, passed: corrected === expected, corrected });
  }
  assert.deepEqual(editLearningCandidate("Use D flash two.", "Use DFlash2.", ["DFlash2"]), { from: "D flash two", to: "DFlash2" });
  assert.equal(editLearningCandidate("Use DFlash3.", "Use DFlash2.", ["DFlash2"]), null);
  const report = { scope: "Synthetic OCR -> native name extraction -> session freeze -> real correction. No live AX, microphone, or paste test.", raw, expected, nameAssertions: matrix.nameAssertions, cases: rows };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
