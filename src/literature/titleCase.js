// Title capitalization. The library stores titles in sentence case ("Value orientations and mental
// health: A theoretical review of PTSD in Europe"): citeproc turns that into title case for the
// styles that want it, but can't go the other way without lowercasing names and acronyms.
//
// Conversions work word by word so a review can show and undo each change. A title is a list of
// tokens, words and the spacing between them:
//
//   { text, original, suggested, changed, sentenceStart }
//                                                 a word: `suggested` is the converted form,
//                                                 `text` what will be saved (a review may set it
//                                                 back to `original`)
//   { text }                                      spacing, kept as it is
//
// Words are never changed when they are acronyms (PTSD), have capitals inside (iPhone, McDonald),
// contain digits (COVID-19) or are in the user's "keep capitalized" list (Europe, Schwartz).

const MINOR_WORDS = new Set([
  "a", "an", "the", "and", "but", "or", "nor", "for", "so", "yet",
  "as", "at", "by", "in", "of", "off", "on", "per", "to", "up", "via", "vs", "vs."
]);

// Words most titles need capitalized, merged with the user's own list.
export const DEFAULT_KEEP_CAPITALIZED = [
  "I", "Africa", "African", "America", "American", "Asia", "Asian", "Australia", "Australian",
  "Britain", "British", "Canada", "Canadian", "China", "Chinese", "English", "Europe", "European",
  "France", "French", "German", "Germany", "India", "Indian", "Japan", "Japanese", "Korea", "Korean",
  "Latin", "Spanish", "Taiwan", "Hong", "Kong",
  "January", "February", "March", "April", "June", "July", "August", "September", "October", "November", "December"
];

const LETTER = /\p{L}/u;
const UPPER = /\p{Lu}/u;
const LOWER = /\p{Ll}/u;

// The key a word is looked up by in the keep list: letters, digits and inner hyphens/apostrophes.
export function wordKey(word) {
  return String(word).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").toLowerCase();
}

export function keepSet(words) {
  return new Set([...DEFAULT_KEEP_CAPITALIZED, ...(words || [])].map(wordKey).filter(Boolean));
}

function tokenize(title) {
  return (String(title || "").match(/\s+|\S+/g) || []).map((text) => (/^\s+$/.test(text) ? { text } : { text, original: text }));
}

function letters(word) {
  return Array.from(word).filter((char) => LETTER.test(char));
}

// Words whose capitalization carries meaning and is never changed.
function isProtected(part, keep) {
  const chars = letters(part);
  if (chars.length === 0) return true;
  if (/\p{N}/u.test(part)) return true;
  if (chars.length >= 2 && chars.every((char) => !LOWER.test(char))) return true;
  if (chars.slice(1).some((char) => UPPER.test(char))) return true;
  return keep.has(wordKey(part));
}

const capitalize = (part) => part.replace(/\p{L}/u, (char) => char.toUpperCase());
const lowerFirst = (part) => part.replace(/\p{L}/u, (char) => char.toLowerCase());

// Marks the words that start a sentence: the first, and the first after ":", "?", "!", "." or a dash.
function markSentenceStarts(tokens) {
  let start = true;
  for (const token of tokens) {
    if (token.original === undefined) continue;
    token.sentenceStart = start && letters(token.original).length > 0;
    if (letters(token.original).length > 0) start = false;
    if (/[:?!.—–]$/.test(token.original) || /^[—–]$/.test(token.original)) start = true;
  }
  return tokens;
}

// Whether a title is written in title case: most of its longer words start with a capital. Titles
// already in sentence case are left alone, since lowercasing them would hit the names they keep.
export function looksLikeTitleCase(title) {
  const words = markSentenceStarts(tokenize(title)).filter((token) => token.original !== undefined && !token.sentenceStart);
  const major = words.filter((token) => letters(token.original).length >= 4 && !/\p{N}/u.test(token.original));
  if (major.length === 0) return false;
  const capitalized = major.filter((token) => UPPER.test(letters(token.original)[0]));
  return capitalized.length / major.length >= 0.6;
}

function isAllCaps(title) {
  const chars = letters(title);
  return chars.length >= 8 && chars.filter((char) => UPPER.test(char)).length / chars.length > 0.9;
}

function hasCjk(title) {
  return /[㐀-鿿豈-﫿]/u.test(title);
}

// → { tokens, converted }. `converted` is false when the title needed nothing (already sentence
// case, Chinese, empty), and then every token is unchanged.
export function toSentenceCase(title, keep = keepSet()) {
  const tokens = markSentenceStarts(tokenize(title));
  const text = String(title || "");
  if (!text.trim() || hasCjk(text) || (!looksLikeTitleCase(text) && !isAllCaps(text))) {
    for (const token of tokens) if (token.original !== undefined) token.changed = false;
    return { tokens, converted: false };
  }
  const shouting = isAllCaps(text);
  for (const token of tokens) {
    if (token.original === undefined) continue;
    // Hyphenated words are handled part by part: "Self-Knowledge" → "self-knowledge".
    token.text = token.original.split("-").map((part, index) => {
      const first = token.sentenceStart && index === 0;
      // An all-caps title says nothing about acronyms: every word is lowercased except kept names.
      if (shouting) return first || keep.has(wordKey(part)) ? capitalize(part.toLowerCase()) : part.toLowerCase();
      if (isProtected(part, keep)) return part;
      return first ? capitalize(part) : lowerFirst(part);
    }).join("-");
    token.suggested = token.text;
    token.changed = token.text !== token.original;
  }
  return { tokens, converted: tokens.some((token) => token.changed) };
}

// APA title case: every word of four letters or more and every major word capitalized; articles,
// short conjunctions and short prepositions lowercase unless they start a sentence.
export function toTitleCase(title, keep = keepSet()) {
  const tokens = markSentenceStarts(tokenize(title));
  if (hasCjk(String(title || ""))) {
    for (const token of tokens) if (token.original !== undefined) token.changed = false;
    return { tokens, converted: false };
  }
  for (const token of tokens) {
    if (token.original === undefined) continue;
    token.text = token.original.split("-").map((part) => {
      if (isProtected(part, keep)) return part;
      const minor = MINOR_WORDS.has(wordKey(part)) && !token.sentenceStart;
      return minor ? lowerFirst(part) : capitalize(part);
    }).join("-");
    token.suggested = token.text;
    token.changed = token.text !== token.original;
  }
  return { tokens, converted: tokens.some((token) => token.changed) };
}

export function joinTokens(tokens) {
  return tokens.map((token) => token.text).join("");
}

// Words the user switched back to their original form after a conversion changed them, as they
// should be added to the keep list ("Europe" from "Europe:").
export function restoredWords(tokens) {
  return tokens
    .filter((token) => token.original !== undefined && token.changed && token.text === token.original)
    .map((token) => token.original.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
}
