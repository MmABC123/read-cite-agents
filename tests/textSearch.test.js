// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { searchDocuments, stem, synonymHints, termPattern, textParagraphs } from "../src/agent/textSearch.js";
import { buildAgentPrompt, searchLabel } from "../src/agent/researchAgent.js";
import { profileNames } from "../src/literature/searchProfile.js";

const matches = (term, text) => new RegExp(termPattern(term), "iu").test(text);

test("words match loosely: case, hyphens, spacing and other forms of a word", () => {
  assert.equal(stem("enhancement"), "enhanc");
  assert.equal(stem("values"), "valu");
  assert.ok(matches("self-enhancement", "a self enhancing bias"));
  assert.ok(matches("Self Enhancement", "the self-  enhancement motive"));
  assert.ok(matches("better-than-average", "the better than average effect"));
  assert.ok(matches("values", "what people value"));
  assert.ok(!matches("age", "an agenda"), "short words match whole words");
  assert.ok(matches("age", "by ages"));
  assert.ok(matches("自我增强", "自我 增强 价值观"));
});

const documents = [
  { id: "long", body: "<!-- page 1 -->\nIntro.\n\n<!-- page 2 -->\n" + "Unrelated words here. ".repeat(40) + "The better-than-average effect appears once." },
  { id: "short", body: "<!-- page 3 -->\nSelf-enhancement and the above-average effect.\n\nNothing here." },
  { id: "none", body: "Values and culture." }
];

test("terms are alternatives searched at once, ranked, with counts per term and per document", () => {
  const found = searchDocuments(documents, "", { terms: ["better-than-average", "above-average effect", "self-enhancement", "illusory superiority"] });
  assert.equal(found.total, 2);
  assert.deepEqual(found.documents.map((document) => document.id), ["short", "long"], "the paragraph with two terms, and shorter, ranks first");
  assert.deepEqual(found.perTerm, { "better-than-average": 1, "above-average effect": 1, "self-enhancement": 1, "illusory superiority": 0 });
  assert.deepEqual(found.hits[0].matched, ["above-average effect", "self-enhancement"]);
  assert.equal(found.hits[0].page, 3);
  assert.match(found.hits[1].snippet, /^….*better-than-average effect appears once\.$/, "a long paragraph is cut around the match");
});

test("a query still needs all its words, and takes phrases and regular expressions", () => {
  assert.equal(searchDocuments(documents, "average effect").total, 2);
  assert.equal(searchDocuments(documents, "\"above-average effect\" self").total, 1);
  assert.equal(searchDocuments(documents, "/appears once/").hits[0].id, "long");
  assert.throws(() => searchDocuments(documents, "  "), /empty/);
  assert.throws(() => searchDocuments(documents, "", { terms: [" "] }), /empty/);
});

test("AI search profiles suggest other names for what was searched", () => {
  const profile = "**Kind:** Empirical, quantitative\n**Concepts:** better-than-average effect in values · self-esteem\n\n### Also called\nabove-average effect · self-enhancement bias · 优于平均效应";
  assert.deepEqual(profileNames(profile), ["better-than-average effect in values", "self-esteem", "above-average effect", "self-enhancement bias", "优于平均效应"]);
  const groups = [profileNames(profile), ["value change", "value stability"]];
  assert.deepEqual(synonymHints(groups, ["better-than-average"]), ["self-esteem", "above-average effect", "self-enhancement bias", "优于平均效应"]);
  assert.deepEqual(synonymHints(groups, ["nothing like it"]), []);
});

test("the prompt tells the agent how to search and lists what it has searched", () => {
  const prompt = buildAgentPrompt({ documents: [{ id: "lin2023", kind: "paper", title: "慢行", source: "full text", tokens: 1 }], question: "q", readBudgetLeft: 1000, searched: ["“a” / “b”: 3 paragraphs in 2 documents"] });
  assert.match(prompt, /How to search: before the first search/);
  assert.match(prompt, /plus Chinese terms \(1 documents are in Chinese\)/);
  assert.match(prompt, /## Searched so far\n- “a” \/ “b”: 3 paragraphs/);
  assert.equal(searchLabel({ terms: ["a", "b"] }), "“a” / “b”");
  assert.equal(searchLabel({ query: "x y" }), "“x y”");
});

test("a sentence cut by a page break is found whole, on the page where the hit is", () => {
  const body = "<!-- page 2 -->\n\nRank-order change is reflected in longitudinal correlations (or test-retest reli-\n\n<!-- page 3 -->\n\nability/correlations). This is a type of intraindividual change.\n\n<!-- page 4 -->\n\nA new heading\n\nResults follow.";
  const paragraphs = textParagraphs(body);
  assert.equal(paragraphs.length, 3);
  assert.match(paragraphs[0].clean, /test-retest reliability\/correlations\)/);
  const rank = searchDocuments([{ id: "bardi", body }], "\"rank-order\" \"test-retest reliability\"");
  assert.equal(rank.hits.length, 1);
  assert.equal(rank.hits[0].page, 2);
  assert.equal(searchDocuments([{ id: "bardi", body }], "intraindividual").hits[0].page, 3);
});

test("paragraphs that end a sentence stay apart across a page break", () => {
  const paragraphs = textParagraphs("First paragraph ends here.\n\n<!-- page 2 -->\n\nthe next one starts lower case.\n\nTitle\n\n<!-- page 3 -->\n\nBody text.");
  assert.deepEqual(paragraphs.map((paragraph) => paragraph.clean), ["First paragraph ends here.", "the next one starts lower case.", "Title", "Body text."]);
  const chinese = textParagraphs(`${"这是一个很长的中文段落，它在页面末尾被切断了，没有句末标点，而且句子还在继续讲".repeat(2)}\n\n<!-- page 5 -->\n\n述研究结果。`);
  assert.equal(chinese.length, 1);
});
