/**
 * Conservative, deterministic cleanup for Parakeet transcripts, also used for
 * the word-for-word English transcripts of Cohere Nano.
 *
 * Both can return spoken-form numbers, hesitation fillers,
 * and lowercase sentence starts. Keep this module deliberately narrow: every
 * transformation must have one clear written form. Vocabulary-specific
 * spelling remains the responsibility of dictionaryCorrection.
 */

import { isCommonWord } from "./dictionaryCorrection";
import { normalizeSpokenNumbers, normalizeNumberUnits } from "./spokenNumbers";

const FILLER_PATTERN = /\b(?:um+|uh+|erm+|ah+)\b/giu;
const FILLER_MARKER = "\u0000";
const PROTECTED_FILLER_CONTEXT = new Set([
  "called",
  "literal",
  "means",
  "say",
  "says",
  "said",
  "spell",
  "spelled",
  "term",
  "token",
  "type",
  "use",
  "variable",
  "word",
  "write",
]);

function previousWord(text: string, index: number): string {
  return text.slice(0, index).match(/([\p{L}\p{N}]+)[ \t]*$/u)?.[1] ?? "";
}

function nextWord(text: string, index: number): string {
  return text.slice(index).match(/^[ \t]*([\p{L}\p{N}]+)/u)?.[1] ?? "";
}

