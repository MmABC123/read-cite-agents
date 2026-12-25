// Sample data: the papers, people and DOIs here are made up (see tests/README.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateText, checkRecord, findPdfIdentifiers, hasText, identifyFromClues, inPdf, readPdfClues, recordSources, textLines, titleCandidates, titleTogether } from "../src/literature/pdfIdentify.js";

const line = (text, size = 10) => ({ text, size });
const cluesTextOf = (clues) => clues.pages.flatMap((page) => page.lines.map((entry) => entry.text)).join("\n");
const BODY = line("Participants completed questionnaires about their routines, their goals and the values they hold most dear, and reported on their daily activities every evening for two weeks.", 9);
const ARTICLE = {
  title: "",
  metadata: [],
  pages: [{
    lines: [
      line("Journal of Imaginary Psychology, 2021, Vol. 12, No. 3, 201–219", 8),
      line("https://doi.org/10.5555/jip.2021.0042", 8),
      line("How Daily Routines Shape", 18),
      line("Value Priorities Over Time", 18),
      line("Jane Doe and Wei Zhang", 11),
      line("University of Nowhere", 9),
      line("Abstract", 10),
      line("We followed 300 adults for two years and found that routines predict later values (Smith, 2019; doi:10.5555/cited.2019.7).", 9),
      BODY
    ]
  }]
};
const RECORD = { type: "article-journal", title: "How daily routines shape value priorities over time", authors: ["Doe, Jane", "Zhang, Wei"], year: 2021, "container-title": "Journal of Imaginary Psychology", volume: "12", issue: "3", pages: "201-219", doi: "10.5555/jip.2021.0042" };
const CITED = { type: "article-journal", title: "Something else entirely about memory", authors: ["Smith, Alan"], year: 2019, doi: "10.5555/cited.2019.7" };

test("PDF.js text items become lines with their font size", () => {
  const item = (str, y, size, hasEOL = false) => ({ str, transform: [size, 0, 0, size, 50, y], height: size, hasEOL });
  const lines = textLines([item("How Daily ", 700, 18), item("Routines", 700, 18, true), item("Jane Doe", 670, 11)]);
  assert.deepEqual(lines, [{ text: "How Daily Routines", size: 18 }, { text: "Jane Doe", size: 11 }]);
});

test("identifiers: DOIs from the metadata and the first pages, arXiv ids and printed ISBNs only", () => {
  const found = findPdfIdentifiers({ metadata: ["doi:10.5555/meta.1"], pages: [...ARTICLE.pages, { lines: [line("arXiv:2101.01234v2 [cs.CL]"), line("ISBN 978-0-306-40615-7"), line("Call 0306406152 for details")] }] });
  assert.deepEqual(found.map(({ kind, value }) => `${kind}:${value}`), [
    "doi:10.5555/meta.1",
    "doi:10.5555/jip.2021.0042",
    "doi:10.5555/cited.2019.7",
    "doi:10.48550/arXiv.2101.01234",
    "isbn:9780306406157"
  ]);
});

test("the largest type on the first page is the title, its lines joined", () => {
  assert.equal(titleCandidates(ARTICLE)[0], "How Daily Routines Shape Value Priorities Over Time");
  assert.deepEqual(titleCandidates({ pages: [{ lines: [line("Microsoft Word - draft.docx", 20)] }] }, "Microsoft Word - draft.docx"), []);
});

