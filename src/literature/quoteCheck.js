import { MIN_QUOTE_CHARS, quoteWords } from "./pdfSearch.js";

// Checks the quotes in AI answers against the text they cite (a paper's converted full text, or a
// note), so a citation whose quote isn't there is marked before anyone clicks it. Runs locally, with
// no model call.
//
// Compares letters and digits only, as the reader does when it highlights a quote (pdfSearch.js
// findQuote): punctuation, Markdown marks, spacing, case and full-width forms don't count, and the
// page markers are left out of the text. A quote is found when all of it is there, or a run of its
// words that makes up at least half of it (the model sometimes changes a word). It is "moved" when
// it is found only on a page more than one away from the cited pages; the reader then opens it there.

const NOT_LETTER = /[^\p{L}\p{N}]/u;
const COMMENT = /<!--[\s\S]*?-->/g;
const PAGE_MARKER = /^<!-- page (\d+) -->$/;
const LOOSE_SHARE = 0.5;

// Text → { letters, pages }: its letters and digits as one string, and where each page starts in it
// ([{ page, at }], [] without page markers).
export function quoteIndex(text) {
  const raw = String(text || "");
  const parts = [];
  const pages = [];
  let length = 0;
  const add = (chunk) => {
    const kept = chunk.normalize("NFKC").toLowerCase().split("").filter((char) => !NOT_LETTER.test(char)).join("");
    parts.push(kept);
    length += kept.length;
  };
  let from = 0;
  for (const match of raw.matchAll(COMMENT)) {
    add(raw.slice(from, match.index));
    const page = match[0].match(PAGE_MARKER);
    if (page) pages.push({ page: Number(page[1]), at: length });
    from = match.index + match[0].length;
  }
  add(raw.slice(from));
  return { letters: parts.join(""), pages };
}

function pageAt(pages, at) {
  let page = null;
  for (const start of pages) {
    if (start.at > at) break;
    page = start.page;
  }
  return page;
}

// A quote, cited on pages first–last (null: no page) → { status: "found" } | { status: "moved", page }
// | { status: "missing" }; null when there is nothing to check.
export function checkQuote(index, quote, first = null, last = null) {
  const words = quoteWords(quote);
  const whole = words.join("").length;
  if (!whole) return null;
  const near = (page) => page === null || !first || (page >= first - 1 && page <= (last || first) + 1);
  const minimum = Math.max(Math.min(MIN_QUOTE_CHARS, whole), Math.ceil(whole * LOOSE_SHARE));
  for (let size = words.length; size > 0; size -= 1) {
    let elsewhere = null;
    for (let start = 0; start + size <= words.length; start += 1) {
      const needle = words.slice(start, start + size).join("");
      if (needle.length < minimum) continue;
      for (let at = index.letters.indexOf(needle); at !== -1; at = index.letters.indexOf(needle, at + 1)) {
        const page = pageAt(index.pages, at);
        if (near(page)) return { status: "found" };
        elsewhere ??= page;
      }
    }
    if (elsewhere !== null) return { status: "moved", page: elsewhere };
  }
  return { status: "missing" };
}

// "sagiv2022, p. 12", "pp. 12–13" → [12, 13] (null for no page).
export function citedPages(label) {
  const match = String(label || "").match(/pp?\.\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/);
  return match ? [Number(match[1]), match[2] ? Number(match[2]) : null] : [null, null];
}

// Checks quotes against vault files, keeping each file's index until it changes.
export class QuoteChecker {
  constructor(app, size = 20) {
    this.app = app;
    this.size = size;
    this.cache = new Map(); // path → { mtime, index }
  }

  async index(file) {
    const cached = this.cache.get(file.path);
    if (cached && cached.mtime === file.stat?.mtime) return cached.index;
    const index = quoteIndex(await this.app.vault.cachedRead(file));
    this.cache.delete(file.path);
    this.cache.set(file.path, { mtime: file.stat?.mtime, index });
    if (this.cache.size > this.size) this.cache.delete(this.cache.keys().next().value);
    return index;
  }

  // Marks a citation link by what the check finds: nothing when the quote is there; moved to the
  // page it is on (`params`: the link's search params, which its click handler reads); or marked
  // as not found. `file`: the text it cites (no file: not checked).
  async mark(link, params, file, { what = "the full text" } = {}) {
    const quote = params.get("q");
    if (!file?.stat || !quote) return; // a file, not a folder
    const [first, last] = citedPages(link.textContent);
    let index;
    try {
      index = await this.index(file);
    } catch {
      return; // unreadable: left unmarked
    }
    const result = checkQuote(index, quote, first, last);
    if (!result || result.status === "found") return;
    if (result.status === "moved") {
      params.set("page", String(result.page));
      link.setText(link.textContent.replace(/pp?\.\s*\d+(?:\s*[-–]\s*\d+)?\s*$/, `p. ${result.page}`));
      link.addClass("is-moved");
      link.setAttribute("aria-label", `Cited as ${last ? `pp. ${first}–${last}` : `p. ${first}`}; the quote is on p. ${result.page}:\n“${quote}”`);
      return;
    }
    link.addClass("is-unverified");
    link.setAttribute("aria-label", `Quote not found in ${what}:\n“${quote}”`);
  }
}