function isQuotedOrHyphenated(
  text: string,
  start: number,
  end: number,
): boolean {
  const before = text[start - 1] ?? "";
  const after = text[end] ?? "";
  return (
    before === "-" ||
    after === "-" ||
    /["'“‘]/u.test(before) ||
    /["'”’]/u.test(after)
  );
}

function removeHesitationFillers(text: string): string {
  const withMarkers = text.replace(
    FILLER_PATTERN,
    (token: string, offset: number, source: string) => {
      const end = offset + token.length;
      if (token === token.toUpperCase()) return token;
      if (isQuotedOrHyphenated(source, offset, end)) return token;

      const before = previousWord(source, offset).toLowerCase();
      const after = nextWord(source, end).toLowerCase();
      if (
        PROTECTED_FILLER_CONTEXT.has(before) ||
        PROTECTED_FILLER_CONTEXT.has(after)
      ) {
        return token;
      }
      return FILLER_MARKER;
    },
  );

  return (
    withMarkers
      // A filler can leave its comma beside the sentence-ending punctuation.
      // Remove only punctuation attached to a filler, not valid punctuation such
      // as the comma after an abbreviation.
      .replace(new RegExp(`([.!?])\\s*${FILLER_MARKER}\\s*[,;:]+`, "gu"), "$1")
      .replace(
        new RegExp(`[,;:]\\s*${FILLER_MARKER}\\s*[,;:]?\\s*([.!?])`, "gu"),
        "$1",
      )
      .replace(new RegExp(FILLER_MARKER, "gu"), "")
      .replace(/,(?:\s*,)+/gu, ",")
      .replace(/(^|\n)\s*[,;:]\s*/gu, "$1")
      .replace(/[ \t]+([,.;!?])/gu, "$1")
      .replace(/[ \t]{2,}/gu, " ")
      .trim()
  );
}

// Words that are never said twice in a row on purpose. Words with a real
// doubled use stay out: "that that", "is is", "in in" (log in in the morning),
// "so so", "no no", and every number ("twenty twenty five").
const STUTTER_WORDS = new Set([
  "i", "it", "we", "you", "she", "they", "my", "your", "our", "the", "a", "an",
  "and", "or", "but", "if", "as", "to", "of", "for", "with", "this", "like",
  "when", "because", "i'm", "i've", "it's", "we're", "you're", "they're",
]);
const STUTTER_PRONOUNS = new Set(["i", "it", "we", "you", "she", "they"]);
const CONTRACTION_ENDINGS = ["'m", "'s", "'re", "'ve", "'ll", "'d"];
const ABANDONED_ARTICLE_NEXT = new Set(["it", "I", "we", "they", "it's", "I'm", "we're", "they're"]);

type Word = { text: string; lower: string; start: number; end: number; joined: boolean };

/**
 * Remove what a stutter leaves in the text: a cut-off start of the next word
 * ("cle it clearly"), a small word said twice ("I I", "it it's", "like for
 * like for") and an article dropped for a new start ("a it"). Only words with
 * plain spaces between them count, so "I, I" and quoted text stay as spoken.
 */
function repairStutters(text: string): string {
  for (let pass = 0; pass < 4; pass++) {
    const words: Word[] = [];
    for (const match of text.matchAll(/[\p{L}\p{N}']+/gu)) {
      const start = match.index;
      const previous = words[words.length - 1];
      words.push({
        text: match[0],
        lower: match[0].toLowerCase(),
        start,
        end: start + match[0].length,
        joined: !!previous && /^[ \t]+$/u.test(text.slice(previous.end, start)),
      });
    }
    // joined(i, n): words i..i+n-1 have only spaces between them.
    const joined = (index: number, count: number): boolean => {
      if (index < 0 || index + count > words.length) return false;
      for (let offset = 1; offset < count; offset++) if (!words[index + offset].joined) return false;
      return true;
    };
    const remove = new Set<number>();
    for (let index = 0; index < words.length; index++) {
      if (remove.has(index)) continue;
      const word = words[index];
      const next = words[index + 1];
      if (!next || !next.joined) continue;

      // A cut-off start: not a word, and the word it began follows closely.
      if (/^\p{Ll}{2,4}$/u.test(word.text) && !isCommonWord(word.lower)) {
        for (let ahead = 1; ahead <= 3 && joined(index, ahead + 1); ahead++) {
          const target = words[index + ahead].lower;
          if (target.length >= word.lower.length + 2 && target.startsWith(word.lower)) {
            remove.add(index);
            break;
          }
        }
        if (remove.has(index)) continue;
      }

      if (STUTTER_WORDS.has(word.lower) && word.lower === next.lower) { remove.add(index); continue; }
      if (STUTTER_PRONOUNS.has(word.lower) && CONTRACTION_ENDINGS.some((ending) => next.lower === word.lower + ending)) {
        remove.add(index);
        continue;
      }
      // "like for like for me", but not a chain such as "step by step by step",
      // and not "light and light mode": a word either side of "and" is ordinary.
      if (
        STUTTER_WORDS.has(word.lower) && joined(index, 4) &&
        !((word.lower === "and" || word.lower === "or") && !STUTTER_WORDS.has(next.lower)) &&
        word.lower === words[index + 2].lower && next.lower === words[index + 3].lower &&
        !(joined(index - 1, 2) && words[index - 1].lower === next.lower) &&
        !(joined(index + 3, 2) && words[index + 4].lower === word.lower)
      ) {
        remove.add(index);
        remove.add(index + 1);
        continue;
      }
      if (word.text === "a" && ABANDONED_ARTICLE_NEXT.has(next.text)) remove.add(index);
    }
    if (remove.size === 0) return text;
    let output = "";
    let cursor = 0;
    for (const index of [...remove].sort((a, b) => a - b)) {
      // Drop the word and the spaces after it.
      output += text.slice(cursor, words[index].start);
      cursor = words[index + 1]?.start ?? words[index].end;
    }
    text = output + text.slice(cursor);
  }
  return text;
}

function normalizePunctuationSpacing(text: string): string {
  return text
    .replace(/[ \t]+([,.;!?])/gu, "$1")
    .replace(/([,;!?])(?=[\p{L}\p{N}])/gu, "$1 ")
    .replace(/:(?=\p{L})/gu, ": ")
    .replace(/[ \t]{2,}/gu, " ")
    .trim();
}

function restoreSentenceCasing(text: string): string {
  return text
    .replace(
      /(^|[.!?][ \t]+|\n[ \t]*)(["'“‘([]*)(\p{Ll})/gu,
      (_match, boundary: string, opening: string, letter: string) =>
        boundary + opening + letter.toLocaleUpperCase(),
    )
    .replace(/\bi\b/gu, "I");
}

export function normalizeParakeetTranscript(text: string): string {
  if (!text.trim()) return text;
  return restoreSentenceCasing(
    normalizePunctuationSpacing(
      normalizeNumberUnits(
        normalizeSpokenNumbers(repairStutters(removeHesitationFillers(text))),
      ),
    ),
  );
}