test("a record fits when its title and an author are in the PDF", () => {
  const check = checkRecord(RECORD, ARTICLE);
  assert.ok(check.fits);
  assert.equal(check.authorFound, true);
  assert.deepEqual(check.notes, []);
  assert.ok(!checkRecord(CITED, ARTICLE).fits, "a cited paper's DOI on page 1 is not this paper");
  assert.ok(!checkRecord({ ...RECORD, authors: ["Brown, Kim"] }, ARTICLE).fits, "the right title by other authors is another work");
  assert.match(checkRecord({ ...RECORD, year: 2015 }, ARTICLE).notes[0], /page 1 shows 2021/);
  assert.match(checkRecord({ ...RECORD, year: 2020 }, ARTICLE).notes[0], /online-first/);
  const later = { ...RECORD, year: 2023 };
  assert.ok(checkRecord(later, ARTICLE).otherYear);
  const early = checkRecord(later, ARTICLE, { firstYear: 2021 });
  assert.ok(!early.otherYear, "a PDF from before the issue shows the online-first year");
  assert.match(early.notes[0], /page 1 shows 2021 \(online-first/);
});

test("affiliation marks glued to names don't hide the authors", () => {
  const clues = { metadata: [], pages: [{ lines: [line("How Daily Routines Shape Value Priorities Over Time", 18), line("Jane Doe1,3, Wei Zhang2 & Ana Ruiz3*", 11), BODY] }] };
  assert.ok(checkRecord(RECORD, clues).fits);
  assert.ok(inPdf("authors", ["Doe, Jane", "Zhang, Wei"], cluesTextOf(clues)));
  assert.ok(!checkRecord({ ...RECORD, authors: ["Brown, Kim"] }, clues).fits);
});

test("Chinese titles and names are matched as characters", () => {
  const body = line("我们追踪了三百名成年人两年时间，发现日常作息能够预测之后的价值观变化，并讨论了其中的机制与意义。", 9);
  const clues = { metadata: [], pages: [{ lines: [line("日常作息如何塑造价值观的变化", 16), line("林晓雨 李明", 10), body] }] };
  assert.ok(checkRecord({ title: "日常作息如何塑造价值观的变化", authors: ["林晓雨", "李明"], year: 2022 }, clues).fits);
  assert.ok(!checkRecord({ title: "社会比较与幸福感", authors: ["林晓雨"] }, clues).fits);
  // CNKI PDFs whose Chinese can't be extracted: unchecked, not "another work".
  const unreadable = checkRecord({ title: "日常作息如何塑造价值观的变化", authors: ["林晓雨"] }, { metadata: [], pages: [{ lines: [line("Journal of Somewhere Vol.46 No.1 DOI:10.5555/x"), BODY] }] });
  assert.ok(!unreadable.fits && unreadable.partly && unreadable.unreadable);
});

test("each field is marked by whether the PDF has it too", () => {
  const sources = recordSources(RECORD, ARTICLE);
  assert.equal(sources.title, "verified");
  assert.equal(sources.authors, "verified");
  assert.equal(sources.volume, "verified");
  assert.equal(sources.pages, "verified");
  assert.equal(sources.type, undefined);
  assert.ok(!inPdf("container-title", "Journal of Real Psychology", "Journal of Imaginary Psychology"));
});

const fakeLookup = (records) => async ({ value }) => {
  const data = records[value.toLowerCase()];
  return data ? { ok: true, data, abstract: "", source: "doi.org" } : { ok: false, error: "Not found" };
};

test("a DOI that belongs to another work is skipped; the one that fits is verified", async () => {
  const clues = { ...ARTICLE, pages: [{ lines: [line("doi:10.5555/cited.2019.7", 8), ...ARTICLE.pages[0].lines.slice(2), line("10.5555/jip.2021.0042", 8)] }] };
  const result = await identifyFromClues(clues, {
    lookup: fakeLookup({ "10.5555/cited.2019.7": CITED, "10.5555/jip.2021.0042": RECORD }),
    search: async () => ({ ok: true, results: [] })
  });
  assert.equal(result.status, "verified");
  assert.equal(result.data.doi, "10.5555/jip.2021.0042");
  assert.match(result.notes[0], /10\.5555\/cited\.2019\.7 \(page 1\) is another work/);
  assert.equal(result.sources.title, "verified");
});

test("without a DOI the title is searched, and a result is kept only if it fits", async () => {
  const clues = { ...ARTICLE, pages: [{ lines: ARTICLE.pages[0].lines.filter((entry) => !/doi/.test(entry.text)) }] };
  const queries = [];
  const result = await identifyFromClues(clues, {
    lookup: fakeLookup({ "10.5555/jip.2021.0042": RECORD }),
    search: async (query) => {
      queries.push(query);
      return { ok: true, results: [
        { doi: "10.5555/other", title: "Daily routines in older adults", authors: ["Doe, John"], year: 2021, sources: ["Crossref"] },
        { doi: "10.5555/jip.2021.0042", title: RECORD.title, authors: RECORD.authors, year: 2021, sources: ["Crossref", "OpenAlex"] }
      ] };
    }
  });
  assert.equal(queries[0], "How Daily Routines Shape Value Priorities Over Time");
  assert.equal(result.status, "verified");
  assert.match(result.how, /found by its title/);
});

test("nothing fitting leaves it unidentified; a scan has no text", async () => {
  const none = await identifyFromClues({ ...ARTICLE, pages: [{ lines: [...ARTICLE.pages[0].lines.slice(2, 5), BODY] }] }, {
    lookup: fakeLookup({}),
    search: async () => ({ ok: true, results: [] })
  });
  assert.equal(none.status, "unidentified");
  assert.equal(none.guessedTitle, "How Daily Routines Shape Value Priorities Over Time");
  const scan = await identifyFromClues({ metadata: [], pages: [{ lines: [line("at SOME UNIV LIBRARIES on February 17, 2015 journals.example.com Downloaded from", 5), line("from the Example Collections. All Rights Reserved.", 7)] }] }, { lookup: fakeLookup({}), search: async () => ({ ok: true, results: [] }) });
  assert.equal(scan.status, "no-text");
});

// A first page with the DOI in the top right corner, beside the title, and a section heading below.
const at = (str, x, y, size, width = str.length * size * 0.5) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, hasEOL: false });
const CORNER_ITEMS = [
  at("Journal of Imaginary Psychology 00:00, Month 2021", 440, 700, 6.5),
  at("DOI: 10.5555/jip.2021.0042", 440, 680, 7),
  at("How Daily Routines Shape", 54, 678, 18),
  at("Value Priorities Over Time", 54, 658, 18),
  at("Jane Doe and Wei Zhang", 54, 620, 12),
  ...Array.from({ length: 8 }, (_, index) => at("Numerous studies followed the values people hold and the structure of their days across many years", 54, 560 - index * 12, 10)),
  at("Values and Their Structure", 54, 440, 12),
  at("Values convey broad goals (Smith, 1973).", 54, 420, 10)
];
const CORNER = { title: "How Daily Routines Shape Value Priorities Over Time", metadata: [], pages: [{ lines: textLines(CORNER_ITEMS) }] };

