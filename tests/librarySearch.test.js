// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { filterLiteratureEntries, readLiteratureEntry } from "../src/literature/entries.js";
import { markedSnippet, searchLibrary, searchesText, searchesTextIn } from "../src/literature/librarySearch.js";
import { FIXTURE_ITEMS, fixtureVault } from "./helpers.js";

const { files } = fixtureVault(FIXTURE_ITEMS, "ReadCiteAgents/References/Items");
const entries = files.map((file) => readLiteratureEntry(file, file.frontmatter));
const pathOf = (key) => entries.find((entry) => entry.citekey === key).file.path;

// Made-up texts: one abstract mentions the measure, one full text does, on page 2.
const texts = new Map([
  ["sagiv2022", { abstract: "We report the CCR, a made-up ratio of values, in three samples.", body: "" }],
  ["schwartz2012", { abstract: "Values theory.", body: "<!-- page 1 -->\n\nIntroduction to values.\n\n<!-- page 2 -->\n\nThe CCR was higher in the second sample, and the CCR held over time.\n\nAccrual of evidence followed." }],
  ["lin2023", { abstract: "", body: "<!-- page 1 -->\n\n慢行通勤与情绪。" }]
]);

test("metadata terms match at the start of words, digits at the start of numbers", () => {
  assert.deepEqual(filterLiteratureEntries(entries, "schw 2022").map((entry) => entry.citekey), ["sagiv2022"]);
  assert.deepEqual(filterLiteratureEntries(entries, "chwartz").length, 0, "not inside a word");
  assert.deepEqual(filterLiteratureEntries(entries, "2022").map((entry) => entry.citekey), ["sagiv2022"], "the year, and inside the citekey");
  assert.deepEqual(filterLiteratureEntries(entries, "通勤").map((entry) => entry.citekey), ["lin2023"], "Chinese matches anywhere");
});

test("the search finds references by metadata, then abstract, then full text", () => {
  const found = searchLibrary(entries, "CCR", texts);
  assert.equal(found.get(pathOf("sagiv2022")).where, "abstract");
  const full = found.get(pathOf("schwartz2012"));
  assert.equal(full.where, "fulltext");
  assert.equal(full.page, 2);
  assert.equal(full.paragraphs, 1);
  assert.match(full.snippet, /The CCR was higher/);
  assert.equal(found.has(pathOf("lin2023")), false, "\"Accrual\" is not CCR");
  assert.equal(searchLibrary(entries, "values", texts).get(pathOf("sagiv2022")).where, "metadata", "a title match comes first");
  assert.equal(searchLibrary(entries, "情绪", texts).get(pathOf("lin2023")).where, "fulltext");
});

test("the citation scope searches the details only, not the texts", () => {
  assert.equal(searchLibrary(entries, "CCR", texts, "citation").size, 0, "only abstracts and full texts mention it");
  const found = searchLibrary(entries, "values", texts, "citation");
  assert.equal(found.get(pathOf("sagiv2022")).where, "metadata");
  assert.equal(found.has(pathOf("schwartz2012")), searchLibrary(entries, "values", new Map()).has(pathOf("schwartz2012")), "as without texts");
  assert.equal(searchLibrary(entries, "情绪", texts, "citation").has(pathOf("lin2023")), false);
  assert.equal(searchesTextIn("citation", "values"), false);
  assert.equal(searchesTextIn("all", "values"), true);
});

test("the words of a text search must be in one paragraph", () => {
  assert.equal(searchLibrary(entries, "ccr sample", texts).get(pathOf("schwartz2012")).where, "fulltext", "samples → sample");
  assert.equal(searchLibrary(entries, "ccr introduction", texts).has(pathOf("schwartz2012")), false);
});

test("short queries search only the metadata", () => {
  assert.equal(searchesText("cc"), false);
  assert.equal(searchesText("ccr"), true);
  assert.equal(searchesText("慢行"), true);
  assert.equal(searchLibrary(entries, "cc", texts).size, 0, "the CCR in the texts is not looked for");
});

test("the snippet marks what matched", () => {
  assert.deepEqual(markedSnippet("The CCR held; ccrs too.", "ccr"), [
    { text: "The ", mark: false }, { text: "CCR", mark: true }, { text: " held; ", mark: false }, { text: "ccrs", mark: true }, { text: " too.", mark: false }
  ]);
});
