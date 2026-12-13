// A reference note's frontmatter as the library works with it. `pdf` and `attachmentFiles` are
// resolved later by ReferenceLibrary, which has access to the vault.
export function readLiteratureEntry(file, frontmatter) {
  if (!frontmatter || !frontmatter.citekey) return null;
  const list = (value) => (Array.isArray(value) ? value : value ? [value] : []).map(String);
  const text = (value) => (value === undefined || value === null ? "" : String(value));
  return {
    file,
    citekey: String(frontmatter.citekey),
    title: text(frontmatter.title) || file.basename,
    type: text(frontmatter.type),
    authors: list(frontmatter.authors),
    editors: list(frontmatter.editors),
    year: Number(frontmatter.year) || null,
    container: text(frontmatter["container-title"]),
    volume: text(frontmatter.volume),
    issue: text(frontmatter.issue),
    pages: text(frontmatter.pages),
    publisher: text(frontmatter.publisher),
    doi: text(frontmatter.doi),
    isbn: text(frontmatter.isbn),
    url: text(frontmatter.url),
    collections: list(frontmatter.collections),
    keywords: list(frontmatter.keywords),
    storedEvidence: text(frontmatter.evidence),
    evidence: text(frontmatter.evidence) || "metadata",
    annotationCount: 0,
    pdfLink: text(frontmatter.pdf),
    attachmentLinks: list(frontmatter.attachments),
    pdf: null,
    attachmentFiles: [],
    dateAdded: text(frontmatter["date-added"])
  };
}

// A search box's terms: words, or "quoted phrases" kept together, in lower case.
export function queryTerms(query) {
  return Array.from(String(query || "").toLowerCase().matchAll(/"([^"]+)"|(\S+)/g)).map((match) => (match[1] || match[2]).trim()).filter(Boolean);
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Where a term may match: at the start of a word ("schw" finds Schwartz, "ccr" doesn't find
// "accrual"), digits at the start of a number ("2022" finds sagiv2022). Chinese anywhere.
export function termMatcher(term) {
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(term)) return (haystack) => haystack.includes(term);
  const before = /^\p{N}/u.test(term) ? "(?<!\\p{N})" : /^\p{L}/u.test(term) ? "(?<!\\p{L})" : "";
  const regex = new RegExp(`${before}${escapeRegex(term)}`, "u");
  return (haystack) => regex.test(haystack);
}

// The fields searched in a reference's metadata, in lower case.
export function metadataText(entry) {
  return [entry.citekey, entry.title, entry.authors.join(" "), entry.editors.join(" "), entry.year, entry.container, entry.doi, entry.keywords.join(" ")]
    .join(" ").toLowerCase();
}

// Every term must appear somewhere in the entry's metadata.
export function filterLiteratureEntries(entries, query) {
  const matchers = queryTerms(query).map(termMatcher);
  if (matchers.length === 0) return entries;
  return entries.filter((entry) => {
    const haystack = metadataText(entry);
    return matchers.every((matches) => matches(haystack));
  });
}

export function splitAuthorName(name) {
  const [family, given = ""] = String(name).split(/,\s*/);
  return { family, given };
}

// "Schwartz, Shalom H." → "Schwartz"; Chinese names keep their full form ("林, 晓雨" → "林晓雨").
export function authorDisplayName(name, full = false) {
  const { family, given } = splitAuthorName(name);
  if (/[㐀-鿿]/.test(family)) return `${family}${given}`;
  return full && given ? `${given} ${family}` : family;
}

export function formatAuthorsShort(authors) {
  if (authors.length === 0) return "";
  const names = authors.map((name) => authorDisplayName(name));
  const chinese = /[㐀-鿿]/.test(names[0]);
  if (names.length === 1) return names[0];
  if (names.length === 2) return names.join(chinese ? "、" : " & ");
  return chinese ? `${names[0]} 等` : `${names[0]} et al.`;
}

// Who a reference is by, for display: its authors or, when it has none (an edited book, a dataset
// cited by its editors), its editors, as citation styles do. Works on entries and on flat data.
export function creatorsOf(data) {
  const list = (value) => (Array.isArray(value) ? value : value ? [value] : []).map(String);
  const authors = list(data?.authors);
  return authors.length > 0 ? { names: authors, editors: false } : { names: list(data?.editors), editors: true };
}

// "Sagiv & Schwartz", or "Inglehart et al. (Eds.)" when only editors are known.
export function formatCreatorsShort(data) {
  const { names, editors } = creatorsOf(data);
  const short = formatAuthorsShort(names);
  if (!short || !editors) return short;
  return /[㐀-鿿]/.test(short) ? `${short}（编）` : `${short} (${names.length === 1 ? "Ed." : "Eds."})`;
}

export function formatAuthorsFull(authors) {
  const names = authors.map((name) => authorDisplayName(name, true));
  return names.length > 6 ? `${names.slice(0, 6).join(", ")} … +${names.length - 6}` : names.join(", ");
}

export function findNotesLinkingTo(app, target) {
  const sources = [];
  for (const [sourcePath, links] of Object.entries(app.metadataCache.resolvedLinks)) {
    if (sourcePath === target.path || !links[target.path]) continue;
    const file = app.vault.getAbstractFileByPath(sourcePath);
    if (file) sources.push(file);
  }
  return sources.sort((a, b) => a.basename.localeCompare(b.basename));
}


// Paths of items that share a DOI, or a normalized title and year, with another item.
export function findDuplicatePaths(entries) {
  const groups = new Map();
  const add = (key, entry) => {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry.file.path);
  };
  for (const entry of entries) {
    const doi = entry.doi.trim().toLowerCase();
    if (doi) add(`doi:${doi}`, entry);
    const title = normalizeTitle(entry.title);
    if (title.length >= 8) add(`title:${title}:${entry.year || ""}`, entry);
  }
  const duplicates = new Set();
  for (const paths of groups.values()) {
    if (new Set(paths).size > 1) paths.forEach((entryPath) => duplicates.add(entryPath));
  }
  return duplicates;
}

export function normalizeTitle(title) {
  return String(title || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9㐀-鿿]+/g, "");
}

// When the reference was added, in milliseconds (0 when unknown). Newer notes store the time to the
// second; older ones only the day, which then takes the note file's creation time when that falls
// on the same day, so references added on one day still sort in the order they came in.
export function addedTime(entry) {
  const value = String(entry?.dateAdded || "").trim();
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (day) {
    const start = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime();
    const end = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]) + 1).getTime();
    const created = entry.file?.stat?.ctime;
    return created >= start && created < end ? created : start;
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

export function isRecentlyAdded(dateAdded, days = 30, now = Date.now()) {
  const time = Date.parse(dateAdded);
  return Number.isFinite(time) && now - time <= days * 24 * 60 * 60 * 1000;
}
