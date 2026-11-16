// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAgentPrompt, capTokens, citedIds, describeCall, estimateTokens, linkCitations, outline, pageAt, pageStarts,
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

test("long reads are cut near the budget, ranges are parsed, steps are described", () => {
  const long = "line of text\n".repeat(1000);
  const cut = capTokens(long, 100);
  assert.ok(cut.cut && cut.text.length < long.length && cut.text.endsWith("text"));
  assert.deepEqual(capTokens("short", 100), { text: "short", cut: false });
  assert.deepEqual(parseRange("4–6"), { from: 4, to: 6 });
  assert.equal(parseRange("6-4"), null);
  assert.equal(describeCall({ name: "read", arguments: { id: "a", pages: "3-4" } }), "Read a, pp. 3-4");
  assert.equal(describeCall({ name: "read", arguments: { id: "n", lines: "10-40" } }), "Read n, lines 10-40");
  assert.equal(describeCall({ name: "search", arguments: { query: "stability" } }), "Searched “stability”");
});

test("each step's prompt lists the documents, the tools and the work so far; the last one asks for the answer", () => {
  const documents = [
    { id: "sagiv2022", kind: "paper", title: "Values", byline: "Sagiv & Schwartz 2022", source: "full text", pages: 3, tokens: 9000 },
    { id: "bardi2009", kind: "paper", title: "Value change", byline: "Bardi 2009", source: "abstract only: read_notes", pages: 0, tokens: 400 }
  ];
  const transcript = [
    { role: "assistant", content: "Find stability first.", calls: [{ name: "search", arguments: { query: "stable" } }] },
    { role: "tool", name: "search", arguments: { query: "stable" }, result: { total: 1 } }
  ];
  const prompt = buildAgentPrompt({ documents, question: "Are values stable?", transcript, readBudgetLeft: 50000 });
  assert.match(prompt, /the papers in their reference library \(2 papers\)/);
  assert.match(prompt, /When the researcher names a collection/);
  assert.match(prompt, /- sagiv2022: Sagiv & Schwartz 2022 · Values \(full text, 3 pages, ~9000 tokens\)/);
  assert.match(prompt, /- bardi2009: Bardi 2009 · Value change \(abstract only: read_notes, ~400 tokens\)/);
  assert.doesNotMatch(prompt, /semantic_search|note id/);
  assert.match(prompt, /## Tools \(request them in calls\)\n[\s\S]*"read_profiles"/);
  assert.match(prompt, /StructuredOutput tool, the only tool you can call\)\. To use the tools listed above, put them in its calls; don't call them directly\.$/);
  assert.match(prompt, /You: Find stability first\. \[called search\]\n\nTool search \{"query":"stable"\} →/);
  const last = buildAgentPrompt({ documents, question: "Q", transcript, readBudgetLeft: 0, final: true });
  assert.doesNotMatch(last, /## Tools/);
  assert.match(last, /no more tool steps/);
  const many = Array.from({ length: 160 }, (_, i) => ({ ...documents[1], id: `n${i}` }));
  assert.match(buildAgentPrompt({ documents: many, question: "Q", readBudgetLeft: 1 }), /… 10 more: use list_documents\./);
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

test("working memory: a plan, findings and questions with ids, updated step by step", async () => {
  const { emptyMemory, renderMemory, updateMemory } = await import("../src/agent/researchAgent.js");
  let { memory, summary } = updateMemory(emptyMemory(), {
    plan: [{ task: "Find longitudinal studies", status: "doing" }, { task: "Compare effect sizes", status: "weird" }],
    add_findings: ["Values were stable over two years [bardi2009, p. 5]", "  "],
    add_questions: ["Does age moderate stability?"]
  });
  assert.equal(summary, "plan: 0/2 done, +1 findings, +1 questions");
  assert.equal(memory.plan[1].status, "todo", "unknown statuses become todo");
  ({ memory } = updateMemory(memory, { add_findings: ["More [x, p. 1]"], remove_findings: ["f1"], resolve_questions: ["Q1"] }));
  assert.deepEqual(memory.findings, [{ id: "F2", text: "More [x, p. 1]" }], "ids keep counting after removals");
  assert.deepEqual(memory.questions, []);
  assert.equal(renderMemory(memory), "Plan:\n- [~] Find longitudinal studies\n- [ ] Compare effect sizes\n\nFindings:\n- F2: More [x, p. 1]");
  assert.equal(renderMemory(emptyMemory()), "");
});

test("only the last two steps' tool results are sent again; older ones become stubs, memory updates stay", async () => {
  const { renderTranscript } = await import("../src/agent/researchAgent.js");
  const transcript = [
    { role: "assistant", step: 0, content: "Plan", calls: [{ name: "read" }] },
    { role: "tool", step: 0, name: "read", arguments: { id: "a" }, result: "A long passage." },
    { role: "tool", step: 0, name: "update_memory", arguments: {}, result: "Memory updated (+1 findings)." },
    { role: "tool", step: 1, name: "read", arguments: { id: "b" }, result: "Second passage." },
    { role: "tool", step: 2, name: "read", arguments: { id: "c" }, result: "Third passage." }
  ];
  const text = renderTranscript(transcript);
  assert.match(text, /Tool read \{"id":"a"\} →\n\[result no longer shown: ~4 tokens, read at step 0; see your working memory\]/);
  assert.match(text, /Memory updated \(\+1 findings\)\./);
  assert.match(text, /Second passage\./);
  assert.match(text, /Third passage\./);
  assert.match(text, /You: Plan \[called read\]/);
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

test("ask_paper's page citations are tied to the paper; a saved note links to PDF pages and notes", async () => {
  const { emptyMemory, linkCitationsForNote, qualifyPageCitations, renderResearchNote, updateMemory } = await import("../src/agent/researchAgent.js");
  assert.equal(qualifyPageCitations("Big [p. 4]; also [pp. 3–4; p. 9]. Not [p. 2](x).", "k"), "Big [k, p. 4]; also [k, pp. 3–4; k, p. 9]. Not [p. 2](x).");
  const sources = [
    { id: "bardi2009", kind: "paper", title: "Value change", byline: "Bardi 2009", path: "ReadCiteAgents/References/Items/bardi2009.md" },
    { id: "Lecture", kind: "note", title: "Lecture", byline: "", path: "ReadCiteAgents/Libraries/A/Lecture.md" }
  ];
  assert.equal(linkCitationsForNote("Stable [bardi2009, p. 5; Lecture].", sources),
    "Stable ([bardi2009, p. 5](obsidian://rca-pdf?key=bardi2009&page=5); [[ReadCiteAgents/Libraries/A/Lecture|Lecture]]).");
  assert.equal(linkCitationsForNote('Stable [bardi2009, p. 5, "values are stable"].', sources),
    "Stable ([bardi2009, p. 5](obsidian://rca-pdf?key=bardi2009&page=5&q=values%20are%20stable)).");
  const { memory } = updateMemory(emptyMemory(), { plan: [{ task: "Check stability", status: "done" }], add_findings: ["Stable [bardi2009, p. 5]"], add_questions: ["Age?"] });
  const note = renderResearchNote({ question: "Are values stable?", answer: "Yes [bardi2009, p. 5].", memory, steps: [{ text: "Searched “stable”", detail: "3 hits" }], sources, date: new Date("2026-10-11T09:30:00Z") });
  assert.match(note, /^---\ndate: "2026-10-11 09:30"\n---\n# Are values stable\?\n\n## Answer\n\nYes \(\[bardi2009, p\. 5\]\(obsidian:\/\/rca-pdf\?key=bardi2009&page=5\)\)\./);
  assert.match(note, /## Plan\n\n- \[x\] Check stability/);
  assert.match(note, /## Findings\n\n- Stable \(\[bardi2009, p\. 5\]/);
  assert.match(note, /## Open questions\n\n- Age\?/);
  assert.match(note, /## Sources\n\n- \[\[ReadCiteAgents\/References\/Items\/bardi2009\|bardi2009\]\] Bardi 2009 · Value change\n- \[\[ReadCiteAgents\/Libraries\/A\/Lecture\]\]/);
  assert.match(note, /## Research steps\n\n- Searched “stable” · 3 hits\n$/);
});

test("the prompt carries the working memory and the library tools", async () => {
  const { buildAgentPrompt, emptyMemory, updateMemory } = await import("../src/agent/researchAgent.js");
  const { memory } = updateMemory(emptyMemory(), { add_findings: ["A finding [k, p. 1]"] });
  const prompt = buildAgentPrompt({ documents: [], question: "Q", memory, readBudgetLeft: 1000 });
  assert.match(prompt, /## Your working memory\nFindings:\n- F1: A finding \[k, p\. 1\]/);
  for (const tool of ["update_memory", "find_references", "list_collections", "ask_paper"]) assert.match(prompt, new RegExp(`"name": "${tool}"`));
  assert.match(buildAgentPrompt({ documents: [], question: "Q", readBudgetLeft: 1 }), /## Your working memory\n\(empty\)/);
});

test("ask_paper's quoted page citations keep their quotes when tied to the paper", async () => {
  const { qualifyPageCitations } = await import("../src/agent/researchAgent.js");
  assert.equal(qualifyPageCitations('Stable [p. 5, "values remained stable"]; also [p. 7, "a"; p. 9, "b"].', "bardi2009"),
    'Stable [bardi2009, p. 5, "values remained stable"]; also [bardi2009, p. 7, "a"; bardi2009, p. 9, "b"].');
});
