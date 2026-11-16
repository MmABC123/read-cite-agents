// Keyword search over documents' text, paragraph by paragraph (the Agent's search tool and Claude
// Desktop's search_fulltext). Two ways to ask:
//
//   query  words that must all be in the paragraph ("quoted phrases" stay together), or /regex/
//   terms  alternatives, any of which may be in it: other names for the same thing, searched at once
//
// Words match loosely: case, hyphens and spaces don't count ("self-enhancement" finds "self
// enhancement"), and a word finds its other forms ("enhancement" finds "enhancing", "enhanced").
// Hits are ranked like BM25: rarer words weigh more, several of them more, long paragraphs less.

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const LETTER = String.raw`[\p{L}\p{N}]`;
// Longest first; a suffix is cut only when at least MIN_STEM letters remain.
const SUFFIXES = ["ational", "ations", "ation", "nesses", "ments", "ities", "ment", "ness", "ings", "ions", "ives", "ity", "ing", "ion", "ive", "ers", "ies", "ied", "er", "es", "ed", "ly", "al", "s"];
const MIN_STEM = 4;
const SNIPPET = 400;

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "enhancement" → "enhanc", "values" → "valu", "cultural" → "cultur".
export function stem(word) {
  let value = word.toLowerCase();
  const suffix = SUFFIXES.find((ending) => value.endsWith(ending) && value.length - ending.length >= MIN_STEM);
  if (suffix) value = value.slice(0, -suffix.length);
  if (value.endsWith("e") && value.length > MIN_STEM) value = value.slice(0, -1);
  return value;
}

// One word or phrase → a regular expression source that finds it loosely.
export function termPattern(term) {
  const value = String(term || "").normalize("NFKC").toLowerCase().trim();
  if (!value) return null;
  if (CJK.test(value)) return value.replace(/\s+/g, "").split("").map(escape).join(String.raw`\s*`);
  const words = value.split(/[\s\-–—_/]+/).map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);
  if (words.length === 0) return null;
  const parts = words.map((word, index) => {
    const last = index === words.length - 1;
    if (word.length < MIN_STEM) return `${escape(word)}${last ? `(?:s|es)?(?!${LETTER})` : ""}`;
    return `${escape(stem(word))}${LETTER}*`;
  });
  return `(?<!${LETTER})${parts.join(String.raw`[\s\-–—_]*`)}`;
}

// The search's clauses: [{ label, regex }] and whether a paragraph needs all of them or any.
export function searchClauses(query, terms) {
  const alternatives = (Array.isArray(terms) ? terms : terms ? [terms] : []).map((term) => String(term).trim()).filter(Boolean);
  const value = String(query || "").trim();
  if (alternatives.length) {
    const clauses = alternatives.map((term) => ({ label: term, source: termPattern(term) })).filter((clause) => clause.source);
    if (clauses.length === 0) throw new Error("The search terms are empty.");
    return { mode: "any", clauses: clauses.map(({ label, source }) => ({ label, regex: new RegExp(source, "giu") })) };
  }
  const regex = value.match(/^\/(.+)\/([a-z]*)$/s);
  if (regex) {
    const flags = new Set([...regex[2], "g", "i"]);
    return { mode: "all", clauses: [{ label: value, regex: new RegExp(regex[1], [...flags].join("")) }] };
  }
  const words = Array.from(value.matchAll(/"([^"]+)"|(\S+)/g)).map((match) => match[1] || match[2]);
  const clauses = words.map((word) => ({ label: word, source: termPattern(word) })).filter((clause) => clause.source);
  if (clauses.length === 0) throw new Error("The search query is empty.");
  return { mode: "all", clauses: clauses.map(({ label, source }) => ({ label, regex: new RegExp(source, "giu") })) };
}

const PAGE_MARKER = /<!-- page (\d+) -->/g;

