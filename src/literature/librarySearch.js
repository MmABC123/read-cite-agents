// The library's search box: a reference matches by its metadata (title, authors, year, journal,
// DOI, keywords, citekey), else by its abstract, else by its full text (the Markdown converted
// from its PDF or Word file). Metadata matches as you type, at the start of words; the abstract
// and full text are searched paragraph by paragraph with the Agent's search (textSearch.js), so
// all the words must be in one paragraph, and a word finds its other forms. The "citation" scope
// searches the metadata only, for an author, a journal or a year without the papers that cite them.

import { searchClauses, searchDocuments } from "../agent/textSearch.js";
import { metadataText, queryTerms, termMatcher } from "./entries.js";

export const MATCH_ORDER = { metadata: 0, abstract: 1, fulltext: 2 };

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

// Whether a query is long enough to look through the texts: a single "a" would find every paper.
export function searchesText(query) {
  const value = String(query || "").replace(/\s+/g, "");
  return value.length >= 3 || (CJK.test(value) && value.length >= 2);
}

export const SEARCH_SCOPES = ["all", "citation"];

// Whether the abstracts and full texts are read for this query.
export const searchesTextIn = (scope, query) => scope !== "citation" && searchesText(query);

// entries: the references; texts: citekey → { abstract, body }; scope: "all" or "citation".
// → Map of note path → { where: "metadata" }
//                   | { where: "abstract" | "fulltext", paragraphs, pages, snippet, page }
export function searchLibrary(entries, query, texts = new Map(), scope = "all") {
  const matches = new Map();
  const matchers = queryTerms(query).map(termMatcher);
  if (matchers.length === 0) return matches;
  const rest = [];
  for (const entry of entries) {
    const haystack = metadataText(entry);
    if (matchers.every((matches) => matches(haystack))) matches.set(entry.file.path, { where: "metadata" });
    else rest.push(entry);
  }
  if (!searchesTextIn(scope, query)) return matches;
  try {
    searchClauses(query);
  } catch {
    return matches;
  }
  let left = rest;
  for (const where of ["abstract", "fulltext"]) {
    const field = where === "abstract" ? "abstract" : "body";
    const documents = left
      .map((entry) => ({ id: entry.file.path, body: texts.get(entry.citekey)?.[field] || "" }))
      .filter((document) => document.body);
    if (documents.length === 0) continue;
    const found = searchDocuments(documents, query, { limit: Infinity });
    // The best paragraph of each reference, for its snippet and page.
    const best = new Map();
    for (const hit of found.hits) if (!best.has(hit.id)) best.set(hit.id, hit);
    for (const { id, paragraphs, pages } of found.documents) {
      const hit = best.get(id);
      matches.set(id, { where, paragraphs, pages, snippet: hit?.snippet || "", page: hit?.page || null });
    }
    left = left.filter((entry) => !matches.has(entry.file.path));
  }
  return matches;
}

// A snippet cut into plain and matched parts, to show what was found: [{ text, mark }].
export function markedSnippet(snippet, query) {
  const text = String(snippet || "").normalize("NFKC");
  let clauses;
  try {
    ({ clauses } = searchClauses(query));
  } catch {
    return [{ text, mark: false }];
  }
  const ranges = [];
  for (const { regex } of clauses) {
    regex.lastIndex = 0;
    for (const match of text.matchAll(regex)) {
      if (match[0]) ranges.push([match.index, match.index + match[0].length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const parts = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start < at) continue;
    if (start > at) parts.push({ text: text.slice(at, start), mark: false });
    parts.push({ text: text.slice(start, end), mark: true });
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), mark: false });
  return parts;
}
