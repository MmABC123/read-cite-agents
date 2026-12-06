// Sample data: the papers, people and DOIs here are made up (see tests/README.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRecord, findPdfIdentifiers, identifyFromClues, inPdf, recordSources, textLines, titleCandidates } from "../src/literature/pdfIdentify.js";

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
