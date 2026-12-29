import { useState, useEffect, useCallback } from "react";
import {
  getVocabularySnapshot,
  loadVocabularySnapshot,
  setVocabularySnapshot,
} from "../state/vocabulary";

/**
 * Renderer projection of the main process's vocabulary service. Mutations are
 * atomic commands; the returned canonical dictionary is the only state applied
 * locally, so validation and persistence rules stay out of the renderer.
 */
export function useVocabulary() {
  const [dictionary, setDictionary] = useState<string[]>(
    () => getVocabularySnapshot() ?? [],
  );
  const [loaded, setLoaded] = useState(
    () => getVocabularySnapshot() !== null,
  );
  const apply = useCallback((next: string[]) => {
    setVocabularySnapshot(next);
    setDictionary((previous) =>
      previous.length === next.length &&
      previous.every((word, index) => word === next[index])
        ? previous
        : next,
    );
  }, []);

  useEffect(() => {
    let isMounted = true;

    (async () => {
      try {
        const words = await loadVocabularySnapshot();
        if (isMounted) apply(words);
      } catch {
        // Keep the words already shown; the next open reads them again.
      } finally {
        if (isMounted) setLoaded(true);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [apply]);

  const addWord = useCallback(
    async (word: string) => {
      const result = await window.electron?.addVocabularyEntry?.(word);
      if (result?.ok) apply(result.dictionary);
    },
    [apply],
  );

  const removeWord = useCallback(
    async (word: string) => {
      const result = await window.electron?.removeVocabularyEntry?.(word);
      if (result?.ok) apply(result.dictionary);
    },
    [apply],
  );

  const editWord = useCallback(
    async (oldWord: string, newWord: string) => {
      const result = await window.electron?.updateVocabularyEntry?.(
        oldWord,
        newWord,
      );
      if (result?.ok) apply(result.dictionary);
    },
    [apply],
  );

  return { dictionary, addWord, removeWord, editWord, loaded };
}