function countMatches(regex, text) {
  regex.lastIndex = 0;
  let count = 0;
  let first = -1;
  for (let match = regex.exec(text); match; match = regex.exec(text)) {
    if (first < 0) first = match.index;
    count += 1;
    if (match[0].length === 0) regex.lastIndex += 1;
  }
  return { count, first };
}

// A paragraph cut to about SNIPPET characters around its first match.
function snippetAround(text, at) {
  if (text.length <= SNIPPET) return text;
  const start = Math.max(0, Math.min(at - Math.floor(SNIPPET / 3), text.length - SNIPPET));
  const cutStart = start > 0 ? text.indexOf(" ", start) + 1 || start : 0;
  const end = Math.min(text.length, cutStart + SNIPPET);
  return `${cutStart > 0 ? "…" : ""}${text.slice(cutStart, end).trim()}${end < text.length ? "…" : ""}`;
}

// A sentence the converter cut at a page break: the paragraph before the page marker stops
// mid-sentence (a word split by a hyphen, or text going on in lower case after it; for Chinese, a
// long paragraph ending without punctuation followed by more Chinese).
function continuesAcrossPage(before, after) {
  if (/\p{L}-$/u.test(before) && /^\p{Ll}/u.test(after)) return true;
  if (/[^.!?:;"”)\]|>]$/u.test(before) && /^\p{Ll}/u.test(after)) return true;
  return before.length > 60 && /\p{Script=Han}$/u.test(before) && /^\p{Script=Han}/u.test(after);
}

// A text's paragraphs, without page markers: [{ at, clean }], at = where the paragraph starts. A
// paragraph cut by a page break is joined back, so its words can be found together; it then says
// where in clean the next page starts (continuedAt) and that page's number (continuedPage).
export function textParagraphs(text) {
  const paragraphs = [];
  let offset = 0;
  let pageBreak = null;
  for (const paragraph of text.split(/\n\s*\n/)) {
    const at = text.indexOf(paragraph, offset);
    offset = at + paragraph.length;
    const clean = paragraph.replace(PAGE_MARKER, "").trim();
    if (!clean) {
      const marker = paragraph.match(/<!-- page (\d+) -->/);
      if (marker) pageBreak = Number(marker[1]);
      continue;
    }
    const leading = paragraph.match(/^\s*<!-- page (\d+) -->/);
    if (leading) pageBreak = Number(leading[1]);
    const last = paragraphs[paragraphs.length - 1];
    if (pageBreak !== null && last && last.continuedAt === undefined && continuesAcrossPage(last.clean, clean)) {
      const joined = /\p{L}-$/u.test(last.clean) ? last.clean.slice(0, -1) : `${last.clean}${/\p{Script=Han}$/u.test(last.clean) ? "" : " "}`;
      last.continuedAt = joined.length;
      last.continuedPage = pageBreak;
      last.clean = `${joined}${clean}`;
    } else {
      paragraphs.push({ at, clean });
    }
    pageBreak = null;
  }
  return paragraphs;
}

// documents: [{ id, body }] → { hits: [{ id, page, line, snippet, matched }], total, perDocument:
// { id: paragraphs } (best documents first), documents: [{ id, paragraphs, pages }], perTerm:
// { term: paragraphs } }. Hits are the best `limit` paragraphs; with terms, each says which matched.
export function searchDocuments(documents, query, { limit = 20, terms = null } = {}) {
  const { mode, clauses } = searchClauses(query, terms);
  const paragraphs = [];
  let scanned = 0;
  let totalLength = 0;
  for (const { id, body } of documents) {
    const text = String(body || "");
    const starts = [];
    for (const match of text.matchAll(PAGE_MARKER)) starts.push({ page: Number(match[1]), start: match.index });
    let line = 1;
    let lineOffset = 0;
    for (const { at, clean, continuedAt, continuedPage } of textParagraphs(text)) {
      scanned += 1;
      totalLength += clean.length;
      const normalized = clean.normalize("NFKC");
      const counts = clauses.map((clause) => countMatches(clause.regex, normalized));
      const hit = mode === "all" ? counts.every((count) => count.count > 0) : counts.some((count) => count.count > 0);
      if (!hit) continue;
      for (; lineOffset < at; lineOffset += 1) if (text[lineOffset] === "\n") line += 1;
      let page = null;
      for (const start of starts) {
        if (start.start > at) break;
        page = start.page;
      }
      const first = Math.min(...counts.filter((count) => count.count > 0).map((count) => count.first));
      // A joined paragraph's hit after the page break is on the next page.
      if (continuedAt !== undefined && first >= continuedAt) page = continuedPage;
      paragraphs.push({ id, page, line, clean, normalized, counts, first });
    }
  }
  // BM25 over the paragraphs searched.
  const average = scanned ? totalLength / scanned : 1;
  const frequency = clauses.map((clause, index) => paragraphs.filter((paragraph) => paragraph.counts[index].count > 0).length);
  const idf = frequency.map((df) => Math.log(1 + (scanned - df + 0.5) / (df + 0.5)));
  const k1 = 1.2;
  const b = 0.75;
  for (const paragraph of paragraphs) {
    const norm = k1 * (1 - b + (b * paragraph.clean.length) / average);
    paragraph.score = paragraph.counts.reduce((sum, { count }, index) => sum + (count ? (idf[index] * count * (k1 + 1)) / (count + norm) : 0), 0);
  }
  const ranked = [...paragraphs].sort((x, y) => y.score - x.score);
  const byDocument = new Map();
  for (const paragraph of ranked) {
    const entry = byDocument.get(paragraph.id) || { id: paragraph.id, paragraphs: 0, score: 0, pages: [], terms: new Set() };
    entry.paragraphs += 1;
    entry.score += paragraph.score;
    paragraph.counts.forEach(({ count }, index) => count && entry.terms.add(index));
    if (paragraph.page && !entry.pages.includes(paragraph.page) && entry.pages.length < 3) entry.pages.push(paragraph.page);
    byDocument.set(paragraph.id, entry);
  }
  // Documents that match more of the terms first (a term common in the field in another sense
  // can't carry a document alone), then by score.
  const documentsFound = [...byDocument.values()].sort((x, y) => y.terms.size - x.terms.size || y.score - x.score).map(({ id, paragraphs: count, pages }) => ({ id, paragraphs: count, pages }));
  return {
    hits: ranked.slice(0, limit).map((paragraph) => ({
      id: paragraph.id,
      page: paragraph.page,
      line: paragraph.line,
      snippet: snippetAround(paragraph.clean, paragraph.first),
      ...(mode === "any" && clauses.length > 1 ? { matched: clauses.filter((clause, index) => paragraph.counts[index].count > 0).map((clause) => clause.label) } : {})
    })),
    total: paragraphs.length,
    perDocument: Object.fromEntries(documentsFound.map((entry) => [entry.id, entry.paragraphs])),
    documents: documentsFound,
    perTerm: Object.fromEntries(clauses.map((clause, index) => [clause.label, frequency[index]]))
  };
}

// Other names for what was searched, from the AI search profiles: each profile's concepts and "also called"
// names form a group; a group with a name that matches a searched term suggests its other names
// (those not matching any term), most often suggested first. groups: [[name]] → [name].
export function synonymHints(groups, searched, max = 12) {
  const patterns = searched.map((term) => termPattern(term)).filter(Boolean).map((source) => new RegExp(source, "iu"));
  const matches = (name) => patterns.some((pattern) => pattern.test(name.normalize("NFKC").toLowerCase()));
  const counts = new Map();
  for (const group of groups) {
    if (!group.some(matches)) continue;
    for (const name of group) {
      if (matches(name)) continue;
      const key = name.toLowerCase();
      const entry = counts.get(key) || { name, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    }
  }
  return [...counts.values()].sort((x, y) => y.count - x.count).slice(0, max).map((entry) => entry.name);
}
