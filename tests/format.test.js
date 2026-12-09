// Sample data: made-up text and dates. Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeEntities, fileStamp, localDate, localDateTime, localMinute } from "../src/format.js";

test("entities are decoded in one pass: named, decimal and hex; unknown ones are kept", () => {
  assert.equal(decodeEntities("Smith &amp; Lee: &lt;i&gt;Values&lt;/i&gt; &#8220;change&#x201D; it&#39;s"), "Smith & Lee: <i>Values</i> “change” it's");
  assert.equal(decodeEntities("a&nbsp;b"), "a b");
  assert.equal(decodeEntities("&amp;lt;"), "&lt;");
  assert.equal(decodeEntities("&bogus; &#xFFFFFFF;"), "&bogus; &#xFFFFFFF;");
  assert.equal(decodeEntities(null), "");
});

test("dates are written in local time, not UTC", () => {
  // 07:05 local on 9 December is still 8 December in UTC east of Greenwich.
  const early = new Date(2026, 11, 9, 7, 5, 3);
  assert.equal(localDate(early), "2026-12-09");
  assert.equal(localMinute(early), "2026-12-09 07:05");
  assert.equal(localDateTime(early), "2026-12-09T07:05:03");
  assert.equal(fileStamp(early), "2026-12-09 0705");
});
