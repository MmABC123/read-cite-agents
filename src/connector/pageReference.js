import { cslToItemData, parseIdentifiers } from "../literature/lookup.js";
import { checkRecord } from "../literature/pdfIdentify.js";

// A web page the browser extension read (integrations/chrome/popup.js readPage) → the reference it
// is about. The extension only collects what the page says about itself: its URL and title, its
// <meta> tags, its JSON-LD and COinS, and the start of its text. Everything else happens here, so
// the plugin's updates improve it without a new extension.
//
// Like Add from PDF, a reference counts as verified only when a registry record (found by the
// page's DOI, arXiv id or ISBN, else by its title) agrees with what the page shows: the record's
// title and an author must be on the page (checkRecord). A page's own metadata, unconfirmed, is
// only a draft for the editor.

const TEXT_FOR_CHECK = 4000;
const MAX_IDENTIFIERS = 5;

// The page's metadata as name → values (lowercase names; "dc.title" and "DC.Title" alike).
export function metaMap(meta) {
  const map = new Map();
  for (const [rawName, rawContent] of meta || []) {
    const name = String(rawName || "").trim().toLowerCase();
    const content = String(rawContent || "").replace(/\s+/g, " ").trim();
    if (!name || !content) continue;
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(content);
  }
  return map;
}

const first = (map, ...names) => {
  for (const name of names) if (map.get(name)?.length) return map.get(name)[0];
  return "";
};
const all = (map, ...names) => {
  for (const name of names) if (map.get(name)?.length) return map.get(name);
  return [];
};

// "Doe, Jane", "Jane Doe", "Doe, J.; Smith, A." or "张三" → CSL names.
export function cslPerson(raw) {
  const text = String(raw || "").replace(/\s+/g, " ").trim().replace(/[,;]+$/, "");
  if (!text) return null;
  if (/[㐀-鿿]/.test(text)) return { literal: text.replace(/\s+/g, "") };
  if (text.includes(",")) {
    const [family, ...given] = text.split(",");
    return { family: family.trim(), given: given.join(",").trim() };
  }
  const parts = text.split(" ");
  if (parts.length === 1) return { literal: text };
  return { family: parts.pop(), given: parts.join(" ") };
}

function people(values) {
  return values.flatMap((value) => (value.includes(";") ? value.split(";") : [value])).map(cslPerson).filter(Boolean);
}

const yearIn = (value) => Number((String(value || "").match(/\b(1[89]\d{2}|20\d{2})\b/) || [])[1]) || null;

// JSON-LD blocks → the first scholarly thing they describe (ScholarlyArticle, Book, Chapter…).
export function jsonLdWork(blocks) {
  const kinds = /^(ScholarlyArticle|Article|NewsArticle|Book|Chapter|Thesis|Report|MedicalScholarlyArticle|CreativeWork)$/;
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const type = [].concat(node["@type"] || []).find((value) => kinds.test(value));
    if (type) found.push({ type, node });
    for (const key of ["@graph", "mainEntity", "hasPart"]) visit(node[key]);
  };
  for (const block of blocks || []) {
    try {
      visit(JSON.parse(block));
    } catch {
      // Not JSON: skip it.
    }
  }
  const order = ["ScholarlyArticle", "MedicalScholarlyArticle", "Chapter", "Book", "Thesis", "Report", "Article", "NewsArticle", "CreativeWork"];
  return found.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))[0] || null;
}

// COinS (<span class="Z3988" title="ctx_ver=…&rft.atitle=…">) → key → values.
export function coinsMap(coins) {
  const map = new Map();
  for (const title of coins || []) {
    for (const [key, value] of new URLSearchParams(String(title).replace(/&amp;/g, "&"))) {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(value.trim());
    }
    break;
  }
  return map;
}

