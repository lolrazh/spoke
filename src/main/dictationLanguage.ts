/**
 * Dictation language
 *
 * One language preference shared by every local model. Each model only offers
 * what it can transcribe, so a saved language the active model lacks falls
 * back to English without being forgotten.
 */

import type { LocalModelFamily } from "../types/shared";
import { getModelFamily } from "./localModelContract";
import { getActiveModelId } from "./modelManager";
import { saveAppPreferences } from "./preferences";
import { state } from "./windowState";

export type DictationLanguage = { code: string; label: string };

export const DEFAULT_DICTATION_LANGUAGE = "en";

const AUTO: DictationLanguage = { code: "auto", label: "Detect Automatically" };
const ENGLISH: DictationLanguage = { code: "en", label: "English" };

// The 14 languages Cohere Transcribe supports. Whisper and Nemotron cover all
// of them too, so one list works across the multilingual models.
const MULTILINGUAL: readonly DictationLanguage[] = [
  ENGLISH,
  { code: "ar", label: "Arabic" },
  { code: "zh", label: "Chinese" },
  { code: "nl", label: "Dutch" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "el", label: "Greek" },
  { code: "it", label: "Italian" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "pl", label: "Polish" },
  { code: "pt", label: "Portuguese" },
  { code: "es", label: "Spanish" },
  { code: "vi", label: "Vietnamese" },
];

const LANGUAGES_BY_FAMILY: Record<
  LocalModelFamily,
  readonly DictationLanguage[]
> = {
  parakeet: [ENGLISH],
  // Cohere 03-2026 cannot detect the language by itself.
  cohere: MULTILINGUAL,
  "cohere-nano": [AUTO, ...MULTILINGUAL],
  nemotron: [AUTO, ...MULTILINGUAL],
  whisper: [AUTO, ...MULTILINGUAL],
};

export function getDictationLanguages(
  modelId: string = getActiveModelId(),
): readonly DictationLanguage[] {
  const family = getModelFamily(modelId);
  return family ? LANGUAGES_BY_FAMILY[family] : [ENGLISH];
}

/** The saved language if this model supports it, otherwise English. */
export function getDictationLanguage(
  modelId: string = getActiveModelId(),
): string {
  const saved = state.appPreferences.dictationLanguage;
  return getDictationLanguages(modelId).some(({ code }) => code === saved)
    ? (saved as string)
    : DEFAULT_DICTATION_LANGUAGE;
}

export function setDictationLanguage(code: string): void {
  if (!getDictationLanguages().some((language) => language.code === code)) {
    return;
  }
  state.appPreferences.dictationLanguage = code;
  saveAppPreferences(state.appPreferences);
}
