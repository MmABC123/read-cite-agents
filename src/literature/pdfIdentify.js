import { evidenceText } from "./aiReference.js";
import { DOI_PATTERN, cleanDoi } from "./doi.js";
import { isValidIsbn, toIsbn13 } from "./lookup.js";
import { pdfResources } from "./pdfDocument.js";

// Which work a PDF is, for "Add from PDF". Nothing here trusts a single source: a registry record
// counts only when the PDF itself agrees with it.
//
//   1. readPdfClues    the PDF's own metadata (Info and XMP) and the text of its first pages, line
//                      by line with font sizes, read with Obsidian's PDF.js (no network, no Docling)
//   2. identifyFromClues
//      a. identifiers  DOIs in the metadata and on the first two pages (a cover page from
//                      ResearchGate, JSTOR or SSRN puts the article on page 2), an arXiv id, an
//                      ISBN printed as one: each is looked up and the record checked against the PDF
//      b. title search the metadata's title when the first pages show it, then the largest-type
//                      lines of pages 1–2; Crossref and OpenAlex are searched with it, and a result
//                      counts only when it has that title and fits the PDF
//   3. checkRecord     a record fits when its title stands on the first pages (its words together, not
//                      scattered over the text) and so does one of its first authors' family names. A
//                      DOI printed on page 1 can belong to a cited work or the journal, and this is
//                      what catches it. A record without authors can't be confirmed, only reviewed.
//
// The result's status: "verified" (one record fits the PDF), "review" (several fit, or one only
// partly), "unidentified" (nothing fits: the AI or the user takes over with the PDF's text) or
// "no-text" (a scan without a text layer). A work found by its title is "review" as well when page 1
// shows other years, or when the title searched for was a heading inside the text.

const CLUE_PAGES = 6;        // pages read: an ISBN can be on a book's copyright page
const IDENTIFIER_PAGES = 2;  // pages whose DOIs count (later pages cite other works)
const CHECK_PAGES = 3;       // pages a record is checked against
const AI_TEXT_LIMIT = 6000;
const MAX_LOOKUPS = 5;

// --- Reading the PDF --------------------------------------------------------------------------

// pdfjs: Obsidian's loadPdfJs(); data: the file's bytes (copied: PDF.js detaches what it is given).
// → { title (the metadata's), metadata: [text], pages: [{ lines: [{ text, size }] }], pageCount }
export async function readPdfClues(pdfjs, data) {
  const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), ...pdfResources() });
  const doc = await task.promise;
  try {
    const metadata = [];
    let title = "";
    try {
      const { info, metadata: xmp } = await doc.getMetadata();
      title = String(xmp?.get?.("dc:title") || info?.Title || "");
      for (const value of Object.values(info || {})) if (typeof value === "string") metadata.push(value);
      for (const value of Object.values(xmp?.getAll?.() || {})) metadata.push(Array.isArray(value) ? value.join(" ") : String(value));
    } catch {
      // A PDF without readable metadata still has its text.
    }
    const pages = [];
    for (let number = 1; number <= Math.min(doc.numPages, CLUE_PAGES); number += 1) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      pages.push({ lines: textLines(content.items) });
      page.cleanup?.();
    }
    return { title, metadata, pages, pageCount: doc.numPages };
  } finally {
    void task.destroy();
  }
}

// PDF.js text items → lines in reading order, each with its (largest) font size; `rotated` for
// sideways text (a "Downloaded from" stamp in the margin). Text at the same height but elsewhere on
// the page (a DOI in the corner beside the title) is a line of its own. Full-width characters
// (CNKI's "ＤＯＩ：１０．…") become ordinary ones.
export function textLines(items) {
  const lines = [];
  let current = null;
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    const size = Math.round(Math.hypot(item.transform?.[2] || 0, item.transform?.[3] || 0) * 10) / 10 || item.height || 0;
    const x = item.transform?.[4] ?? 0;
    const y = item.transform?.[5] ?? 0;
    if (!current || (item.str.trim() && item.dir !== "rtl" && isElsewhere(current, x, size)) || (item.str.trim() && Math.abs(y - current.y) > Math.max(2, Math.min(size, current.size || size) * 0.6))) {
      if (current?.text.trim()) lines.push(current);
      current = { text: "", size: 0, y, rotated: false, start: x, end: null };
    }
    if (item.str.trim() && (Math.abs(item.transform?.[1] || 0) > 0.01 || Math.abs(item.transform?.[2] || 0) > 0.01)) current.rotated = true;
    current.text += item.str;
    if (item.str.trim()) {
      current.size = Math.max(current.size, size);
      current.end = x + (item.width || 0);
    }
    if (item.hasEOL) current.text += " ";
  }
  if (current?.text.trim()) lines.push(current);
  return lines.map(({ text, size, rotated }) => ({ text: text.normalize("NFKC").replace(/\s+/g, " ").trim(), size, ...(rotated ? { rotated } : {}) }));
}

