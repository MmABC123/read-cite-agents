// Find in the PDF reader. A page's text is pdf.js's text items joined into one searchable string,
// with each of its characters mapped back to (item, offset) so a match can be drawn over the text
// layer, whose divs are those same items in the same order.
//
// Matching ignores case, full-width/ligature forms (NFKC: "ﬁ" finds "fi") and runs of whitespace.
// A line break joins words with a space, except in CJK text and after a hyphen that splits a word
// across lines ("exam-" + "ple" finds "example").

const CJK = /[\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/;

export function normalizeQuery(query) {
  return String(query || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

// `items`: pdf.js text content items that have a `str` (the ones the text layer draws), in order.
export function buildPageIndex(items) {
  let text = "";
  const map = [];
  let pendingSpace = false;
  const push = (char, item, offset) => {
    if (/\s/.test(char)) {
      if (text && !text.endsWith(" ")) pendingSpace = { item, offset };
      return;
    }
    if (pendingSpace) {
      const previous = text[text.length - 1];
      if (!pendingSpace.lineBreak || !(CJK.test(previous) || CJK.test(char))) {
        text += " ";
        map.push(pendingSpace);
      }
      pendingSpace = false;
    }
    text += char;
    map.push({ item, offset });
  };
  items.forEach((entry, item) => {
    const str = String(entry.str ?? "");
    const hyphenated = entry.hasEOL && /\w-$/.test(str);
    const end = hyphenated ? str.length - 1 : str.length;
    for (let offset = 0; offset < end; offset += 1) {
      for (const char of str[offset].normalize("NFKC").toLowerCase()) push(char, item, offset);
    }
    if (entry.hasEOL && !hyphenated && text) pendingSpace = { item, offset: str.length, lineBreak: true };
  });
  return { text, map };
}

// Matches of an already normalized query, as text-layer positions: from item/offset to
// item/offset, the end exclusive.
export function findInPage(index, query) {
  const matches = [];
  if (!query) return matches;
  for (let at = index.text.indexOf(query); at !== -1; at = index.text.indexOf(query, at + query.length)) {
    const first = index.map[at];
    const last = index.map[at + query.length - 1];
    matches.push({ start: { item: first.item, offset: first.offset }, end: { item: last.item, offset: last.offset + 1 } });
  }
  return matches;
}

// A quote the research agent copied from a paper's converted text, which can differ from the PDF's
// own text in punctuation, Markdown marks, spacing or a word, → the match on this page, or null.
// Compares letters and digits only. When the whole quote isn't on the page, its longest run of
// words that is (at least MIN_QUOTE_CHARS letters) is matched instead.
export const MIN_QUOTE_CHARS = 12;
const NOT_LETTER = /[^\p{L}\p{N}]/gu;

// A quote's words, letters and digits only, with each CJK character a word of its own.
export function quoteWords(quote) {
  return normalizeQuery(quote).split(/(\p{Script=Han}|\s+)/u).map((word) => (word || "").replace(NOT_LETTER, "")).filter(Boolean);
}

export function findQuote(index, quote) {
  const letters = [];
  const at = [];
  for (let i = 0; i < index.text.length; i += 1) {
    if (index.text[i].replace(NOT_LETTER, "")) {
      letters.push(index.text[i]);
      at.push(i);
    }
  }
  const page = letters.join("");
  const words = quoteWords(quote);
  const whole = words.join("").length;
  for (let size = words.length; size > 0; size -= 1) {
    for (let start = 0; start + size <= words.length; start += 1) {
      const needle = words.slice(start, start + size).join("");
      if (needle.length < Math.min(MIN_QUOTE_CHARS, whole)) continue;
      const found = page.indexOf(needle);
      if (found === -1) continue;
      const first = index.map[at[found]];
      const last = index.map[at[found + needle.length - 1]];
      return { start: { item: first.item, offset: first.offset }, end: { item: last.item, offset: last.offset + 1 } };
    }
  }
  return null;
}
