import { requestUrl } from "obsidian";
import { fieldsForType, withDateYear } from "./itemTypes.js";
import { DOI_PATTERN, cleanDoi } from "./doi.js";
import { decodeEntities } from "../format.js";

// Metadata lookup by DOI or ISBN.
//
//   DOI  → doi.org content negotiation (CSL-JSON from Crossref, DataCite, …); abstracts missing
//          there come from OpenAlex. Chinese DOIs registered through CNKI answer with an HTML
//          resolver page instead; its title and authors are parsed, the rest is left to the user.
//   ISBN → Open Library (edition + author records), then Google Books as a fallback.
//
// Every lookup resolves to { ok: true, data, abstract, source, note? } or { ok: false, error },
// where `data` holds flat reference fields ready for ReferenceLibrary.createItem.

const CJK = /[㐀-鿿]/;

// DOIs and ISBNs found anywhere in pasted text (bare, as doi.org links, hyphenated ISBNs…).
export function parseIdentifiers(text) {
  const found = [];
  const seen = new Set();
  const add = (kind, value) => {
    const key = `${kind}:${value.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ kind, value });
  };
  let rest = String(text || "");
  for (const match of rest.matchAll(DOI_PATTERN)) add("doi", cleanDoi(match[0]));
  rest = rest.replace(DOI_PATTERN, " ");
  for (const match of rest.matchAll(/(?:ISBN(?:-1[03])?:?\s*)?((?:97[89][-\s]?)?(?:\d[-\s]?){9}[\dXx])/g)) {
    const digits = match[1].replace(/[-\s]/g, "").toUpperCase();
    if (isValidIsbn(digits)) add("isbn", toIsbn13(digits));
  }
  return found;
}

// The one DOI or ISBN that is all the text says (a bare DOI, a doi.org or publisher link with one, an
// ISBN with or without "ISBN"), or null when the text says more, or names more than one work. Such
// text needs no AI: the registry has the reference.
export function soleIdentifier(text) {
  const found = parseIdentifiers(text);
  if (found.length !== 1) return null;
  const rest = String(text || "")
    .replace(DOI_PATTERN, " ")
    .replace(/https?:\/\/\S*/gi, " ")
    .replace(/\b(?:doi|isbn(?:-1[03])?)\b:?/gi, " ")
    .replace(/[\d\-Xx\s.,;:()[\]]/g, "");
  return rest.length <= 2 ? found[0] : null;
}

export function isValidIsbn(digits) {
  if (/^\d{9}[\dX]$/.test(digits)) {
    const sum = [...digits].reduce((total, char, index) => total + (char === "X" ? 10 : Number(char)) * (10 - index), 0);
    return sum % 11 === 0;
  }
  if (/^97[89]\d{10}$/.test(digits)) {
    const sum = [...digits].reduce((total, char, index) => total + Number(char) * (index % 2 ? 3 : 1), 0);
    return sum % 10 === 0;
  }
  return false;
}

export function toIsbn13(digits) {
  if (digits.length === 13) return digits;
  const core = `978${digits.slice(0, 9)}`;
  const sum = [...core].reduce((total, char, index) => total + Number(char) * (index % 2 ? 3 : 1), 0);
  return `${core}${(10 - (sum % 10)) % 10}`;
}

export async function lookupIdentifier(identifier, { request = obsidianRequest, email = "" } = {}) {
  try {
    return identifier.kind === "isbn"
      ? await lookupIsbn(identifier.value, request)
      : await lookupDoi(identifier.value, request, email);
  } catch (error) {
    return { ok: false, error: error.message || String(error) };
  }
}

// A DOI's record at doi.org, and nothing else (issueCheck.js): only the DOI is sent.
// → { ok: true, data, firstYear } or { ok: false, retry }, retry when it may answer later.
export async function fetchDoiRecord(doi, { request = obsidianRequest } = {}) {
  const response = await requestDoi(doi, request);
  if (!response.json || typeof response.json !== "object") return { ok: false, retry: response.status === 429 || response.status >= 500 };
  return { ok: true, ...doiRecord(response.json) };
}

function requestDoi(doi, request) {
  return request({ url: `https://doi.org/${doiPath(doi)}`, headers: { Accept: "application/vnd.citationstyles.csl+json" } });
}

// firstYear: the year an article was first online, when that is not its issue's; its PDF may show
// that one.
function doiRecord(csl) {
  const data = cslToItemData(csl);
  const firstYear = yearOf(csl.issued);
  return { data, ...(firstYear && firstYear !== data.year ? { firstYear } : {}) };
}

async function lookupDoi(doi, request, email) {
  const response = await requestDoi(doi, request);
  if (response.status === 404) return { ok: false, error: "doi.org does not know this DOI." };
  if (response.status === 429) return { ok: false, error: "The DOI service is getting too many requests. Try again in a minute." };
  if (response.json && typeof response.json === "object") {
    const record = doiRecord(response.json);
    let abstract = cleanMarkup(response.json.abstract || "").replace(/^abstract\s*/i, "");
    let abstractSource = abstract ? "Crossref" : "";
    if (!abstract) {
      abstract = await openAlexAbstract(doi, request, email);
      if (abstract) abstractSource = "OpenAlex";
    }
    return { ok: true, ...record, abstract, source: "doi.org", abstractSource };
  }
  if (/题名|多重解析/.test(response.text || "")) {
    const data = cnkiResolverToItemData(response.text, doi);
    return { ok: true, data, abstract: "", source: "CNKI", note: "Chinese DOI: only title and authors are available. Please add the journal, volume and pages." };
  }
  return { ok: false, error: `No metadata for this DOI (HTTP ${response.status}).` };
}

async function openAlexAbstract(doi, request, email) {
  try {
    const mailto = email ? `&mailto=${encodeURIComponent(email)}` : "";
    const response = await request({ url: `https://api.openalex.org/works/https://doi.org/${doiPath(doi)}?select=abstract_inverted_index${mailto}` });
    return rebuildInvertedIndex(response.json?.abstract_inverted_index);
  } catch {
    return "";
  }
}

async function lookupIsbn(isbn, request) {
  const edition = await request({ url: `https://openlibrary.org/isbn/${isbn}.json` });
  if (edition.status === 200 && edition.json?.title) {
    const authors = [];
    for (const author of (edition.json.authors || []).slice(0, 10)) {
      const record = await request({ url: `https://openlibrary.org${author.key}.json` });
      if (record.json?.name) authors.push(personName(record.json.name));
    }
    return { ok: true, data: openLibraryToItemData(edition.json, authors, isbn), abstract: descriptionText(edition.json.description), source: "Open Library" };
  }
  const google = await request({ url: `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}` });
  const volume = google.json?.items?.[0]?.volumeInfo;
  if (volume?.title) {
    return { ok: true, data: googleBooksToItemData(volume, isbn), abstract: cleanMarkup(volume.description || ""), source: "Google Books" };
  }
  if (google.status === 429) return { ok: false, error: "Not in Open Library, and Google Books is over its daily quota. Try again later or enter it by hand." };
  return { ok: false, error: "No book with this ISBN in Open Library or Google Books." };
}

// --- search by citation -------------------------------------------------------------------------

const SEARCH_LIMIT = 8;
const SKIPPED_TYPES = /^(peer-review|component|grant|erratum|retraction|paratext)$/;

// Works matching a loose citation ("Todd & Tamir, 2024", a few title words), for a reference
// without a DOI. A year in the query limits the search to that year ±1 (online-first and issue
// years often differ). Crossref (by citation and by author) and OpenAlex are asked together and
// their results merged by DOI; results are kept only when they contain most of the query's words
// (family names, title words), best first (see rankSearchResults). → { ok: true, results: [{ doi, type, title, authors, year,
// container, sources }] } or { ok: false, error }.
export async function searchWorks(query, { request = obsidianRequest, email = "" } = {}) {
  const text = String(query || "").replace(/\s+/g, " ").trim();
  const year = Number(text.match(/\b(1[89]\d{2}|20\d{2})\b/)?.[1]) || null;
  const words = text.replace(/\b(1[89]\d{2}|20\d{2})\b/g, " ").replace(/\bet\.? al\.?/gi, " ").replace(/[&,;:()"“”]/g, " ").replace(/\s+/g, " ").trim();
  if (!words) return { ok: false, error: "Give at least an author's name or a title word." };
  const mailto = email ? `&mailto=${encodeURIComponent(email)}` : "";
  const crossrefYear = year ? `&filter=from-pub-date:${year - 1},until-pub-date:${year + 1}` : "";
  const openAlexYear = year ? `&filter=publication_year:${year - 1}-${year + 1}` : "";
  const crossrefSelect = "&select=DOI,type,title,subtitle,author,editor,issued,published-print,container-title";
  const [crossref, crossrefAuthors, openAlex] = await Promise.all([
    request({ url: `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(words)}${crossrefYear}&rows=20${crossrefSelect}${mailto}` }).catch(() => null),
    // Names alone also match title words ("Tamir" is Turkish for repair).
    request({ url: `https://api.crossref.org/works?query.author=${encodeURIComponent(words)}${crossrefYear}&rows=20${crossrefSelect}${mailto}` }).catch(() => null),
    request({ url: `https://api.openalex.org/works?search=${encodeURIComponent(words)}${openAlexYear}&per-page=20&select=doi,type,title,authorships,publication_year,primary_location${mailto}` }).catch(() => null)
  ]);
  const found = [
    ...[crossref, crossrefAuthors].flatMap((response) => response?.json?.message?.items || []).filter((item) => !SKIPPED_TYPES.test(item.type || "")).map(crossrefResult),
    ...(openAlex?.json?.results || []).filter((work) => !SKIPPED_TYPES.test(work.type || "")).map(openAlexResult)
  ].filter((result) => result.title);
  if (!crossref?.json && !crossrefAuthors?.json && !openAlex?.json) return { ok: false, error: "Crossref and OpenAlex did not answer." };
  return { ok: true, results: rankSearchResults(mergeSearchResults(found), words, year).slice(0, SEARCH_LIMIT) };
}

function crossrefResult(item) {
  const first = (value) => cleanMarkup((Array.isArray(value) ? value[0] : value) || "");
  const title = first(item.title);
  const subtitle = first(item.subtitle);
  return {
    doi: String(item.DOI || "").toLowerCase(),
    type: CSL_TYPE_MAP[item.type] || item.type || "",
    title: subtitle && !title.includes(subtitle) ? `${title}: ${subtitle}` : title,
    authors: cslNames(item.author?.length ? item.author : item.editor),
    // The issue's year, which citations use, rather than the online-first date.
    year: yearOf(item["published-print"]) || yearOf(item.issued) || "",
    container: first(item["container-title"]),
    sources: ["Crossref"]
  };
}

function openAlexResult(work) {
  return {
    doi: cleanDoi(String(work.doi || "")).toLowerCase(),
    type: work.type === "article" ? "article-journal" : work.type === "book-chapter" ? "chapter" : work.type || "",
    title: cleanMarkup(work.title || ""),
    authors: (work.authorships || []).map((authorship) => personName(authorship.author?.display_name)).filter(Boolean),
    year: Number(work.publication_year) || "",
    container: cleanMarkup(work.primary_location?.source?.display_name || ""),
    sources: ["OpenAlex"]
  };
}

// One result per DOI; a result without a DOI joins one with the same title and year. Crossref's
// fields win, OpenAlex fills what Crossref lacks.
export function mergeSearchResults(results) {
  const merged = new Map();
  const byTitle = new Map();
  const ordered = [...results.filter((result) => result.doi), ...results.filter((result) => !result.doi)];
  for (const result of ordered) {
    const titleKey = `${normalizeWords(result.title)}|${result.year}`;
    const seen = merged.get(result.doi) || (!result.doi && byTitle.get(titleKey));
    if (!seen) {
      const entry = { ...result };
      merged.set(result.doi || titleKey, entry);
      if (!byTitle.has(titleKey)) byTitle.set(titleKey, entry);
      continue;
    }
    for (const field of ["type", "title", "year", "container"]) if (!seen[field]) seen[field] = result[field];
    if (seen.authors.length === 0) seen.authors = result.authors;
    seen.sources = Array.from(new Set([...seen.sources, ...result.sources]));
  }
  return [...merged.values()];
}

// Results that contain at least two thirds of the query's words in their authors' names and
// title, by how many they contain, then how many of those are authors' family names, then the
// exact year, then how many sources found them.
export function rankSearchResults(results, words, year = null) {
  const needles = normalizeWords(words).split(" ").filter((word) => word.length >= 2);
  if (needles.length === 0) return [];
  const scored = results.map((result) => {
    // Whole words; Chinese anywhere (it has no spaces between words).
    const contains = (text, needle) => text.includes(` ${needle} `) || (/[㐀-鿿]/.test(needle) && text.includes(needle));
    const families = ` ${normalizeWords(result.authors.map((name) => name.split(",")[0]).join(" "))} `;
    const haystack = ` ${normalizeWords(`${result.title} ${result.authors.join(" ")}`)} `;
    const hits = needles.filter((needle) => contains(haystack, needle)).length;
    const names = needles.filter((needle) => contains(families, needle)).length;
    return { result, hits, names, exactYear: year && result.year === year ? 1 : 0 };
  });
  return scored
    .filter(({ hits }) => hits / needles.length >= 2 / 3)
    .sort((a, b) => b.hits - a.hits || b.names - a.names || b.exactYear - a.exactYear || b.result.sources.length - a.result.sources.length)
    .map(({ result }) => result);
}

function normalizeWords(text) {
  return String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// --- converters (pure) --------------------------------------------------------------------------

const CSL_TYPE_MAP = {
  "article-journal": "article-journal",
  "journal-article": "article-journal",
  book: "book",
  monograph: "book",
  "edited-book": "book",
  chapter: "chapter",
  "book-chapter": "chapter",
  "reference-entry": "entry-encyclopedia",
  "entry-encyclopedia": "entry-encyclopedia",
  "entry-dictionary": "entry-encyclopedia",
  entry: "entry-encyclopedia",
  "book-section": "chapter",
  "book-part": "chapter",
  "paper-conference": "paper-conference",
  "proceedings-article": "paper-conference",
  thesis: "thesis",
  dissertation: "thesis",
  report: "report",
  webpage: "webpage",
  "post-weblog": "webpage",
  dataset: "dataset",
  "posted-content": "preprint",
  preprint: "preprint",
  software: "software",
  "computer-program": "software",
  "article-newspaper": "article-newspaper",
  "newspaper-article": "article-newspaper",
  "article-magazine": "article-magazine",
  "magazine-article": "article-magazine",
  speech: "speech",
  presentation: "speech",
  manuscript: "manuscript",
  standard: "standard",
  legislation: "legislation",
  regulation: "legislation",
  bill: "legislation",
  motion_picture: "motion_picture",
  broadcast: "broadcast",
  interview: "interview"
};

// CSL-JSON (doi.org, or the data a Word citation carries) → flat fields, kept to the fields the
// reference type has (see fieldsForType).
export function cslToItemData(csl) {
  return fieldsForType(cslToFlat(csl));
}

// The CSL-JSON variables cslToFlat reads (the import preview lists the others as not imported).
export const CSL_VARIABLES = ["type", "genre", "subtype", "title", "subtitle", "author", "editor", "translator", "issued", "published-print", "published-online", "journal-issue",
  "container-title", "volume", "volume-title", "number-of-volumes", "edition", "collection-title", "collection-number", "original-date", "version",
  "event-title", "event", "event-place", "number", "accessed", "issue", "page", "publisher", "publisher-place", "DOI", "ISBN", "URL",
  "title-short", "shortTitle", "ISSN", "PMID", "PMCID", "medium", "archive", "archive_location", "note", "language"];

// CSL-JSON → every flat field it gives, whatever the type has room for.
export function cslToFlat(csl) {
  const first = (value) => (Array.isArray(value) ? value[0] : value) || "";
  const title = cleanMarkup(first(csl.title));
  const subtitle = cleanMarkup(first(csl.subtitle));
  const url = String(csl.URL || "");
  // Crossref and DataCite call a preprint "posted-content"; CSL (and a Word citation) an "article".
  const preprint = csl.type === "posted-content" || (csl.type === "article" && /preprint/i.test(String(csl.genre || csl.subtype || "")));
  return withDateYear(compact({
    type: preprint ? "preprint" : CSL_TYPE_MAP[csl.type] || "document",
    title: subtitle && !title.includes(subtitle) ? `${title}: ${subtitle}` : title,
    authors: cslNames(csl.author),
    editors: cslNames(csl.editor),
    translators: cslNames(csl.translator),
    year: (CSL_TYPE_MAP[csl.type] === "article-journal" && issueYear(csl)) || yearOf(csl.issued) || yearOf(csl["published-print"]) || yearOf(csl["published-online"]),
    "container-title": cleanMarkup(first(csl["container-title"])),
    volume: String(csl.volume || ""),
    "volume-title": cleanMarkup(first(csl["volume-title"])),
    "number-of-volumes": String(csl["number-of-volumes"] || ""),
    edition: String(csl.edition || ""),
    series: cleanMarkup(first(csl["collection-title"])),
    "series-number": String(csl["collection-number"] || ""),
    "original-year": yearOf(csl["original-date"]),
    date: dateText(csl.issued),
    version: String(csl.version || ""),
    genre: preprint ? "" : cleanMarkup(first(csl.genre)),
    event: cleanMarkup(first(csl["event-title"] || csl.event)),
    "event-place": String(csl["event-place"] || ""),
    number: String(csl.number || "").replace(/\\-/g, "-"),
    accessed: dateText(csl.accessed, { day: true }),
    issue: String(csl.issue || ""),
    pages: String(csl.page || ""),
    publisher: String(csl.publisher || ""),
    place: String(csl["publisher-place"] || ""),
    doi: String(csl.DOI || ""),
    isbn: String(first(csl.ISBN) || ""),
    url: /doi\.org\//i.test(url) ? "" : url,
    "short-title": cleanMarkup(first(csl["title-short"] || csl.shortTitle)),
    issn: String(first(csl.ISSN) || ""),
    pmid: String(csl.PMID || ""),
    pmcid: String(csl.PMCID || ""),
    medium: String(csl.medium || ""),
    archive: String(csl.archive || ""),
    "archive-location": String(csl.archive_location || ""),
    extra: String(csl.note || ""),
    language: String(csl.language || "")
  }));
}

export function cnkiResolverToItemData(html, doi) {
  const field = (label) => {
    const match = String(html).match(new RegExp(`<label>${label}[：:]</label>([^<]*)`));
    return match ? decodeEntities(match[1]).trim() : "";
  };
  const registered = field("注册时间").match(/\d{4}/)?.[0];
  const fromDoi = doi.split(".").pop().match(/^(19|20)\d{2}/)?.[0];
  const year = Number(field("出版年").match(/\d{4}/)?.[0] || fromDoi || registered) || "";
  return compact({
    type: "article-journal",
    title: field("题名"),
    authors: field("作者").split(/[;；]/).map((name) => name.trim()).filter(Boolean),
    year,
    "container-title": field("来源"),
    doi,
    language: "zh"
  });
}

export function openLibraryToItemData(edition, authors, isbn) {
  const languageCodes = { eng: "en", chi: "zh", ger: "de", fre: "fr", spa: "es", jpn: "ja" };
  const languageKey = edition.languages?.[0]?.key?.split("/").pop();
  return compact({
    type: "book",
    title: edition.subtitle ? `${edition.title}: ${edition.subtitle}` : edition.title,
    authors,
    year: Number(String(edition.publish_date || "").match(/\d{4}/)?.[0]) || "",
    publisher: edition.publishers?.[0] || "",
    place: edition.publish_places?.[0] || "",
    edition: edition.edition_name || "",
    isbn,
    language: languageCodes[languageKey] || ""
  });
}

export function googleBooksToItemData(volume, isbn) {
  return compact({
    type: "book",
    title: volume.subtitle ? `${volume.title}: ${volume.subtitle}` : volume.title,
    authors: (volume.authors || []).map(personName),
    year: Number(String(volume.publishedDate || "").match(/\d{4}/)?.[0]) || "",
    publisher: volume.publisher || "",
    isbn,
    language: volume.language || ""
  });
}

// "Richard M. Ryan" → "Ryan, Richard M."; Chinese names and "Family, Given" stay as they are.
export function personName(name) {
  const text = String(name || "").trim();
  if (!text || text.includes(",") || CJK.test(text)) return text;
  const parts = text.split(/\s+/);
  if (parts.length === 1) return text;
  const family = parts.pop();
  return `${family}, ${parts.join(" ")}`;
}

export function rebuildInvertedIndex(index) {
  if (!index || typeof index !== "object") return "";
  const words = [];
  for (const [word, positions] of Object.entries(index)) {
    for (const position of positions) words[position] = word;
  }
  return words.filter(Boolean).join(" ");
}

function cslNames(names) {
  return (Array.isArray(names) ? names : []).map((name) => {
    if (name.literal) return name.literal;
    if (name.family && name.given) return CJK.test(name.family) ? `${name.family}${name.given}` : `${name.family}, ${name.given}`;
    return name.family || name.given || "";
  }).filter(Boolean);
}

// Date parts → "YYYY-MM-DD" / "YYYY-MM" (and "…/…" for a range); "" for a bare year.
function dateText(date, { day = false } = {}) {
  const parts = (date?.["date-parts"] || []).filter((part) => Array.isArray(part) && Number(part[0]));
  if (parts.length === 0 || parts.every((part) => part.length < 2)) return "";
  // "accessed" takes a full day only.
  if (day && parts[0].length < 3) return "";
  return parts.map((part) => part.map((value, index) => (index === 0 ? String(value) : String(value).padStart(2, "0"))).join("-")).join("/");
}

// The year of the issue a journal article is in, which citations use: Crossref's "issued" is the
// earliest date, so for an article online first it is an earlier year than its volume and pages.
// Journals without a print edition date the issue itself.
function issueYear(csl) {
  const issue = csl["journal-issue"];
  return yearOf(csl["published-print"]) || yearOf(issue?.["published-print"]) || yearOf(issue?.["published-online"]);
}

function yearOf(date) {
  const year = Number(date?.["date-parts"]?.[0]?.[0]);
  return year >= 1000 && year <= 2999 ? year : "";
}

function cleanMarkup(value) {
  return decodeEntities(String(value || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function descriptionText(description) {
  return cleanMarkup(typeof description === "object" ? description?.value : description);
}

function doiPath(doi) {
  return doi.replace(/[#?%\s]/g, (char) => encodeURIComponent(char));
}

function compact(data) {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => !(value === "" || value === undefined || value === null || (Array.isArray(value) && value.length === 0))));
}

const RETRY_WAITS = [1500, 4000];

// A request asked again, twice at most, when doi.org or Crossref answers that it gets too many at
// once (several PDFs being identified). Others' limits are daily quotas: waiting doesn't help.
export async function patiently(url, send, wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms))) {
  let response = await send();
  if (!/^https:\/\/(doi\.org|api\.crossref\.org)\//.test(url)) return response;
  for (const ms of RETRY_WAITS) {
    if (response.status !== 429) break;
    await wait(ms);
    response = await send();
  }
  return response;
}

async function obsidianRequest({ url, headers = {} }) {
  const response = await patiently(url, () => requestUrl({ url, headers, throw: false }));
  let json = null;
  try {
    json = response.json;
  } catch {
    json = null;
  }
  return { status: response.status, json, text: response.text };
}