// Whether text at x doesn't continue the line: it is left of the line's start, or a wide gap away
// (a narrower one when its size differs too).
function isElsewhere(line, x, size) {
  if (line.end === null || line.rotated || !size) return false;
  const [small, large] = [Math.min(size, line.size), Math.max(size, line.size)];
  const gap = x - line.end;
  return x < line.start - 2 || gap > 3 * large || (gap > size && large > 1.3 * small);
}

// --- What the clues say -----------------------------------------------------------------------

function pageText(page) {
  return page.lines.map((line) => line.text).join("\n");
}

// Words broken at a line end ("struc- ture") joined again.
function joined(text) {
  return text.replace(/(\p{L})-\s+(\p{Ll})/gu, "$1$2");
}

const STAMP = /downloaded from|this content downloaded|all rights reserved|terms and conditions|social science collections/i;

// Whether the first pages have text of their own: a scan's only text is often a download stamp,
// the same on every page (so each line counts once).
export function hasText(clues) {
  const lines = clues.pages.slice(0, CHECK_PAGES).flatMap((page) => page.lines)
    .filter((line) => !line.rotated && !STAMP.test(line.text))
    .map((line) => line.text);
  const letters = Array.from(new Set(lines)).reduce((count, text) => count + (text.match(/\p{L}/gu) || []).length, 0);
  return letters >= 150;
}

