// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSection } from "../src/agent/researchAgent.js";
import { PROFILE_SCHEMA, buildProfilePrompt } from "../src/literature/searchProfile.js";
import {
  applyHeadingLevels, headingLevels, headingList, markTidied, removePageFurniture, restoreHyphens, retidy, sameText, splitNote,
  tidiedDate, tidyByRules, transferHeadingLevels
} from "../src/literature/tidyFulltext.js";

test("hyphens lost at line ends come back where the paper writes them, letters and case untouched", () => {
  const text = "Mean-level change. Meanlevel and meanlevel shifts; mean-level again. Self-direction once, selfdirection twice, selfdirection. Co-op and coop. See www.meanlevel.org and /meanlevel.";
  const { body, count } = restoreHyphens(text);
  assert.equal(count, 2);
  assert.ok(body.includes("Mean-level and mean-level shifts"));
  assert.ok(body.includes("selfdirection twice"), "written joined more often than hyphenated: left alone");
  assert.ok(body.includes("and coop."), "too short to judge");
  assert.ok(body.includes("www.meanlevel.org and /meanlevel."), "addresses and paths are left alone");
});

const page = (n, lines) => [`<!-- page ${n} -->`, "", ...lines, ""].join("\n");

test("page numbers and running heads are taken out; headings, tables and one-off lines stay", () => {
  const body = [
    page(1, ["## Title", "", "First page text.", "", "Vol:.(1234567890)", "", "1"]),
    page(2, ["Vol:.(1234567890)", "", "Text on page two.", "", "| a | b |", "", "2"]),
    page(3, ["## Method", "", "Text on page three.", "", "Vol:.(1234567890)", "", "3"]),
    page(4, ["Text on page four with Slope of GSI.", "", "Slope of GSI", "", "4"])
  ].join("\n").repeat(1);
  const { body: kept, removed } = removePageFurniture(`${body}\n${"Long text. ".repeat(200)}`);
  assert.deepEqual(removed, ["Vol:.(1234567890)", "1", "Vol:.(1234567890)", "2", "Vol:.(1234567890)", "3", "4"]);
  for (const stays of ["## Title", "## Method", "| a | b |", "Slope of GSI", "<!-- page 4 -->"]) assert.ok(kept.includes(stays), stays);
  assert.deepEqual(removePageFurniture(page(1, ["1"])).removed, [], "too few pages to tell");
});

test("headings get the levels given, 0 makes plain text, and the words are checked", () => {
  const body = [page(1, ["## A Paper", "", "## Jane Doe", "", "## Study 1", "", "## Method", "", "Text."]), page(2, ["## Study 2", "", "## Method", "", "More text."])].join("\n");
  const list = headingList(body);
  assert.deepEqual(list.map(({ n, text, page: p }) => [n, text, p]), [[1, "A Paper", 1], [2, "Jane Doe", 1], [3, "Study 1", 1], [4, "Method", 1], [5, "Study 2", 2], [6, "Method", 2]]);
  const tidied = applyHeadingLevels(body, [1, 0, 2, 3, 2, 3]);
  assert.ok(tidied.includes("# A Paper\n\nJane Doe\n\n## Study 1\n\n### Method"));
  assert.ok(sameText(body, tidied));
  assert.ok(!sameText(body, tidied.replace("More text.", "Other text.")));
  assert.deepEqual(headingLevels(list, [{ n: 1, level: 1 }, { n: 2, level: 0 }, { n: 3, level: 2 }, { n: 4, level: 3 }, { n: 5, level: 2 }, { n: 6, level: 3 }]), [1, 0, 2, 3, 2, 3]);
  assert.deepEqual(headingLevels(list, [{ n: 1, level: 1 }, { n: 9, level: 2 }, { n: 4, level: null }, { n: 6, level: 3 }, { n: 3, level: 2 }]), [1, 2, 2, 2, 2, 3], "unusable items are skipped");
  assert.equal(headingLevels(list, [{ n: 1, level: 1 }, { n: 2, level: 0 }]), null, "too few to trust");
  assert.equal(applyHeadingLevels(body, [1, 2]), null, "levels that don't fit are not used");
  assert.equal(applyHeadingLevels(body, [1, 0, 2, 3, 2, "3"]), null);
  assert.equal(readSection(tidied, "study 2 > method").text, "<!-- page 2 -->\n### Method\n\nMore text.");
  assert.ok(readSection(tidied, "Study 1").text.includes("### Method\n\nText."), "a section runs to the next heading of its level");
  assert.equal(readSection(tidied, "Study 1 > Study 2"), null);

  const reconverted = body.replace("Text.", "Text, read again.");
  const transferred = transferHeadingLevels(tidied, reconverted);
  assert.ok(transferred.includes("# A Paper\n\nJane Doe\n\n## Study 1\n\n### Method\n\nText, read again."));
  assert.ok(transferred.includes("## Study 2\n\n### Method"));
});

test("a tidied full text says so, and is tidied the same way when converted again", () => {
  const head = '---\ncitekey: "x"\npages: 3\n---\n%% Full text of x. %%\n\n';
  const body = [page(1, ["## A Paper", "", "Mean-level text.", "", "1"]), page(2, ["## Study 1", "", "Meanlevel text.", "", "2"]), page(3, ["## Method", "", "More.", "", "3"])].join("\n");
  const split = splitNote(head + body);
  assert.ok(split.head.endsWith("%% Full text of x. %%\n") && split.head + split.body === head + body);
  const tidy = tidyByRules(body);
  assert.equal(tidy.hyphens, 1);
  assert.deepEqual(tidy.removed, ["1", "2", "3"]);
  const tidiedNote = markTidied(head, "2026-11-14") + applyHeadingLevels(tidy.body, [1, 2, 3]);
  assert.equal(tidiedDate(tidiedNote), "2026-11-14");
  assert.equal(tidiedDate(head + body), "");
  assert.equal(tidiedDate(markTidied(markTidied(head, "2026-01-01"), "2026-11-14") + body), "2026-11-14");
  const again = retidy(tidiedNote, body);
  assert.ok(again.includes("# A Paper") && again.includes("### Method") && again.includes("Mean-level text.\n\n<!-- page 2 -->"));
});

test("the profile asks for the headings' levels", () => {
  assert.ok(PROFILE_SCHEMA.required.includes("headings"));
  const fulltext = page(1, ["## A Paper", "", "## Method", "", "Text."]);
  const prompt = buildProfilePrompt({ entry: { citekey: "x", title: "A Paper" }, fulltext, headings: headingList(fulltext) });
  assert.ok(prompt.includes("all 2 of them"));
  assert.ok(prompt.includes("## Headings\nH1 (p. 1): A Paper\nH2 (p. 1): Method"));
  assert.ok(buildProfilePrompt({ entry: { citekey: "x" }, fulltext: "Text." }).includes("headings: []"));
});
