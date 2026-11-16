// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPageIndex, findInPage, findQuote, normalizeQuery } from "../src/literature/pdfSearch.js";

const find = (items, query) => findInPage(buildPageIndex(items), normalizeQuery(query));

test("matches ignore case and map back to text-layer items", () => {
  const items = [{ str: "Basic Human " }, { str: "Values", hasEOL: true }, { str: "values matter" }];
  assert.deepEqual(find(items, "VALUES"), [
    { start: { item: 1, offset: 0 }, end: { item: 1, offset: 6 } },
    { start: { item: 2, offset: 0 }, end: { item: 2, offset: 6 } }
  ]);
  assert.deepEqual(find(items, "human values"), [{ start: { item: 0, offset: 6 }, end: { item: 1, offset: 6 } }], "across items");
  assert.deepEqual(find(items, "values  values"), [{ start: { item: 1, offset: 0 }, end: { item: 2, offset: 6 } }], "across a line break");
  assert.deepEqual(find(items, ""), []);
});

test("line breaks: hyphenated words rejoin, CJK lines join without a space", () => {
  const english = [{ str: "self-deter-", hasEOL: true }, { str: "mination theory" }];
  assert.deepEqual(find(english, "self-determination"), [{ start: { item: 0, offset: 0 }, end: { item: 1, offset: 8 } }]);
  const chinese = [{ str: "价值观与文", hasEOL: true }, { str: "化差异" }];
  assert.deepEqual(find(chinese, "文化"), [{ start: { item: 0, offset: 4 }, end: { item: 1, offset: 1 } }]);
  const mixed = [{ str: "the", hasEOL: true }, { str: "value" }];
  assert.equal(find(mixed, "thevalue").length, 0, "English words on two lines stay apart");
});

test("ligatures and full-width forms match their plain spelling", () => {
  assert.deepEqual(find([{ str: "eﬃcient ｄａｔａ" }], "efficient data"), [{ start: { item: 0, offset: 0 }, end: { item: 0, offset: 12 } }], "offsets count the source characters");
});

test("overlapping occurrences are counted once each, left to right", () => {
  assert.equal(find([{ str: "aaaa" }], "aa").length, 2);
});

test("a quoted passage is found despite Markdown marks, punctuation and line breaks", () => {
  const items = [{ str: "Personal values predict well-", hasEOL: true }, { str: "being across 32 coun-", hasEOL: true }, { str: "tries (Sagiv, 2022)." }];
  const index = buildPageIndex(items);
  assert.deepEqual(findQuote(index, "values predict *well-being* across 32 countries"), { start: { item: 0, offset: 9 }, end: { item: 2, offset: 5 } });
  assert.deepEqual(findQuote(index, "values predict wellbeing across 33 countries"), { start: { item: 0, offset: 9 }, end: { item: 1, offset: 12 } }, "the longest run of words that is there");
  assert.equal(findQuote(index, "nothing like this is on the page"), null);
  assert.equal(findQuote(index, "across 99 regions of the world"), null, "a short run alone is not enough");
  const chinese = buildPageIndex([{ str: "个人价值观可以预测幸福感，", hasEOL: true }, { str: "这一结果在32个国家中成立。" }]);
  assert.deepEqual(findQuote(chinese, "价值观可以预测幸福感，这一结果在32个国家中成立"), { start: { item: 0, offset: 2 }, end: { item: 1, offset: 13 } });
});
