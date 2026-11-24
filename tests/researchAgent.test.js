// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  capTokens, citedIds, estimateTokens, linkCitations, outline, pageAt, pageStarts,
  parseRange, readLines, readPages, readSection, searchDocuments
} from "../src/agent/researchAgent.js";

const BODY = [
  "<!-- page 1 -->",
  "# Personal values across cultures",
  "",
  "## Introduction",
  "",
  "Values guide behaviour across cultures.",
  "",
  "<!-- page 2 -->",
  "## Method",
  "",
  "We surveyed 2,000 students in 20 countries.",
  "",
  "### Measures",
  "",
  "The Portrait Values Questionnaire measured value priorities.",
  "",
  "<!-- page 3 -->",
  "## Results",
  "",
  "Value priorities were stable over two years."
].join("\n");

test("tokens are estimated per script: a CJK character ~1, other text ~4 characters", () => {
  assert.equal(estimateTokens("abcdefgh"), 2);
  assert.equal(estimateTokens("价值观"), 3);
});

test("pages, lines and headings are found in a document", () => {
  const starts = pageStarts(BODY);
  assert.deepEqual(starts.map((start) => start.page), [1, 2, 3]);
  assert.equal(pageAt(starts, BODY.indexOf("stable")), 3);
  assert.equal(pageAt(pageStarts("no markers"), 3), null);
  assert.deepEqual(outline(BODY).map(({ level, heading, page, line }) => `${level} ${heading} p${page} l${line}`),
    ["1 Personal values across cultures p1 l2", "2 Introduction p1 l4", "2 Method p2 l9", "3 Measures p2 l13", "2 Results p3 l18"]);
  assert.deepEqual(outline("# Note\ntext").map(({ page, line }) => [page, line]), [[null, 1]], "a note has lines, not pages");
});

