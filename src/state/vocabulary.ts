/**
 * The last dictionary the main process returned. The Dictionary section paints
 * from it on its first frame, then refreshes; the main process stays the owner.
 */
let snapshot: string[] | null = null;

export function getVocabularySnapshot(): string[] | null {
  return snapshot;
}

export function setVocabularySnapshot(dictionary: string[]): void {
  snapshot = dictionary;
}

/** Read the dictionary from the main process and remember it. */
export async function loadVocabularySnapshot(): Promise<string[]> {
  const result = await window.electron?.getVocabularyDictionary?.();
  if (Array.isArray(result?.dictionary)) snapshot = result.dictionary;
  return snapshot ?? [];
}
