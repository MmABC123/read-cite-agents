import { normalizeTitle } from "./entries.js";
import { ITEM_FIELDS, fieldsForType } from "./itemTypes.js";
import { CSL_VARIABLES, cslToFlat } from "./lookup.js";

// Reading the files reference managers export: RIS (EndNote, Zotero, Mendeley, Web of Science,
// Scopus, PubMed, publishers), BibTeX/BibLaTeX (Zotero, JabRef, Google Scholar, arXiv), CSL-JSON
// (Zotero, Pandoc), EndNote's tagged format (.enw, what CNKI and Google Scholar export) and
// PubMed's MEDLINE format (.nbib).
//
// Every format is first turned into CSL-JSON, then into flat reference fields by cslToItemData, the
// same path DOI lookups take, so types and fields follow one set of rules. Each record →
//
//   { csl, abstract, keywords, key, sourceType, recognized, ignored }
//
// `key` is the record's own citekey (BibTeX key, CSL-JSON id), `sourceType` its type as the file
// writes it, `recognized` whether that type maps to one of the library's types, and `ignored` the
// file's fields that were not read (their names, for the import preview). The record's notes go to
// CSL `note`, which becomes the reference's Extra; so do the fields read whose type has no place
// for them (recordsToReferences), so nothing that was read is lost.

export const IMPORT_FORMATS = {
  ris: "RIS",
  bibtex: "BibTeX",
  csljson: "CSL-JSON",
  enw: "EndNote tagged",
  nbib: "PubMed (MEDLINE)"
};

