// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { positionAt, readingState, scrollTopFor } from "../src/literature/pdfPosition.js";

// Three pages 1000 px high with 10 px gaps, laid out at one zoom; then the same at twice the size.
const boxes = (height, gap = 10) => [1, 2, 3].map((number) => ({ number, top: (number - 1) * (height + gap), height }));

test("the position is a page and a fraction of it", () => {
  assert.deepEqual(positionAt(boxes(1000), 0), { page: 1, offset: 0 });
  assert.deepEqual(positionAt(boxes(1000), 1010 + 250), { page: 2, offset: 0.25 });
  assert.deepEqual(positionAt(boxes(1000), 1005), { page: 2, offset: 0 }, "in the gap: the next page's top");
  assert.equal(positionAt(boxes(1000), 5000), null, "past the last page");
  assert.equal(positionAt([], 0), null);
});

test("a position survives a change of page size (zoom or width)", () => {
  const position = positionAt(boxes(1000), 2020 + 400);
  assert.deepEqual(position, { page: 3, offset: 0.4 });
  assert.equal(scrollTopFor(boxes(2000), position), 2 * 2010 + 800);
  assert.deepEqual(positionAt(boxes(2000), scrollTopFor(boxes(2000), position)), position);
});

test("hidden pages (0 high, display: none) give no position instead of the first page", () => {
  const hidden = [1, 2, 3].map((number) => ({ number, top: 0, height: 0 }));
  assert.equal(positionAt(hidden, 12000), null);
});

test("scrolling to a page that isn't there does nothing", () => {
  assert.equal(scrollTopFor(boxes(1000), { page: 9, offset: 0.5 }), null);
  assert.equal(scrollTopFor(boxes(1000), null), null);
});

test("the saved reading state is checked", () => {
  assert.deepEqual(readingState({ scroll: { page: 7, offset: 0.3 }, zoom: 1.5 }), { position: { page: 7, offset: 0.3 }, zoom: 1.5 });
  assert.deepEqual(readingState({ scroll: { page: 2, offset: 4 }, zoom: 99 }), { position: { page: 2, offset: 1 }, zoom: 5 }, "clamped");
  assert.deepEqual(readingState({ scroll: { page: 0, offset: 0 }, zoom: null }), { position: null, zoom: null }, "fit width");
  assert.deepEqual(readingState({ scroll: { page: "x" }, zoom: "2" }), { position: null, zoom: null });
  assert.deepEqual(readingState({ file: "Papers/sample.pdf" }), { position: null, zoom: null }, "a state from before this change");
  assert.deepEqual(readingState(null), { position: null, zoom: null });
});