const DOI_IN_URL = /(?:doi\.org\/|\/doi\/(?:abs\/|full\/|pdf\/|epdf\/)?|[?&]doi=)(10\.\d{4,9}\/[^?#&\s]+)/i;
const ARXIV_IN_URL = /arxiv\.org\/(?:abs|pdf)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)/i;

function cleanDoi(value) {
  const match = String(value || "").match(/10\.\d{4,9}\/[^\s"'<>]+/);
  return match ? decodeURIComponent(match[0]).replace(/[.,;)\]]+$/, "").replace(/\.(?:pdf|full|abstract|epdf)$/i, "") : "";
}

// page → { csl, identifiers: [{ kind, value, from }], pdfUrl, hasMetadata }
export function parsePage(page) {
  const meta = metaMap(page.meta);
  const coins = coinsMap(page.coins);
  const ld = jsonLdWork(page.jsonld);
  const node = ld?.node || {};
  const url = String(page.url || "");
  const absolute = (href) => {
    try {
      return href ? new URL(href, url).href : "";
    } catch {
      return "";
    }
  };
  const ldName = (value) => (typeof value === "string" ? value : value?.name || "");
  const ldPeople = [].concat(node.author || node.creator || []).map(ldName).filter(Boolean);

  const title = first(meta, "citation_title", "dc.title", "prism.title", "eprints.title", "bepress_citation_title")
    || coins.get("rft.atitle")?.[0] || coins.get("rft.btitle")?.[0] || coins.get("rft.title")?.[0]
    || ldName(node.headline) || ldName(node.name) || "";
  const authors = people(all(meta, "citation_author", "dc.creator", "eprints.creators_name", "bepress_citation_author"));
  const coinsAuthors = coins.get("rft.au") || [];
  const date = first(meta, "citation_publication_date", "citation_date", "citation_online_date", "citation_cover_date", "dc.date", "dc.date.issued", "prism.publicationdate", "prism.coverdate", "eprints.date")
    || coins.get("rft.date")?.[0] || node.datePublished || "";
  const journal = first(meta, "citation_journal_title", "prism.publicationname", "citation_journal_abbrev") || coins.get("rft.jtitle")?.[0] || ldName(node.isPartOf?.isPartOf || node.isPartOf);
  const conference = first(meta, "citation_conference_title", "citation_conference");
  const book = first(meta, "citation_book_title", "citation_inbook_title");
  const thesis = first(meta, "citation_dissertation_institution", "citation_dissertation_name");
  const report = first(meta, "citation_technical_report_institution");
  const firstPage = first(meta, "citation_firstpage", "prism.startingpage") || coins.get("rft.spage")?.[0] || "";
  const lastPage = first(meta, "citation_lastpage", "prism.endingpage") || coins.get("rft.epage")?.[0] || "";
  const isbn = first(meta, "citation_isbn", "prism.isbn") || coins.get("rft.isbn")?.[0] || node.isbn || "";

  let type = "webpage";
  if (journal) type = "article-journal";
  else if (conference) type = "paper-conference";
  else if (book && title) type = "chapter";
  else if (thesis) type = "thesis";
  else if (report) type = "report";
  else if (ld?.type === "Book" || isbn) type = "book";
  else if (/Scholarly|Medical/.test(ld?.type || "")) type = "article-journal";

  const editors = people(all(meta, "citation_editor", "citation_editors"));
  const csl = {
    type,
    title,
    editor: editors,
    author: authors.length ? authors : people(coinsAuthors.length ? coinsAuthors : ldPeople),
    issued: yearIn(date) ? { "date-parts": [[yearIn(date)]] } : undefined,
    "container-title": journal || conference || book || "",
    volume: first(meta, "citation_volume", "prism.volume") || coins.get("rft.volume")?.[0] || "",
    issue: first(meta, "citation_issue", "prism.number", "prism.issueidentifier") || coins.get("rft.issue")?.[0] || "",
    page: firstPage && lastPage && lastPage !== firstPage ? `${firstPage}-${lastPage}` : firstPage,
    publisher: first(meta, "citation_publisher", "dc.publisher", "citation_dissertation_institution", "citation_technical_report_institution") || ldName(node.publisher),
    ISBN: isbn,
    URL: url,
    language: first(meta, "citation_language", "dc.language")
  };

  // Identifiers, the page's own first: its metadata, then its address. DOIs found only in its text
  // come last (the page may cite other papers by DOI); checking the record against the page sorts
  // them out.
  const identifiers = [];
  const add = (kind, value, from) => {
    const clean = kind === "doi" ? cleanDoi(value) : String(value || "").trim();
    if (clean && !identifiers.some((item) => item.kind === kind && item.value.toLowerCase() === clean.toLowerCase())) identifiers.push({ kind, value: clean, from });
  };
  for (const value of [...all(meta, "citation_doi"), ...all(meta, "dc.identifier", "dc.identifier.doi", "prism.doi", "bepress_citation_doi", "eprints.id_number", "citation_identifier")]) {
    if (/10\.\d{4,9}\//.test(value)) add("doi", value, "the page's metadata");
  }
  for (const value of coins.get("rft_id") || []) if (/10\.\d{4,9}\//.test(value)) add("doi", value, "the page's metadata");
  for (const value of [].concat(node.identifier || [], node.sameAs || [], node["@id"] || [])) {
    const text = typeof value === "string" ? value : value?.value || value?.propertyID === "DOI" && value?.value || "";
    if (/10\.\d{4,9}\//.test(text)) add("doi", text, "the page's metadata");
  }
  const urlDoi = url.match(DOI_IN_URL);
  if (urlDoi) add("doi", urlDoi[1], "the page's address");
  const arxiv = first(meta, "citation_arxiv_id") || (url.match(ARXIV_IN_URL) || [])[1];
  if (arxiv) add("doi", `10.48550/arXiv.${arxiv.replace(/v\d+$/, "")}`, "its arXiv id");
  if (isbn) for (const found of parseIdentifiers(isbn)) if (found.kind === "isbn") add("isbn", found.value, "the page's metadata");
  for (const found of parseIdentifiers(String(page.text || "").slice(0, 20000))) {
    if (found.kind === "doi") add("doi", found.value, "the page's text");
  }
  if (csl.type === "article-journal" || csl.type === "paper-conference") csl.DOI = identifiers.find((item) => item.kind === "doi" && item.from !== "the page's text")?.value || "";

  return {
    csl,
    identifiers: identifiers.slice(0, MAX_IDENTIFIERS + 3),
    pdfUrl: absolute(first(meta, "citation_pdf_url", "eprints.document_url", "bepress_citation_pdf_url")),
    abstract: first(meta, "citation_abstract", "dc.description", "dcterms.abstract") || (typeof node.abstract === "string" ? node.abstract : "") || "",
    hasMetadata: Boolean(title && (authors.length || coinsAuthors.length || ldPeople.length || journal))
  };
}

// Fields a registry record lacks that the page gives (Crossref has no year or editors for some
// book chapters, say): the record keeps everything it has, and gains the page's values for the rest.
// → { data, filled: [field names] }.
export const FILLABLE = ["year", "editors", "container-title", "volume", "issue", "pages", "publisher", "isbn"];
export function fillFromPage(data, pageData) {
  const empty = (value) => value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
  const merged = { ...data };
  const filled = [];
  for (const field of FILLABLE) {
    if (empty(merged[field]) && pageData && !empty(pageData[field])) {
      merged[field] = pageData[field];
      filled.push(field);
    }
  }
  return { data: merged, filled };
}

// What a record is checked against: the page's own description of itself when it has one (its
// metadata, not its reference list), else the start of its text. In the shape checkRecord reads.
export function pageClues(page, parsed = parsePage(page)) {
  const { csl } = parsed;
  const lines = [];
  if (parsed.hasMetadata) {
    lines.push(csl.title, csl.author.map((name) => name.literal || [name.given, name.family].filter(Boolean).join(" ")).join(", "), csl["container-title"], String(csl.issued?.["date-parts"]?.[0]?.[0] || ""), parsed.abstract);
  }
  // No metadata, or metadata without authors (ScienceDirect names none): the start of the page's
  // text, where the authors are shown, so a record's authors can be found on the page.
  if (!parsed.hasMetadata || csl.author.length === 0) lines.push(page.title, String(page.text || "").slice(0, TEXT_FOR_CHECK));
  return { metadata: [], pages: [{ lines: lines.filter(Boolean).map((text) => ({ text: String(text), size: 10 })) }] };
}

// page → { status, data, abstract, how, notes, pdfUrl, candidates }, where status is "verified" (a
// registry record that the page confirms), "page" (only the page's own metadata: check it) or
// "unidentified". lookup(identifier) and search(query) are lookupIdentifier and searchWorks.
export async function identifyPage(page, { lookup, search }) {
  const parsed = parsePage(page);
  const clues = pageClues(page, parsed);
  const notes = [];
  const pageData = parsed.csl.title ? cslToItemData(parsed.csl) : null;
  const result = (status, extra) => ({ status, pdfUrl: parsed.pdfUrl, notes, pageData, ...extra });

  const tried = new Set();
  const consider = async (identifier, how) => {
    const key = `${identifier.kind}:${identifier.value.toLowerCase()}`;
    if (tried.has(key)) return null;
    tried.add(key);
    const found = await lookup(identifier);
    if (!found.ok) return null;
    const check = checkRecord(found.data, clues);
    if (check.fits) {
      const { data, filled } = fillFromPage(found.data, pageData);
      return result("verified", { data, filled, abstract: found.abstract || parsed.abstract, how, notes: [...notes, ...check.notes] });
    }
    notes.push(check.titleScore >= 0.85 && check.authorFound === false
      ? `${identifier.value} (in ${identifier.from}) has this title, but none of its authors (${(found.data.authors || []).slice(0, 3).join("; ")}) is on the page.`
      : `${identifier.value} (in ${identifier.from}) is another work: ${found.data.title || "untitled"}.`);
    return null;
  };

  // The text's DOIs only when the page says nothing of itself.
  const own = parsed.identifiers.filter((item) => item.from !== "the page's text");
  const candidates = own.length || parsed.hasMetadata ? own : parsed.identifiers;
  for (const identifier of candidates.slice(0, MAX_IDENTIFIERS)) {
    const verified = await consider(identifier, `${identifier.kind === "isbn" ? "ISBN" : "DOI"} from ${identifier.from}`);
    if (verified) return verified;
  }
  if (parsed.csl.title) {
    const family = parsed.csl.author[0]?.family || parsed.csl.author[0]?.literal || "";
    const year = parsed.csl.issued?.["date-parts"]?.[0]?.[0] || "";
    const found = await search([parsed.csl.title, family, year].filter(Boolean).join(" "));
    for (const hit of (found.ok ? found.results : []).slice(0, 3)) {
      if (!hit.doi) continue;
      const verified = await consider({ kind: "doi", value: hit.doi, from: "a search by its title" }, "found by its title");
      if (verified) return verified;
    }
  }
  if (pageData) return result("page", { data: pageData, abstract: parsed.abstract, how: "the page's own metadata, not confirmed by a registry" });
  return result("unidentified", { data: null, abstract: "", how: "" });
}