// By extension, then by content (CNKI's EndNote export is often a .txt).
export function detectFormat(fileName, text) {
  const extension = String(fileName || "").toLowerCase().split(".").pop();
  if (extension === "ris") return "ris";
  if (extension === "bib" || extension === "bibtex") return "bibtex";
  if (extension === "json") return "csljson";
  if (extension === "enw") return "enw";
  if (extension === "nbib" || extension === "medline") return "nbib";
  const start = String(text || "").replace(/^\uFEFF/, "").trimStart();
  if (/^[[{]/.test(start)) return "csljson";
  if (/^TY {2}- /m.test(start)) return "ris";
  if (/^%0 /m.test(start)) return "enw";
  if (/^PMID- /m.test(start)) return "nbib";
  if (/@\w+\s*[{(]/.test(start)) return "bibtex";
  return null;
}

export function parseReferenceFile(format, text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  if (format === "ris") return parseRis(source);
  if (format === "bibtex") return parseBibtex(source);
  if (format === "csljson") return parseCslJson(source);
  if (format === "enw") return parseEnw(source);
  if (format === "nbib") return parseNbib(source);
  throw new Error("Unknown file format.");
}

// Source types that mean "other": imported as Other without a warning.
const GENERIC_TYPES = new Set(["gen", "generic", "document", "@misc", "misc", "article"]);

// Records → { data, abstract, keywords, key, sourceType, recognized, ignored, toExtra } with `data`
// ready for ReferenceLibrary.createItem. Fields read that the reference's type has no place for
// are added to its Extra as "Label: value" lines; `toExtra` names them for the preview.
export function recordsToReferences(records) {
  return records.map((record) => {
    const flat = cslToFlat(record.csl);
    const data = fieldsForType(flat);
    const toExtra = Object.keys(flat).filter((field) => field in ITEM_FIELDS && !(field in data) && !(field === "date" && data.year));
    const lines = toExtra.map((field) => `${ITEM_FIELDS[field].label}: ${Array.isArray(flat[field]) ? flat[field].join("; ") : flat[field]}`);
    if (lines.length > 0) data.extra = [data.extra, ...lines].filter(Boolean).join("\n");
    const sourceType = record.sourceType || "";
    return {
      data,
      abstract: record.abstract || "",
      keywords: record.keywords || [],
      key: record.key || "",
      sourceType,
      recognized: record.recognized !== false && (data.type !== "document" || GENERIC_TYPES.has(sourceType.toLowerCase())),
      ignored: record.ignored || [],
      toExtra: toExtra.map((field) => ITEM_FIELDS[field].label)
    };
  });
}

// For each reference: the library entry it duplicates (same DOI, ISBN, or title and year), or the
// index of an earlier reference in the same file it repeats, or neither.
export function findDuplicates(references, entries) {
  const keyOf = ({ doi, isbn, title, year }) => [
    doi ? `doi:${String(doi).toLowerCase()}` : "",
    isbn ? `isbn:${String(isbn).replace(/[-\s]/g, "").toUpperCase()}` : "",
    title && year ? `title:${normalizeTitle(title)}:${year}` : ""
  ].filter(Boolean);
  const library = new Map();
  for (const entry of entries) for (const key of keyOf(entry)) if (!library.has(key)) library.set(key, entry);
  const seen = new Map();
  return references.map((reference, index) => {
    const keys = keyOf(reference.data);
    const existing = keys.map((key) => library.get(key)).find(Boolean) || null;
    const earlier = keys.map((key) => seen.get(key)).find((value) => value !== undefined);
    for (const key of keys) if (!seen.has(key)) seen.set(key, index);
    return { existing, repeats: existing ? null : earlier ?? null };
  });
}

// --- shared helpers ------------------------------------------------------------------------

const CJK = /[㐀-鿿]/;

// "Family, Given", "Given Family", "{Org}" or "张三" → a CSL name.
function cslName(raw) {
  const name = String(raw || "").replace(/\s+/g, " ").trim().replace(/[.,;]+$/, (end) => (end.includes(".") ? "." : ""));
  if (!name) return null;
  if (CJK.test(name)) return { literal: name.replace(/\s+/g, "") };
  if (name.includes(",")) {
    const [family, ...rest] = name.split(",").map((part) => part.trim());
    const given = rest.filter(Boolean).pop() || "";
    return given ? { family, given } : { literal: family };
  }
  const parts = name.split(" ");
  if (parts.length === 1) return { literal: name };
  // "Ludwig van Beethoven": lowercase particles belong to the family name.
  let index = parts.length - 1;
  while (index > 1 && /^[a-z]/.test(parts[index - 1])) index -= 1;
  return { family: parts.slice(index).join(" "), given: parts.slice(0, index).join(" ") };
}

// Reads a record's tags (RIS, EndNote) or fields (BibTeX), remembering which were read, so the
// rest can be listed as not imported. `noise` are left out of that list: links to the exporting
// program's files, its internal ids and timestamps.
function tracker(record, noise = []) {
  const used = new Set(noise);
  return {
    get: (...keys) => {
      keys.forEach((key) => used.add(key));
      return keys.map((key) => (Array.isArray(record[key]) ? record[key][0] : record[key])).find(Boolean) || "";
    },
    all: (...keys) => {
      keys.forEach((key) => used.add(key));
      return keys.flatMap((key) => record[key] || []);
    },
    ignored: () => Object.keys(record).filter((key) => !used.has(key) && [].concat(record[key]).some((value) => String(value || "").trim()))
  };
}

const ISSN = /^\d{4}-?\d{3}[\dXx]$/;
// The types whose genre ("type of work") field means something.
const GENRE_TYPES = new Set(["thesis", "manuscript", "speech", "motion_picture", "broadcast", "interview", "report"]);

function names(list) {
  return list.map(cslName).filter(Boolean);
}

// "2023", "2023/05/04/", "2023-05", "2023/05//" → CSL date; null when no year.
function cslDate(value) {
  const match = String(value || "").match(/(\d{4})(?:[/-](\d{1,2}))?(?:[/-](\d{1,2}))?/);
  if (!match) return null;
  return { "date-parts": [match.slice(1).filter(Boolean).map(Number)] };
}

function preciser(a, b) {
  if (!a) return b;
  if (!b) return a;
  return b["date-parts"][0].length > a["date-parts"][0].length ? b : a;
}

function pageRange(start, end) {
  const first = String(start || "").trim();
  const last = String(end || "").trim();
  if (!first) return "";
  return last && !first.includes("-") ? `${first}-${last}` : first.replace(/[–—]|--/g, "-");
}

function splitKeywords(values) {
  return values.flatMap((value) => String(value).split(/[;；]/)).map((keyword) => keyword.trim()).filter(Boolean);
}

const ISBN = /^(?:97[89][-\s]?)?(?:\d[-\s]?){9}[\dXx]$/;

function bareDoi(value) {
  return String(value || "").trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
}

function compactCsl(item) {
  for (const [key, value] of Object.entries(item)) {
    if (value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) delete item[key];
  }
  return item;
}

// --- RIS -----------------------------------------------------------------------------------

const RIS_TYPES = {
  JOUR: "article-journal", JFULL: "article-journal", EJOUR: "article-journal", ABST: "article-journal", INPR: "article-journal",
  MGZN: "article-magazine", NEWS: "article-newspaper",
  BOOK: "book", EBOOK: "book", EDBOOK: "book", CHAP: "chapter", ECHAP: "chapter",
  CONF: "paper-conference", CPAPER: "paper-conference", THES: "thesis", RPRT: "report", GOVDOC: "report",
  DATA: "dataset", DBASE: "dataset", AGGR: "dataset", COMP: "software",
  ELEC: "webpage", WEB: "webpage", BLOG: "webpage", ENCYC: "entry-encyclopedia", DICT: "entry-encyclopedia",
  SLIDE: "speech", GEN: "document", UNPB: "manuscript", MANSCPT: "manuscript",
  STAND: "standard", LEGAL: "legislation", STAT: "legislation", BILL: "legislation",
  VIDEO: "motion_picture", MPCT: "motion_picture", ADVS: "motion_picture"
};
const RIS_BOOKS = new Set(["book"]);

export function parseRis(text) {
  const records = [];
  let tags = null;
  let last = null;
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Z][A-Z0-9]) {2}-(?: (.*))?$/);
    if (!match) {
      // A wrapped line continues the previous tag.
      if (tags && last && line.trim()) tags[last][tags[last].length - 1] += ` ${line.trim()}`;
      continue;
    }
    const [, tag, value = ""] = match;
    if (tag === "TY") {
      tags = { TY: [value.trim()] };
      last = "TY";
    } else if (tag === "ER") {
      if (tags) records.push(risRecord(tags));
      tags = null;
    } else if (tags) {
      (tags[tag] ||= []).push(value.trim());
      last = tag;
    }
  }
  if (tags) records.push(risRecord(tags));
  return records;
}