test("text beside the title is a line of its own, so its DOI and the title stay whole", () => {
  assert.deepEqual(CORNER.pages[0].lines.slice(1, 4).map(({ text }) => text), ["DOI: 10.5555/jip.2021.0042", "How Daily Routines Shape", "Value Priorities Over Time"]);
  assert.deepEqual(findPdfIdentifiers(CORNER).map(({ value }) => value), ["10.5555/jip.2021.0042"]);
  assert.equal(textLines([at("Ordinary words", 54, 700, 10, 70), at("go on", 127, 700, 10, 25)]).length, 1);
});

test("the metadata's title comes first when the pages show it, a heading inside the text last", () => {
  const titles = titleCandidates(CORNER, CORNER.title);
  assert.equal(titles[0], CORNER.title);
  assert.ok(titles.indexOf("Values and Their Structure") > 0);
  assert.notEqual(titleCandidates(CORNER, "Some Template Name")[0], "Some Template Name");
});

test("a title's words must stand together", () => {
  const text = "The values people hold differ. Their personal goals have a structure of their own.";
  assert.ok(titleTogether("Personal values: Values and their structure", text) < 0.6);
  assert.equal(titleTogether("Birds of a feather", "B IRDS OF A F EATHER: Homophily"), 1);
  assert.ok(titleTogether("Universals in the content and structure of values", "the content and structure of the values in this study") < 0.85);
  assert.equal(titleTogether("Emotion", "Emotional lives"), 0);
});