// The first pages as plain text, for the AI and for checking values (see pdfFieldSource).
export function cluesText(clues, pages = CHECK_PAGES, limit = Infinity) {
  const text = joined(clues.pages.slice(0, pages).map((page, index) => `[page ${index + 1}]\n${pageText(page)}`).join("\n\n"));
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

export function aiText(clues) {
  return cluesText(clues, IDENTIFIER_PAGES, AI_TEXT_LIMIT);
}

// DOIs (metadata first, then page 1, then page 2), an arXiv id and ISBNs printed as such, as
// identifiers for lookupIdentifier: [{ kind, value, where }].
export function findPdfIdentifiers(clues) {
  const found = [];
  const seen = new Set();
  const add = (kind, value, where) => {
    const key = `${kind}:${value.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ kind, value, where });
  };
  const dois = (text, where) => {
    // A DOI broken around its slash (at a line end, or "10.16842 /j.cnki…" in CNKI PDFs) is joined first.
    for (const match of text.replace(/(10\.\d{4,9})\s*\/\s+/g, "$1/").replace(/(10\.\d{4,9})\s+\//g, "$1/").matchAll(DOI_PATTERN)) {
      const doi = cleanDoi(match[0]).replace(/[.:]$/, "");
      // APA prints the DOI of a paper's supplemental materials (….supp) on its first page.
      if (/\/\S/.test(doi)) add("doi", doi.replace(/\.supp(l|lementary)?$/i, ""), where);
    }
  };
  const metadata = clues.metadata.join("\n");
  dois(metadata, "the PDF's metadata");
  clues.pages.slice(0, IDENTIFIER_PAGES).forEach((page, index) => dois(pageText(page), `page ${index + 1}`));
  const early = clues.pages.slice(0, IDENTIFIER_PAGES).map(pageText).join("\n");
  const arxiv = `${metadata}\n${early}`.match(/arXiv:\s*(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/i);
  if (arxiv) add("doi", `10.48550/arXiv.${arxiv[1]}`, "the arXiv id");
  const all = clues.pages.map(pageText).join("\n");
  for (const match of all.matchAll(/ISBN(?:-1[03])?[:：]?\s*((?:97[89][-\s]?)?(?:\d[-\s]?){9}[\dXx])/g)) {
    const digits = match[1].replace(/[-\s]/g, "").toUpperCase();
    if (isValidIsbn(digits)) add("isbn", toIsbn13(digits), "an ISBN in the PDF");
  }
  return found;
}

const NOT_A_TITLE = /^(microsoft word|untitled|abstract|keywords?|original (article|research)|research (article|paper)|review( article)?|article|editorial|contents|introduction|correspondence|open access|downloaded from|this content downloaded|see discussions|journal of|vol\.|volume|doi|https?:)/i;

const TEXT_BEFORE_HEADING = 600; // letters on the page before a line that make it a section's heading

// Likely titles, best first: the metadata's title when the first pages show it; on pages 1 and 2,
// runs of consecutive lines in the page's largest type (then the next largest), as long as they
// read like a title; then the metadata's title anyway, when it isn't a file name. Headings inside
// the text come last.
export function titleCandidates(clues, metadataTitle = "") {
  return likelyTitles(clues, metadataTitle).map(({ title }) => title);
}

// titleCandidates with `heading`: whether it is smaller type after a good part of the page's text.
function likelyTitles(clues, metadataTitle = "") {
  const candidates = [];
  const add = (text, heading = false) => {
    const title = joined(text).replace(/\s+/g, " ").replace(/[*†‡§¹²³]+$/, "").trim();
    const letters = (title.match(/[\p{L}]/gu) || []).length;
    const cjk = /[㐀-鿿]/.test(title);
    if ((cjk ? letters < 4 : letters < 12) || title.length > 300 || NOT_A_TITLE.test(title) || /\b(doi|https?|www\.|downloaded|copyright|self-archived|this version may differ)|©/i.test(title)) return;
    if (!cjk && title.split(/\s+/).length < 2) return;
    if ((title.match(/:/g) || []).length >= 3) return; // a form's labels ("Author(s): Title: Year:")
    if (!candidates.some((known) => known.title.toLowerCase() === title.toLowerCase())) candidates.push({ title, heading });
  };
  const fromMetadata = String(metadataTitle || "").trim();
  const usable = fromMetadata && !/\.(docx?|pdf|tex|indd)$|^microsoft word|^untitled/i.test(fromMetadata);
  if (usable && titleTogether(fromMetadata, cluesText(clues, IDENTIFIER_PAGES)) === 1) add(fromMetadata);
  for (const page of clues.pages.slice(0, IDENTIFIER_PAGES)) {
    const lines = page.lines.filter((line) => !line.rotated);
    const sizes = Array.from(new Set(lines.filter((line) => /[\p{L}]{2}/u.test(line.text)).map((line) => line.size))).sort((a, b) => b - a);
    for (const size of sizes.slice(0, 3)) {
      let run = [];
      let before = 0; // letters on the page before the run
      let read = 0;
      // A run can carry the authors' names in the same type (old journals); the search still
      // finds the work, as authors' names are part of what it matches.
      const flush = () => {
        const heading = size < sizes[0] && before > TEXT_BEFORE_HEADING;
        if (run.length > 0 && run.length <= 8) add(run.join(" "), heading);
        if (run.length > 4) add(run.slice(0, 4).join(" "), heading);
        run = [];
      };
      for (const line of lines) {
        if (Math.abs(line.size - size) <= 0.3) {
          if (run.length === 0) before = read;
          run.push(line.text);
        } else flush();
        read += (line.text.match(/\p{L}/gu) || []).length;
      }
      flush();
    }
  }
  if (usable) add(fromMetadata);
  return [...candidates.filter(({ heading }) => !heading), ...candidates.filter(({ heading }) => heading)].slice(0, 4);
}

// --- Checking a record against the PDF --------------------------------------------------------

function words(text) {
  return evidenceText([text]).trim().split(" ").filter(Boolean);
}

function cjkOnly(text) {
  return String(text || "").replace(/[^㐀-鿿]/g, "");
}

// The share of a title's words (Chinese: its characters' pairs) found on the first pages.
export function titleCoverage(title, haystack) {
  const chinese = cjkOnly(title);
  if (chinese.length >= 4) {
    const page = cjkOnly(haystack);
    const pairs = Array.from({ length: chinese.length - 1 }, (_, index) => chinese.slice(index, index + 2));
    return pairs.filter((pair) => page.includes(pair)).length / pairs.length;
  }
  const needles = words(title).filter((word) => word.length >= 2 || /\d/.test(word));
  if (needles.length === 0) return 0;
  const text = evidenceText([haystack]);
  return needles.filter((word) => text.includes(` ${word} `)).length / needles.length;
}

const SMALL_WORDS = new Set("a an and as at by for from in into is of on or the to with".split(" "));

// The share of a title's words found together, in one stretch of the text about as long as the title:
// 1 when the title stands there as it is (however it is spaced: "P ERSONALITY"). Words scattered
// over the pages say little: a paper on values has all the words of most titles on values.
export function titleTogether(title, haystack) {
  if (cjkOnly(title).length >= 4) return cjkOnly(haystack).includes(cjkOnly(title)) ? 1 : titleCoverage(title, haystack);
  const needles = words(title);
  if (needles.length === 0) return 0;
  const text = evidenceText([haystack]);
  if (text.includes(` ${needles.join(" ")} `)) return 1;
  const solid = needles.join("");
  if (solid.length >= 12 && text.replace(/ /g, "").includes(solid)) return 1;
  if (needles.length < 3) return 0;
  const page = text.trim().split(" ");
  const telling = needles.filter((word) => !SMALL_WORDS.has(word));
  const span = Math.ceil(needles.length * 1.25) + 1;
  // Small words are nearly everywhere, so the telling ones must be there on their own account.
  return Math.min(shareTogether(needles, page, span), telling.length > 0 ? shareTogether(telling, page, span) : 1);
}

// The largest share of `needles` within any `span` consecutive words of `page`.
function shareTogether(needles, page, span) {
  const missing = new Map();
  for (const word of needles) missing.set(word, (missing.get(word) || 0) + 1);
  let hits = 0;
  let best = 0;
  page.forEach((word, index) => {
    if (missing.has(word)) {
      if (missing.get(word) > 0) hits += 1;
      missing.set(word, missing.get(word) - 1);
    }
    const gone = page[index - span];
    if (gone !== undefined && missing.has(gone)) {
      missing.set(gone, missing.get(gone) + 1);
      if (missing.get(gone) > 0) hits -= 1;
    }
    best = Math.max(best, hits);
  });
  return best / needles.length;
}

// The first pages as words for finding people: a byline glues affiliation marks to the names
// ("Ya Doe1,3", Nature and Springer PDFs), so a letter followed by a digit is split there.
function nameText(haystack) {
  return evidenceText([haystack]).replace(/(\p{L})(?=\p{N})/gu, "$1 ");
}

function familyName(name) {
  const text = String(name || "").trim();
  return text.includes(",") ? text.split(",")[0].trim() : /[㐀-鿿]/.test(text) ? text : text.split(/\s+/).pop();
}

// Whether a record ({ title, authors, editors, year }) is the work in the PDF. firstYear: the year
// it was first online, when that is not the record's (lookupIdentifier): its PDF may show either.
// → { fits, confirmed (fits, and an author is there: a record without authors only fits), partly,
//     unreadable, titleScore, authorFound (null without authors), pdfYears, otherYear, notes }
export function checkRecord(record, clues, { firstYear = null } = {}) {
  const haystack = cluesText(clues);
  const title = String(record.title || "");
  const main = title.split(/[:?：？]\s*/)[0];
  const titleScore = Math.max(titleTogether(title, haystack), main.length >= 15 ? titleTogether(main, haystack) : 0);
  const people = [...(record.authors || []), ...(record.editors || [])].slice(0, 3);
  const text = nameText(haystack);
  const compact = haystack.replace(/\s+/g, "");
  const authorFound = people.length === 0 ? null : people.some((person) => {
    const family = familyName(person);
    if (!family) return false;
    if (/[㐀-鿿]/.test(family)) return compact.includes(family.replace(/\s+/g, ""));
    return words(family).every((word) => text.includes(` ${word} `));
  });
  const pageOne = cluesText(clues, 1);
  const pdfYears = Array.from(new Set((pageOne.match(/\b(19[5-9]\d|20\d{2})\b/g) || []).map(Number)));
  const year = Number(record.year) || null;
  const notes = [];
  const near = pdfYears.filter((value) => Math.abs(value - year) <= 1 || value === firstYear);
  const otherYear = Boolean(year) && pdfYears.length > 0 && near.length === 0;
  if (otherYear) {
    notes.push(`The record's year is ${year}, but page 1 shows ${pdfYears.slice(0, 3).join(", ")}.`);
  } else if (year && pdfYears.length > 0 && !pdfYears.includes(year)) {
    notes.push(`The record's year is ${year}; page 1 shows ${near.join(", ")} (online-first and issue years often differ).`);
  }
  // A Chinese title against a PDF whose Chinese can't be extracted (fonts without a character map):
  // nothing to check it against, which is not the same as not matching.
  // (Three readable pages of a Chinese paper hold thousands of characters; an unreadable one
  // shows mostly its English references and Latin-script page furniture.)
  const chinese = cjkOnly(haystack).length;
  const latin = (haystack.match(/[A-Za-z]/g) || []).length;
  const unreadable = cjkOnly(title).length >= 4 && (chinese < 30 || (chinese < 200 && chinese < latin / 2));
  const fits = !unreadable && titleScore >= 0.85 && authorFound !== false;
  const partly = !fits && (unreadable || (titleScore >= 0.6 && authorFound !== false));
  return { fits, confirmed: fits && authorFound === true, partly, unreadable, titleScore, authorFound, pdfYears, otherYear, notes };
}

// Where a value of the form stands against the PDF: true when it is on the first pages (whole
// words, Chinese as characters, a person by family name).
export function inPdf(field, value, haystack) {
  const values = (Array.isArray(value) ? value : [value]).map(String).filter((item) => item.trim());
  if (values.length === 0) return false;
  const person = ["authors", "editors", "translators"].includes(field);
  const text = person ? nameText(haystack) : evidenceText([haystack]);
  const compact = haystack.replace(/\s+/g, "");
  return values.every((item) => {
    const needle = person ? familyName(item) : item;
    if (/[㐀-鿿]/.test(needle)) return compact.includes(needle.replace(/\s+/g, ""));
    const normalized = evidenceText([needle]);
    return normalized.trim() !== "" && text.includes(normalized);
  });
}

// A record's fields → their sources for the editor: "verified" when the PDF has the value too,
// else "record".
export function recordSources(data, clues) {
  const haystack = cluesText(clues);
  const sources = {};
  for (const [field, value] of Object.entries(data)) {
    if (field === "type" || value === "" || value === null || value === undefined || (Array.isArray(value) && value.length === 0)) continue;
    sources[field] = inPdf(field, value, haystack) ? "verified" : "record";
  }
  return sources;
}

// --- Identifying ------------------------------------------------------------------------------

// Whether a work found by searching for a title has that title: one holds the other (a subtitle
// left out, authors in the same type).
function hasTitle(work, title) {
  return titleTogether(work.title, title) >= 0.85 || titleTogether(title, work.title) >= 0.85;
}

function identifierText({ kind, value }) {
  return `${kind === "isbn" ? "ISBN" : "DOI"} ${value}`;
}

// A work as one line for a list of candidates, without the parts its record lacks.
export function candidateText({ authors = [], year, title, container }) {
  const names = authors.slice(0, 3).map((name) => name.split(",")[0]).join(", ") + (authors.length > 3 ? " et al." : "");
  const lead = [names || "No authors listed", year ? `(${year})` : "(no year)"].join(" ");
  return [lead, title, container].filter(Boolean).map((part) => (/[.?!。？！]$/.test(part) ? part : `${part}.`)).join(" ");
}

function isPreprint(data, identifier) {
  return data.type === "preprint" || /^10\.48550\//i.test(identifier?.value || data.doi || "");
}

// clues → { status, data, abstract, source, abstractSource, how, notes, candidates, sources }
// lookup(identifier) and search(query) are lookupIdentifier and searchWorks (with the email bound).
export async function identifyFromClues(clues, { lookup, search }) {
  if (!hasText(clues)) return { status: "no-text", notes: ["This PDF has no text layer (a scan): its text can't be read without OCR."], candidates: [] };
  const notes = [];
  const verified = (result, how, check, identifier = null) => ({
    status: "verified",
    data: result.data,
    abstract: result.abstract || "",
    source: result.source,
    abstractSource: result.abstractSource || "",
    how,
    notes: [...notes, ...check.notes, ...(isPreprint(result.data, identifier) ? ["This is a preprint. If a published version exists, cite that one."] : [])],
    candidates: [],
    sources: recordSources(result.data, clues)
  });

  let partial = null;
  const identifiers = findPdfIdentifiers(clues);
  for (const identifier of identifiers.slice(0, MAX_LOOKUPS)) {
    const result = await lookup(identifier);
    if (!result.ok) continue;
    const check = checkRecord(result.data, clues, result);
    if (check.confirmed) return verified(result, `${identifierText(identifier)} from ${identifier.where}, checked against the PDF's text`, check, identifier);
    if (check.fits || check.partly) partial ||= { result, check, identifier };
    else notes.push(`${identifierText(identifier)} (${identifier.where}) is another work: “${shorten(result.data.title)}”.`);
  }

  const titles = likelyTitles(clues, clues.title);
  const candidates = [];
  for (const { title, heading } of titles.slice(0, 3)) {
    const found = await search(title);
    if (!found.ok) continue;
    for (const work of found.results.slice(0, 6)) {
      if (candidates.some((known) => known.doi && known.doi === work.doi)) continue;
      const check = checkRecord(work, clues);
      if (check.fits || check.partly) candidates.push({ ...work, fits: check.confirmed && hasTitle(work, title), heading, yearOnPage: check.pdfYears.includes(Number(work.year)) });
    }
    if (candidates.some((candidate) => candidate.fits)) break;
  }
  // A reprint (the article again as a book chapter) fits as well: the one whose year page 1 shows
  // comes first.
  const fitting = candidates.filter((candidate) => candidate.fits && candidate.doi)
    .sort((a, b) => Number(b.yearOnPage) - Number(a.yearOnPage));
  // One work fits, or several where all but one are versions of it (a preprint and the article):
  // the first is the best ranked.
  let unfetched = "";
  if (fitting.length >= 1) {
    const [best] = fitting;
    const result = await lookup({ kind: "doi", value: best.doi });
    if (result.ok) {
      const check = checkRecord(result.data, clues, result);
      if (check.confirmed) {
        const answer = verified(result, `found by its title at ${best.sources.join(" and ")}, checked against the PDF's text`, check);
        if (fitting.length > 1) {
          answer.status = "review";
          answer.notes.unshift(`${fitting.length} works fit this PDF; the best match is filled in. Check it's the version you have.`);
          answer.candidates = fitting;
        }
        if (best.heading) {
          answer.status = "review";
          answer.notes.unshift("The title searched for is a heading inside the text, so this can be a work it cites.");
        }
        if (check.otherYear) answer.status = "review";
        return answer;
      }
    } else {
      unfetched = `Found “${shorten(best.title)}”, which fits this PDF, but its record couldn't be fetched: ${result.error || "no answer"}`;
    }
  }
  if (partial) {
    const why = partial.check.unreadable
      ? "the PDF's Chinese text can't be read (its fonts have no character map), so the record couldn't be checked against it"
      : partial.check.fits ? "its title is in the PDF, but the record names no authors to check" : "its title only partly matches the PDF";
    const answer = verified(partial.result, `${identifierText(partial.identifier)} from ${partial.identifier.where}; ${why}`, partial.check, partial.identifier);
    return { ...answer, status: "review" };
  }
  return {
    status: "unidentified",
    notes: [...notes, unfetched ? unfetched : titles.length ? `Searched Crossref and OpenAlex for “${shorten(titles[0].title)}”: nothing fit the PDF.` : "No DOI or title could be read from the PDF."],
    candidates: candidates.filter((candidate) => candidate.doi),
    guessedTitle: titles[0]?.title || ""
  };
}

function shorten(text, limit = 80) {
  const value = String(text || "");
  return value.length > limit ? `${value.slice(0, limit)}…` : value;
}

// SHA-256 of a file's bytes, as hex: the same file is the same PDF whatever it is called.
export async function sha256(data) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The library entry whose PDF is byte for byte this file, or null. Only PDFs of the same size are
// read and hashed. readBinary(file) → ArrayBuffer.
export async function findSamePdf(data, hash, entries, readBinary) {
  for (const entry of entries) {
    if (!entry.pdf || entry.pdf.stat?.size !== data.byteLength) continue;
    try {
      if (await sha256(await readBinary(entry.pdf)) === hash) return entry;
    } catch {
      // An unreadable PDF is not this one.
    }
  }
  return null;
}