function risRecord(tags) {
  const { get, all, ignored } = tracker(tags, ["TY", "ID", "L1", "L2", "L3", "L4", "Y3"]);
  const sourceType = get("TY").toUpperCase();
  const type = RIS_TYPES[sourceType] || "document";
  const book = RIS_BOOKS.has(type);
  const container = type === "article-journal" ? get("JF", "JO", "T2", "JA") : book ? "" : get("T2", "BT", "JF", "JO");
  const serial = get("SN");
  const item = compactCsl({
    type,
    title: get("TI", "T1", "CT") || (book ? get("BT") : ""),
    author: names(all("AU", "A1")),
    editor: names([...all("ED"), ...(type === "article-journal" ? [] : all("A2"))]),
    translator: names(all("A4")),
    "container-title": container,
    "collection-title": book ? get("T2", "T3") : get("T3"),
    issued: preciser(cslDate(get("PY", "Y1")), cslDate(get("DA"))),
    accessed: cslDate(get("Y2")),
    volume: get("VL"),
    issue: get("IS"),
    page: pageRange(get("SP"), get("EP")),
    publisher: get("PB"),
    "publisher-place": get("CY"),
    // ET is the edition, and the version of software and data.
    edition: type === "software" || type === "dataset" ? "" : get("ET"),
    version: type === "software" || type === "dataset" ? get("ET") : "",
    "number-of-volumes": get("NV"),
    // M3 is the "type of work": a degree, a talk's kind, a video's format…
    genre: GENRE_TYPES.has(type) ? get("M3") : "",
    number: type === "report" || type === "standard" || type === "legislation" ? get("M1") : "",
    ISBN: ISBN.test(serial.replace(/\s/g, "")) ? serial : "",
    ISSN: ISSN.test(serial.trim()) ? serial : "",
    DOI: bareDoi(get("DO")),
    URL: get("UR"),
    "title-short": get("ST"),
    archive: get("DB"),
    archive_location: get("AN", "CN"),
    note: all("N1").join("\n"),
    language: get("LA")
  });
  return { csl: item, abstract: get("AB", "N2"), keywords: splitKeywords(all("KW")), key: "", sourceType, recognized: sourceType in RIS_TYPES, ignored: ignored() };
}

