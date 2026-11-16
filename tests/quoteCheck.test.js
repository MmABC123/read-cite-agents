// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkQuote, citedPages, quoteIndex } from "../src/literature/quoteCheck.js";

const paper = [
  "<!-- page 1 -->",
  "# Values and well-being",
  "",
  "<!-- page 2 -->",
  "Personal **values** predict well-being across 32 countries, as shown in Table 1.",
  "",
  "<!-- page 3 -->",
  "The effect was strongest for *openness to change* (r = .21).",
  "",
  "<!-- page 7 -->",
  "Self-transcendence values were unrelated to life satisfaction in older adults."
].join("\n");

test("quoteIndex keeps letters and digits and where each page starts", () => {
  const index = quoteIndex("<!-- page 4 -->\nA, b-c!\n<!-- page 5 -->\nD 1");
  assert.equal(index.letters, "abcd1", "page markers aren't text");
  assert.deepEqual(index.pages, [{ page: 4, at: 0 }, { page: 5, at: 3 }]);
});

test("a quote on the cited page, or one page away, is found", () => {
  const index = quoteIndex(paper);
  assert.deepEqual(checkQuote(index, "values predict well-being across 32 countries", 2), { status: "found" });
  assert.deepEqual(checkQuote(index, "Values predict wellbeing — across 32 countries", 3), { status: "found" }, "punctuation and one page off don't count");
  assert.deepEqual(checkQuote(index, "strongest for openness to change", 2, 3), { status: "found" }, "within a page range");
  assert.deepEqual(checkQuote(index, "values predict well-being across 32 countries"), { status: "found" }, "no page cited");
});

test("a quote changed by a word is found; one mostly made up is not", () => {
  const index = quoteIndex(paper);
  assert.deepEqual(checkQuote(index, "personal values strongly predict well-being across 32 countries", 2), { status: "found" });
  assert.deepEqual(checkQuote(index, "values predict happiness in every culture studied so far", 2), { status: "missing" });
  assert.deepEqual(checkQuote(index, "nothing like this is in the paper", 2), { status: "missing" });
});

test("a quote found only on a page further away is moved there", () => {
  const index = quoteIndex(paper);
  assert.deepEqual(checkQuote(index, "unrelated to life satisfaction in older adults", 2), { status: "moved", page: 7 });
});

test("text without page markers is only checked for the quote", () => {
  const index = quoteIndex("From a Word file: openness to change mattered most.");
  assert.deepEqual(checkQuote(index, "openness to change mattered most", 9), { status: "found" });
  assert.equal(checkQuote(index, " … ", 9), null, "nothing to check");
});

test("citedPages reads the pages from a citation's label", () => {
  assert.deepEqual(citedPages("sagiv2022, p. 12"), [12, null]);
  assert.deepEqual(citedPages("pp. 12–13"), [12, 13]);
  assert.deepEqual(citedPages("Lecture notes"), [null, null]);
});