test("reading by pages, lines or section keeps the page markers to cite", () => {
  assert.match(readPages(BODY, 2), /^<!-- page 2 -->\n## Method[\s\S]*value priorities\.$/);
  assert.match(readPages(BODY, 2, 3), /Method[\s\S]*stable over two years\.$/);
  assert.equal(readPages(BODY, 9), "");
  assert.equal(readPages("no markers", 1), null);
  assert.equal(readLines(BODY, 9, 11), "## Method\n\nWe surveyed 2,000 students in 20 countries.");
  const method = readSection(BODY, "method");
  assert.deepEqual([method.heading, method.page], ["Method", 2]);
  assert.match(method.text, /^<!-- page 2 -->\n## Method[\s\S]*Measures[\s\S]*value priorities\./, "subsections come along");
  assert.doesNotMatch(method.text, /Results/, "stops at the next heading of the same level");
  assert.equal(readSection(BODY, "discussion"), null);
});

test("search finds paragraphs by all words, phrases or a regex, with id, page and line", () => {
  const documents = [{ id: "sagiv2022", body: BODY }, { id: "Lecture notes", body: "# Lecture\n\nValues are stable in adults." }];
  const words = searchDocuments(documents, "value stable");
  assert.deepEqual(words.hits.map(({ id, page, line }) => `${id} p${page} l${line}`).sort(), ["Lecture notes pnull l3", "sagiv2022 p3 l20"]);
  assert.deepEqual(words.perDocument, { "Lecture notes": 1, sagiv2022: 1 });
  assert.equal(searchDocuments(documents, "\"Portrait Values\"").hits[0].page, 2);
  assert.equal(searchDocuments(documents, "/\\d,\\d{3} students/").hits[0].snippet, "We surveyed 2,000 students in 20 countries.");
  assert.equal(searchDocuments(documents, "values", { limit: 1 }).hits.length, 1);
  assert.throws(() => searchDocuments(documents, "  "), /empty/);
});

test("long reads are cut near the budget, ranges are parsed", () => {
  const long = "line of text\n".repeat(1000);
  const cut = capTokens(long, 100);
  assert.ok(cut.cut && cut.text.length < long.length && cut.text.endsWith("text"));
  assert.deepEqual(capTokens("short", 100), { text: "short", cut: false });
  assert.deepEqual(parseRange("4–6"), { from: 4, to: 6 });
  assert.equal(parseRange("6-4"), null);
});

test("citations to known sources become links; others are left alone", () => {
  const ids = ["sagiv2022", "bem2011", "Lecture notes"];
  assert.equal(linkCitations("They agree [sagiv2022, p. 4; bem2011, pp. 2-3].", ids),
    "They agree ([sagiv2022, p. 4](obsidian://rca-cite?id=sagiv2022&page=4); [bem2011, pp. 2–3](obsidian://rca-cite?id=bem2011&page=2)).");
  assert.equal(linkCitations("See [Lecture notes].", ids), "See ([Lecture notes](obsidian://rca-cite?id=Lecture%20notes)).");
  assert.equal(linkCitations("Unknown [other2020, p. 1], [a link](https://x.org), [[wiki]] and [sagiv2022; nope].", ids),
    "Unknown [other2020, p. 1], [a link](https://x.org), [[wiki]] and [sagiv2022; nope].");
  assert.deepEqual(citedIds("[bem2011, p. 2] then [sagiv2022] and [bem2011] and [Lecture notes]", ids), ["bem2011", "sagiv2022", "Lecture notes"]);
});

test("a citation's quote goes into the link, not the label", () => {
  const ids = ["sagiv2022", "Lecture notes"];
  assert.equal(linkCitations('Values matter [sagiv2022, p. 4, "values predict (some) behaviour; not all"; Lecture notes, “a note’s words”].', ids),
    "Values matter ([sagiv2022, p. 4](obsidian://rca-cite?id=sagiv2022&page=4&q=values%20predict%20%28some%29%20behaviour%3B%20not%20all); [Lecture notes](obsidian://rca-cite?id=Lecture%20notes&q=a%20note%E2%80%99s%20words)).");
  assert.equal(linkCitations('Unknown [other2020, "x y z"].', ids), 'Unknown [other2020, "x y z"].');
  assert.deepEqual(citedIds('[sagiv2022, p. 4, "a; b"] and [Lecture notes, "c"]', ids), ["sagiv2022", "Lecture notes"]);
});

test("working memory renders its plan, findings and questions", async () => {
  const { emptyMemory, renderMemory } = await import("../src/agent/researchAgent.js");
  const memory = { ...emptyMemory(), plan: [{ task: "Screen the library", status: "done" }, { task: "Answer", status: "doing" }], findings: [{ id: "F2", text: "More [x, p. 1]" }] };
  assert.equal(renderMemory(memory), "Plan:\n- [x] Screen the library\n- [~] Answer\n\nFindings:\n- F2: More [x, p. 1]");
  assert.equal(renderMemory(emptyMemory()), "");
});

test("references are found by metadata and collection; the collection tree counts them", async () => {
  const { filterReferences, inCollection, renderCollectionTree } = await import("../src/agent/researchAgent.js");
  const entries = [
    { citekey: "bardi2009", title: "Value change", authors: ["Bardi, Anat"], year: 2009, container: "JPSP", type: "article-journal", keywords: ["values"], collections: ["Values/Change"] },
    { citekey: "schwartz2012", title: "Refining the theory", authors: ["Schwartz, Shalom"], year: 2012, container: "JPSP", type: "article-journal", keywords: [], collections: ["Values"] },
    { citekey: "book2020", title: "A book", authors: ["Lee, Ann"], year: 2020, container: "", type: "book", keywords: [], collections: ["Methods"] }
  ];
  const keys = (criteria) => filterReferences(entries, criteria).map((entry) => entry.citekey);
  assert.deepEqual(keys({ journal: "jpsp", year_from: 2010 }), ["schwartz2012"]);
  assert.deepEqual(keys({ collection: "Values" }), ["bardi2009", "schwartz2012"], "subcollections included");
  assert.deepEqual(keys({ collection: "change" }), ["bardi2009"], "a name matches at any depth");
  assert.deepEqual(keys({ author: "lee", type: "book" }), ["book2020"]);
  assert.deepEqual(keys({ query: "value bardi" }), ["bardi2009"]);
  assert.deepEqual(keys({ keyword: "VALUES" }), ["bardi2009"]);
  assert.ok(!inCollection("ValuesX", "Values"));
  const tree = renderCollectionTree([
    { id: "1", name: "Values", parent: null, order: 0 },
    { id: "2", name: "Change", parent: "1", order: 0 },
    { id: "3", name: "Methods", parent: null, order: 1 }
  ], (path) => entries.filter((entry) => entry.collections.some((membership) => membership === path || membership.startsWith(`${path}/`))).length);
  assert.equal(tree, "Values (2)\n  Change (1)\nMethods (1)");
});

test("a saved note links to PDF pages and notes", async () => {
  const { emptyMemory, linkCitationsForNote, renderResearchNote } = await import("../src/agent/researchAgent.js");
  const sources = [
    { id: "bardi2009", kind: "paper", title: "Value change", byline: "Bardi 2009", path: "ReadCiteAgents/References/Items/bardi2009.md" },
    { id: "Lecture", kind: "note", title: "Lecture", byline: "", path: "ReadCiteAgents/Libraries/A/Lecture.md" }
  ];
  assert.equal(linkCitationsForNote("Stable [bardi2009, p. 5; Lecture].", sources),
    "Stable ([bardi2009, p. 5](obsidian://rca-pdf?key=bardi2009&page=5); [[ReadCiteAgents/Libraries/A/Lecture|Lecture]]).");
  assert.equal(linkCitationsForNote('Stable [bardi2009, p. 5, "values are stable"].', sources),
    "Stable ([bardi2009, p. 5](obsidian://rca-pdf?key=bardi2009&page=5&q=values%20are%20stable)).");
  const memory = { ...emptyMemory(), plan: [{ task: "Check stability", status: "done" }], findings: [{ id: "F1", text: "Stable [bardi2009, p. 5]" }], questions: [{ id: "Q1", text: "Age?" }] };
  const note = renderResearchNote({ question: "Are values stable?", answer: "Yes [bardi2009, p. 5].", memory, steps: [{ text: "Searched “stable”", detail: "3 hits" }], sources, date: new Date("2026-10-11T09:30:00Z") });
  assert.match(note, /^---\ndate: "2026-10-11 09:30"\n---\n# Are values stable\?\n\n## Answer\n\nYes \(\[bardi2009, p\. 5\]\(obsidian:\/\/rca-pdf\?key=bardi2009&page=5\)\)\./);
  assert.match(note, /## Plan\n\n- \[x\] Check stability/);
  assert.match(note, /## Findings\n\n- Stable \(\[bardi2009, p\. 5\]/);
  assert.match(note, /## Open questions\n\n- Age\?/);
  assert.match(note, /## Sources\n\n- \[\[ReadCiteAgents\/References\/Items\/bardi2009\|bardi2009\]\] Bardi 2009 · Value change\n- \[\[ReadCiteAgents\/Libraries\/A\/Lecture\]\]/);
  assert.match(note, /## Research steps\n\n- Searched “stable” · 3 hits\n$/);
});