// --- EndNote tagged (.enw) -------------------------------------------------------------------

const ENW_TYPES = {
  "journal article": "article-journal", "electronic article": "article-journal",
  "magazine article": "article-magazine", "newspaper article": "article-newspaper",
  book: "book", "edited book": "book", "electronic book": "book",
  "book section": "chapter", "electronic book section": "chapter",
  "conference proceedings": "paper-conference", "conference paper": "paper-conference",
  thesis: "thesis", report: "report", "government document": "report",
  dataset: "dataset", "computer program": "software", "web page": "webpage",
  encyclopedia: "entry-encyclopedia", dictionary: "entry-encyclopedia", generic: "document",
  "unpublished work": "manuscript", manuscript: "manuscript", standard: "standard",
  statute: "legislation", bill: "legislation", "legal rule or regulation": "legislation",
  "film or broadcast": "motion_picture", "audiovisual material": "motion_picture", interview: "interview"
};

export function parseEnw(text) {
  const records = [];
  let tags = null;
  let last = null;
  const finish = () => {
    if (tags && tags["0"]) records.push(enwRecord(tags));
    tags = null;
  };
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^%(\S) ?(.*)$/);
    if (!match) {
      if (!line.trim()) finish();
      else if (tags && last) tags[last][tags[last].length - 1] += ` ${line.trim()}`;
      continue;
    }
    const [, tag, value] = match;
    if (tag === "0") {
      finish();
      tags = {};
    }
    if (!tags) tags = {};
    (tags[tag] ||= []).push(value.trim());
    last = tag;
  }
  finish();
  return records;
}

function enwRecord(tags) {
  const tracked = tracker(tags, ["0", ">", "+"]);
  const get = (tag) => tracked.get(tag);
  const all = (tag) => tracked.all(tag).flatMap((value) => value.split(/[;；]/));
  const sourceType = get("0");
  const type = ENW_TYPES[sourceType.toLowerCase()] || "document";
  const book = type === "book";
  // EndNote's "Edited Book" keeps its editors in the author field.
  const edited = sourceType.toLowerCase() === "edited book";
  const serial = get("@");
  const item = compactCsl({
    type,
    title: get("T"),
    author: edited ? [] : names(all("A")),
    editor: names([...all("E"), ...(edited ? all("A") : [])]),
    "container-title": type === "article-journal" || type === "article-magazine" || type === "article-newspaper" ? get("J") || get("B") : book ? "" : get("B") || get("J"),
    "collection-title": book ? get("B") || get("S") : get("S"),
    issued: preciser(cslDate(get("D")), cslDate(get("8"))),
    volume: get("V"),
    issue: get("N"),
    page: pageRange(get("P")),
    publisher: get("I"),
    "publisher-place": get("C"),
    edition: type === "software" ? "" : get("7"),
    version: type === "software" ? get("7") : "",
    "number-of-volumes": get("6"),
    // %9 is the "type of work".
    genre: GENRE_TYPES.has(type) ? get("9") : "",
    ISBN: ISBN.test(serial.replace(/\s/g, "")) ? serial : "",
    ISSN: ISSN.test(serial.trim()) ? serial : "",
    DOI: bareDoi(get("R")),
    URL: get("U"),
    "title-short": get("!"),
    archive: get("~"),
    archive_location: get("L") || get("M"),
    note: tracked.all("Z").join("\n"),
    language: get("G")
  });
  return { csl: item, abstract: get("X"), keywords: splitKeywords(tracked.all("K")), key: "", sourceType, recognized: sourceType.toLowerCase() in ENW_TYPES, ignored: tracked.ignored().map((tag) => `%${tag}`) };
}

// --- PubMed MEDLINE (.nbib) ---------------------------------------------------------------------

