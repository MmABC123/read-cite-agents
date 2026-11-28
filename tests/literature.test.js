// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import CSL from "citeproc";
import {
  filterLiteratureEntries,
  findDuplicatePaths,
  formatAuthorsFull,
  formatAuthorsShort,
  isRecentlyAdded,
  addedTime,
  readLiteratureEntry
} from "../src/literature/entries.js";
import { literatureToCsl } from "../src/literature/csl.js";
import { readSection } from "../src/literature/itemNote.js";
import { FIXTURE_ITEMS, fixtureVault } from "./helpers.js";

const { files } = fixtureVault(FIXTURE_ITEMS, "ReadCiteAgents/References/Items");
const entries = files.map((file) => readLiteratureEntry(file, file.frontmatter));
const byKey = (key) => entries.find((entry) => entry.citekey === key);

test("entries read the flat frontmatter", () => {
  const sagiv = byKey("sagiv2022");
  assert.deepEqual(sagiv.collections, ["Values", "Values/Culture"]);
  assert.equal(sagiv.evidence, "abstract");
  assert.equal(byKey("schwartz2012").pdfLink, "[[ReadCiteAgents/References/PDFs/schwartz2012.pdf]]");
  assert.equal(sagiv.pdfLink, "");
  assert.equal(sagiv.pdf, null, "PDFs are resolved by ReferenceLibrary, not here");
  assert.equal(readLiteratureEntry(files[0], {}), null);
});

test("author names display in English and Chinese conventions", () => {
  assert.equal(formatAuthorsShort(byKey("sagiv2022").authors), "Sagiv & Schwartz");
  assert.equal(formatAuthorsShort(byKey("lin2023").authors), "林晓雨 等");
  assert.equal(formatAuthorsFull(byKey("schwartz2012").authors), "Shalom H. Schwartz");
});

test("search needs every term to match", () => {
  assert.deepEqual(filterLiteratureEntries(entries, "schwartz 2022").map((entry) => entry.citekey), ["sagiv2022"]);
  assert.deepEqual(filterLiteratureEntries(entries, "轻松").map((entry) => entry.citekey), ["lin2023"]);
  assert.equal(filterLiteratureEntries(entries, "").length, 3);
});

test("duplicates match on DOI or on normalized title and year", () => {
  const copy = { ...byKey("sagiv2022"), file: { path: "copy.md" }, doi: "" , title: "Personal Values Across Cultures." };
  const doiTwin = { ...byKey("lin2023"), file: { path: "twin.md" }, title: "Different title entirely" };
  const duplicates = findDuplicatePaths([...entries, copy, doiTwin]);
  assert.ok(duplicates.has("copy.md") && duplicates.has(byKey("sagiv2022").file.path));
  assert.ok(duplicates.has("twin.md") && duplicates.has(byKey("lin2023").file.path));
  assert.ok(!duplicates.has(byKey("schwartz2012").file.path));
});

test("recently added uses a 30-day window", () => {
  const now = Date.parse("2026-09-24");
  assert.ok(isRecentlyAdded("2026-09-01", 30, now));
  assert.ok(!isRecentlyAdded("2026-07-01", 30, now));
  assert.ok(!isRecentlyAdded("", 30, now));
});

test("added time is precise to the second, and a bare day falls back to the note's creation time", () => {
  const noon = new Date(2026, 10, 20, 12, 0, 0).getTime();
  assert.equal(addedTime({ dateAdded: "2026-11-27T14:05:09" }), new Date(2026, 10, 27, 14, 5, 9).getTime());
  assert.equal(addedTime({ dateAdded: "2026-11-20", file: { stat: { ctime: noon } } }), noon);
  assert.equal(addedTime({ dateAdded: "2026-11-20", file: { stat: { ctime: noon + 2 * 864e5 } } }), new Date(2026, 10, 20).getTime());
  assert.equal(addedTime({ dateAdded: "" }), 0);
  assert.ok(addedTime({ dateAdded: "2026-11-20T08:00:00" }) < addedTime({ dateAdded: "2026-11-20T09:00:00" }));
});

test("sections and chunks ignore frontmatter", () => {
  const text = files.find((file) => file.basename === "schwartz2012").text;
  assert.match(readSection(text, "Abstract"), /overview of the theory/);
  assert.equal(readSection(files.find((file) => file.basename === "lin2023").text, "Abstract"), "", "the empty-abstract marker reads as empty");
});

test("CSL conversion formats correctly in APA and GB/T", () => {
  const items = Object.fromEntries(files.map((file) => {
    const item = literatureToCsl(file.frontmatter);
    return [item.id, item];
  }));
  assert.deepEqual(items.lin2023.author[0], { family: "林晓雨" });
  assert.equal(items.lin2023.URL, undefined, "URL is dropped when a DOI exists");
  assert.deepEqual(items.schwartz2012.issued, { "date-parts": [[2012]] });

  const cslDir = path.resolve("integrations/word/csl");
  const locales = {
    "en-US": readFileSync(path.join(cslDir, "locales-en-US.xml"), "utf8"),
    "zh-CN": readFileSync(path.join(cslDir, "locales-zh-CN.xml"), "utf8")
  };
  const format = (styleFile, lang, clusters) => {
    const engine = new CSL.Engine({ retrieveLocale: (l) => locales[l] || locales["en-US"], retrieveItem: (id) => items[id] },
      readFileSync(path.join(cslDir, styleFile), "utf8"), lang, true);
    engine.updateItems([...new Set(clusters.flat())]);
    engine.setOutputFormat("text");
    return clusters.map((cluster) => engine.makeCitationCluster(cluster.map((id) => ({ id }))));
  };
  assert.deepEqual(format("apa.csl", "en-US", [["sagiv2022"], ["schwartz2012", "lin2023"]]),
    ["(Sagiv & Schwartz, 2022)", "(Schwartz, 2012; 林晓雨 et al., 2023)"]);
  assert.deepEqual(format("china-national-standard-gb-t-7714-2015-author-date.csl", "zh-CN", [["lin2023"]]), ["(林晓雨等, 2023)"]);
});

test("references with only editors are shown by their editors", async () => {
  const { creatorsOf, formatCreatorsShort } = await import("../src/literature/entries.js");
  const { itemByline } = await import("../src/literature/itemNote.js");
  const wvs = { authors: [], editors: ["Inglehart, R.", "Haerpfer, C.", "Moreno, A."], year: 2014 };
  assert.deepEqual(creatorsOf(wvs), { names: wvs.editors, editors: true });
  assert.equal(formatCreatorsShort(wvs), "Inglehart et al. (Eds.)");
  assert.equal(formatCreatorsShort({ editors: ["Smith, J."] }), "Smith (Ed.)");
  assert.equal(formatCreatorsShort({ editors: ["王伟"] }), "王伟（编）");
  assert.equal(formatCreatorsShort({ authors: ["Sagiv, Lilach"], editors: ["X, Y"] }), "Sagiv", "authors win");
  assert.equal(formatCreatorsShort({}), "");
  assert.match(itemByline(wvs), /^Inglehart et al\. \(Eds\.\) · 2014/);
});