test("a work that only shares the topic is not taken for the PDF, nor confirmed without authors", async () => {
  const book = { doi: "10.5555/book", title: "Personal Values: Values and Their Structure", authors: [], year: 2025, sources: ["Crossref"] };
  const cited = { doi: "10.5555/heading", title: "Values and Their Structure", authors: ["Smith, Alan"], year: 1973, sources: ["Crossref"] };
  const noDoi = { ...CORNER, title: "", pages: [{ lines: CORNER.pages[0].lines.filter(({ text }) => !/^DOI/.test(text)) }] };
  const search = (results) => async () => ({ ok: true, results });
  assert.equal((await identifyFromClues(noDoi, { lookup: fakeLookup({ [book.doi]: book }), search: search([book]) })).status, "unidentified");
  const heading = await identifyFromClues(noDoi, { lookup: fakeLookup({ [cited.doi]: cited }), search: async (query) => ({ ok: true, results: query === cited.title ? [cited] : [] }) });
  assert.equal(heading.status, "review");
  assert.match(heading.notes[0], /heading inside the text/);
  const anonymous = await identifyFromClues(CORNER, { lookup: fakeLookup({ "10.5555/jip.2021.0042": { ...RECORD, authors: [] } }), search: search([]) });
  assert.equal(anonymous.status, "review");
  assert.match(anonymous.how, /names no authors/);
});

test("a work found by its title needs a look when page 1 shows other years", async () => {
  const old = { ...RECORD, year: 2009 };
  const noDoi = { ...CORNER, pages: [{ lines: CORNER.pages[0].lines.filter(({ text }) => !/^DOI/.test(text)) }] };
  const result = await identifyFromClues(noDoi, { lookup: fakeLookup({ [RECORD.doi]: old }), search: async () => ({ ok: true, results: [{ ...old, sources: ["OpenAlex"] }] }) });
  assert.equal(result.status, "review");
  assert.match(result.notes[0], /page 1 shows 2021/);
});

test("a download stamp repeated on every page is not text of the PDF's own", () => {
  const stamp = { lines: [line("at SOME STATE UNIV LIBRARIES on February 17, 2015", 5), line("journals.example.com", 5), line("Downloaded from", 5)] };
  assert.ok(!hasText({ metadata: [], pages: [stamp, stamp, stamp, stamp] }));
});

test("PDF.js gets the files Obsidian ships for it: Chinese PDFs need the character maps", async () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { value: { href: "app://obsidian.md/index.html" }, configurable: true });
  try {
    let options;
    const doc = { numPages: 0, getMetadata: async () => ({}) };
    await readPdfClues({ getDocument: (given) => { options = given; return { promise: Promise.resolve(doc), destroy() {} }; } }, new ArrayBuffer(4));
    assert.equal(options.cMapUrl, "app://obsidian.md/lib/pdfjs/cmaps/");
    assert.equal(options.cMapPacked, true);
    assert.equal(options.standardFontDataUrl, "app://obsidian.md/lib/pdfjs/standard_fonts/");
    assert.equal(options.wasmUrl, "app://obsidian.md/lib/pdfjs/wasm/");
  } finally {
    if (had) Object.defineProperty(globalThis, "location", had);
    else delete globalThis.location;
  }
});

test("a candidate is listed without the parts its record lacks", () => {
  assert.equal(candidateText({ authors: [], year: "", title: "Examining Values", container: "Values and Culture" }), "No authors listed (no year). Examining Values. Values and Culture.");
  assert.equal(candidateText({ authors: ["Doe, Jane", "Zhang, Wei"], year: 2021, title: "Do routines matter?", container: "" }), "Doe, Zhang (2021). Do routines matter?");
});

test("a work that fits but whose record can't be fetched is offered, not reported as missing", async () => {
  const noDoi = { ...CORNER, pages: [{ lines: CORNER.pages[0].lines.filter(({ text }) => !/^DOI/.test(text)) }] };
  const result = await identifyFromClues(noDoi, { lookup: async () => ({ ok: false, error: "Too many requests." }), search: async () => ({ ok: true, results: [{ ...RECORD, sources: ["OpenAlex"] }] }) });
  assert.equal(result.status, "unidentified");
  assert.match(result.notes[0], /fits this PDF, but its record couldn't be fetched: Too many requests/);
  assert.equal(result.candidates.length, 1);
});