// MEDLINE's three-letter language codes for the languages papers most often come in.
const MEDLINE_LANGUAGES = { eng: "en", chi: "zh", ger: "de", fre: "fr", spa: "es", jpn: "ja", kor: "ko", rus: "ru", ita: "it", por: "pt", dut: "nl", pol: "pl", tur: "tr", swe: "sv", nor: "no", dan: "da", fin: "fi", heb: "he", ara: "ar", per: "fa" };
const MEDLINE_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// PubMed's bookkeeping (status, dates of indexing, its own ids) and the authors' affiliations:
// not listed as "not imported".
const MEDLINE_NOISE = ["OWN", "STAT", "DCOM", "LR", "DA", "DEP", "EDAT", "MHDA", "CRDT", "PHST", "PST", "SO", "JID", "SB", "TA", "AD", "AU", "CTDT", "IR", "FIR", "PMCR", "MID"];

// "PMID- 123" lines; a value goes on over lines indented by six spaces. Records are separated by a
// blank line.
export function parseNbib(text) {
  const records = [];
  let tags = null;
  let last = null;
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Z][A-Z0-9]{0,3}) *- (.*)$/);
    if (match) {
      const [, tag, value] = match;
      if (tag === "PMID" && tags) {
        records.push(nbibRecord(tags));
        tags = null;
      }
      tags ||= {};
      (tags[tag] ||= []).push(value.trim());
      last = tag;
    } else if (tags && last && /^ {2,}\S/.test(line)) {
      tags[last][tags[last].length - 1] += ` ${line.trim()}`;
    }
  }
  if (tags) records.push(nbibRecord(tags));
  return records;
}

// "517-46" → "517-546" (MEDLINE leaves out the end page's repeated digits).
function medlinePages(value) {
  const match = String(value || "").match(/^(\d+)-(\d+)$/);
  if (!match || match[2].length >= match[1].length) return pageRange(value);
  return `${match[1]}-${match[1].slice(0, match[1].length - match[2].length)}${match[2]}`;
}

// "2022 Jan 4", "2022 Jan-Feb", "2022 Spring", "2022" → a CSL date.
function medlineDate(value) {
  const match = String(value || "").match(/^(\d{4})(?:\s+([A-Za-z]{3})[a-z]*(?:\s+(\d{1,2}))?)?/);
  if (!match) return null;
  const parts = [Number(match[1])];
  const month = MEDLINE_MONTHS[String(match[2] || "").toLowerCase()];
  if (month) parts.push(month);
  if (month && match[3]) parts.push(Number(match[3]));
  return { "date-parts": [parts] };
}

function nbibRecord(tags) {
  const tracked = tracker(tags, MEDLINE_NOISE);
  const { get, all } = tracked;
  // "10.1146/annurev-psych-020821-125100 [doi]" in LID or AID.
  const tagged = (kind) => all("LID", "AID").find((value) => value.endsWith(`[${kind}]`))?.replace(/\s*\[[a-z]+\]$/, "") || "";
  const publicationTypes = all("PT").map((value) => value.toLowerCase());
  // PubMed Bookshelf: a chapter carries its book's title in BTI, a book only its own title.
  const bookTitle = get("BTI");
  const type = publicationTypes.includes("preprint") ? "posted-content" : bookTitle && get("TI") ? "chapter" : bookTitle ? "book" : "article-journal";
  // "0066-4308 (Print)", "1545-2085 (Electronic)", "0066-4308 (Linking)": the linking ISSN first.
  const issns = all("IS").map((value) => ({ issn: value.replace(/\s*\(.*\)$/, ""), linking: /linking/i.test(value) }));
  const issn = (issns.find((entry) => entry.linking) || issns[0])?.issn || "";
  const book = type === "book" || type === "chapter";
  const language = get("LA").toLowerCase();
  const item = compactCsl({
    type,
    title: (get("TI") || bookTitle).replace(/\.$/, ""),
    author: names(all("FAU").length ? all("FAU") : all("AU")),
    editor: names(all("FED").length ? all("FED") : all("ED")),
    "container-title": type === "chapter" ? bookTitle : book ? "" : get("JT"),
    "collection-title": get("CTI"),
    issued: medlineDate(get("DP")),
    volume: get("VI"),
    issue: get("IP"),
    page: medlinePages(get("PG")),
    publisher: book ? get("PB") : type === "posted-content" ? get("JT") : "",
    "publisher-place": book ? get("PL") : "",
    edition: get("EN"),
    ISBN: book ? get("ISBN") : "",
    ISSN: book ? "" : issn,
    DOI: bareDoi(tagged("doi")),
    PMID: get("PMID"),
    PMCID: get("PMC"),
    note: all("GN").join("\n"),
    language: MEDLINE_LANGUAGES[language] || language
  });
  // An article's PL is its journal's country, not a place of publication: read, so not listed.
  if (!book) tracked.get("PL", "ISBN");
  // Keywords: the authors' own (OT) and the MeSH headings, without their subheadings and the "*"
  // that marks a major topic.
  const mesh = all("MH").map((heading) => heading.split("/")[0].replace(/^\*/, "").trim());
  return {
    csl: item,
    abstract: get("AB"),
    keywords: Array.from(new Set([...all("OT"), ...mesh].filter(Boolean))),
    key: "",
    sourceType: all("PT").join(", ") || "Journal Article",
    recognized: true,
    ignored: tracked.ignored()
  };
}

// --- CSL-JSON ------------------------------------------------------------------------------

// The CSL-JSON variables cslToFlat reads, and those read here.
const CSL_READ = new Set([...CSL_VARIABLES, "id", "citation-key", "abstract", "keyword", "citationKey", "source", "event-date"]);

export function parseCslJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`This is not valid JSON: ${error.message}`);
  }
  const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [data];
  return items.filter((item) => item && typeof item === "object" && (item.title || item.type)).map((item) => {
    const csl = { ...item };
    const keywords = splitKeywords([String(item.keyword || "").replace(/,/g, ";")]);
    const ignored = Object.keys(item).filter((key) => !CSL_READ.has(key) && String(item[key] ?? "").trim());
    return { csl, abstract: String(item.abstract || ""), keywords, key: String(item["citation-key"] || item.id || ""), sourceType: String(item.type || ""), recognized: Boolean(item.type), ignored };
  });
}

// --- BibTeX / BibLaTeX -----------------------------------------------------------------------

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const BIB_TYPES = {
  article: "article-journal", book: "book", mvbook: "book", booklet: "book", proceedings: "book", collection: "book", reference: "book",
  inbook: "chapter", incollection: "chapter", bookinbook: "chapter", suppbook: "chapter", inreference: "entry-encyclopedia",
  inproceedings: "paper-conference", conference: "paper-conference",
  phdthesis: "thesis", mastersthesis: "thesis", thesis: "thesis",
  techreport: "report", report: "report",
  online: "webpage", electronic: "webpage", www: "webpage",
  dataset: "dataset", software: "software", misc: "document", unpublished: "manuscript", manual: "document",
  standard: "standard", legislation: "legislation", legal: "legislation", law: "legislation",
  video: "motion_picture", movie: "motion_picture", audio: "broadcast"
};

export function parseBibtex(text) {
  const strings = { ...Object.fromEntries(Object.keys(MONTHS).map((month) => [month, String(MONTHS[month])])) };
  const records = [];
  const reader = { text, pos: 0 };
  while (true) {
    const at = text.indexOf("@", reader.pos);
    if (at < 0) break;
    const head = text.slice(at).match(/^@\s*(\w+)\s*([{(])/);
    if (!head) {
      reader.pos = at + 1;
      continue;
    }
    const kind = head[1].toLowerCase();
    const close = head[2] === "{" ? "}" : ")";
    reader.pos = at + head[0].length;
    if (kind === "comment" || kind === "preamble") {
      skipGroup(reader, close);
      continue;
    }
    if (kind === "string") {
      const fields = readFields(reader, close, strings);
      Object.assign(strings, fields);
      continue;
    }
    const keyEnd = text.indexOf(",", reader.pos);
    const blockEnd = findClose(text, reader.pos, close);
    if (keyEnd < 0 || keyEnd > blockEnd) {
      reader.pos = blockEnd + 1;
      continue;
    }
    const key = text.slice(reader.pos, keyEnd).trim();
    reader.pos = keyEnd + 1;
    const fields = readFields(reader, close, strings);
    records.push(bibRecord(kind, key, fields));
  }
  return records;
}

function findClose(text, from, close) {
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\") index += 1;
    else if (char === "{") depth += 1;
    else if (char === "}" && depth > 0) depth -= 1;
    else if (char === close && depth === 0) return index;
  }
  return text.length;
}

function skipGroup(reader, close) {
  reader.pos = findClose(reader.text, reader.pos, close) + 1;
}

// name = value, … up to the entry's closing brace. Values: {…}, "…", numbers, @string names, joined by #.
function readFields(reader, close, strings) {
  const { text } = reader;
  const fields = {};
  while (reader.pos < text.length) {
    const nameMatch = text.slice(reader.pos).match(/^[\s,]*([A-Za-z][\w:.+-]*)\s*=\s*/);
    if (!nameMatch) {
      reader.pos = findClose(text, reader.pos, close) + 1;
      break;
    }
    reader.pos += nameMatch[0].length;
    const parts = [];
    while (reader.pos < text.length) {
      const char = text[reader.pos];
      if (char === "{") {
        const end = findClose(text, reader.pos + 1, "}");
        parts.push(text.slice(reader.pos + 1, end));
        reader.pos = end + 1;
      } else if (char === "\"") {
        let end = reader.pos + 1;
        let depth = 0;
        for (; end < text.length; end += 1) {
          if (text[end] === "\\") end += 1;
          else if (text[end] === "{") depth += 1;
          else if (text[end] === "}") depth -= 1;
          else if (text[end] === "\"" && depth === 0) break;
        }
        parts.push(text.slice(reader.pos + 1, end));
        reader.pos = end + 1;
      } else {
        const bare = text.slice(reader.pos).match(/^[^\s,#})]+/);
        const word = bare ? bare[0] : "";
        parts.push(strings[word.toLowerCase()] ?? word);
        reader.pos += word.length || 1;
      }
      const joiner = text.slice(reader.pos).match(/^\s*#\s*/);
      if (!joiner) break;
      reader.pos += joiner[0].length;
    }
    fields[nameMatch[1].toLowerCase()] = parts.join("");
    const after = text.slice(reader.pos).match(/^\s*/)[0];
    reader.pos += after.length;
    if (text[reader.pos] === close) {
      reader.pos += 1;
      break;
    }
  }
  return fields;
}

const ACCENTS = { "'": "́", "`": "̀", "^": "̂", "\"": "̈", "~": "̃", "=": "̄", ".": "̇", u: "̆", v: "̌", H: "̋", c: "̧", k: "̨" };
const LETTERS = { aa: "å", AA: "Å", o: "ø", O: "Ø", ss: "ß", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", l: "ł", L: "Ł", i: "ı" };

// LaTeX markup in BibTeX values → plain text.
export function latexToText(value) {
  let text = String(value || "");
  text = text.replace(/\\([`'^"~=.uvHck])\s*\{?\\?([A-Za-z])\}?/g, (all, accent, letter) => `${letter}${ACCENTS[accent]}`);
  text = text.replace(/\{?\\(aa|AA|ss|ae|AE|oe|OE|o|O|l|L|i)\b\}?\s?/g, (all, name) => LETTERS[name]);
  text = text.replace(/\\(?:textit|emph|textbf|textsc|textrm|textsf|texttt|mathrm|url)\s*\{([^{}]*)\}/g, "$1");
  text = text.replace(/\\textendash\b\s?/g, "–").replace(/\\textemdash\b\s?/g, "—");
  text = text.replace(/\\([&%$#_{}])/g, "$1").replace(/\\\\/g, " ");
  text = text.replace(/---/g, "—").replace(/--/g, "–").replace(/~/g, " ");
  text = text.replace(/[{}]/g, "");
  return text.normalize("NFC").replace(/\s+/g, " ").trim();
}

// "A and B and {Org, Inc.}" → names, splitting on "and" outside braces.
function bibNames(value) {
  const parts = [];
  let depth = 0;
  let current = "";
  const text = String(value || "");
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;
    if (depth === 0 && /^\s+and\s+/i.test(text.slice(index)) && /\s/.test(char)) {
      const skip = text.slice(index).match(/^\s+and\s+/i)[0];
      parts.push(current);
      current = "";
      index += skip.length - 1;
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter((part) => part && part.toLowerCase() !== "others").map((part) => {
    // A name wholly in braces is an organization, kept as written.
    if (/^\{[^{}]*\}$/.test(part)) return { literal: latexToText(part) };
    return cslName(latexToText(part));
  }).filter(Boolean);
}

function bibRecord(kind, key, raw) {
  const plain = Object.fromEntries(Object.entries(raw).map(([name, value]) => [name, name === "author" || name === "editor" || name === "translator" ? value : latexToText(value)]));
  // Every field read is remembered, so the rest can be listed as not imported.
  const read = new Set(["file", "timestamp", "owner", "groups", "date-added", "date-modified", "creationdate", "modificationdate", "bdsk-url-1", "bdsk-url-2", "author", "editor", "translator"]);
  const fields = new Proxy(plain, { get: (target, name) => (read.add(name), target[name]) });
  // howpublished: a link (\url{…}) or a description of how it came out.
  const howpublished = String(raw.howpublished || "");
  const howUrl = howpublished.match(/\\url\{([^}]*)\}/)?.[1] || (/^https?:\/\//.test(fields.howpublished || "") ? fields.howpublished : "");
  let type = BIB_TYPES[kind] || "document";
  const eprintType = (fields.eprinttype || fields.archiveprefix || "").toLowerCase();
  const preprint = eprintType === "arxiv" && !fields.journal && !fields.journaltitle;
  if (preprint) type = "posted-content";
  const genre = { phdthesis: "PhD thesis", mastersthesis: "Master's thesis" }[kind] || fields.type || "";
  const date = cslDate(fields.date) || cslDate(fields.year);
  if (date && fields.month && date["date-parts"][0].length === 1) {
    const month = MONTHS[fields.month.toLowerCase().slice(0, 3)] || Number(fields.month);
    if (month >= 1 && month <= 12) date["date-parts"][0].push(month);
  }
  const container = type === "article-journal" ? fields.journaltitle || fields.journal : fields.booktitle || fields.journaltitle || fields.journal || "";
  const item = compactCsl({
    type,
    title: fields.title,
    author: bibNames(raw.author),
    editor: bibNames(raw.editor),
    translator: bibNames(raw.translator),
    "container-title": type === "book" || type === "posted-content" ? "" : container,
    "collection-title": fields.series,
    issued: date,
    accessed: cslDate(fields.urldate),
    volume: fields.volume,
    issue: type === "article-journal" ? fields.number || fields.issue : fields.issue,
    number: ["report", "standard", "legislation", "broadcast"].includes(type) ? fields.number : "",
    page: pageRange(fields.pages),
    publisher: preprint ? "arXiv" : fields.publisher || fields.institution || fields.school || fields.organization,
    "publisher-place": fields.location || fields.address,
    edition: fields.edition,
    version: fields.version,
    genre: GENRE_TYPES.has(type) ? genre : "",
    ISBN: fields.isbn,
    ISSN: fields.issn,
    PMID: fields.pmid,
    PMCID: fields.pmcid,
    DOI: bareDoi(fields.doi),
    URL: fields.url || howUrl || (preprint && fields.eprint ? `https://arxiv.org/abs/${fields.eprint}` : ""),
    "title-short": fields.shorttitle,
    "event-title": fields.eventtitle,
    "event-place": fields.venue,
    archive: fields.archive,
    archive_location: fields.archive_location || fields.library,
    note: [fields.note, fields.addendum, howUrl ? "" : fields.howpublished].filter(Boolean).join("\n"),
    language: fields.langid || fields.language
  });
  return {
    csl: item,
    abstract: fields.abstract || "",
    keywords: String(fields.keywords || "").split(/[,;]/).map((keyword) => keyword.trim()).filter(Boolean),
    key,
    sourceType: `@${kind}`,
    recognized: kind in BIB_TYPES,
    ignored: Object.keys(plain).filter((name) => !read.has(name) && String(plain[name] || "").trim())
  };
}
