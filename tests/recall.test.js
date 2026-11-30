// Sample data: the people, papers and passages here are made up (see tests/README.md). Tests are not
// shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { providerConfig } from "../src/ai/providers.js";
import { profileScreeningText } from "../src/literature/searchProfile.js";
import {
  READ_LIMIT, askLibrary, buildAnswerPrompt, buildReadPrompt, buildScreenPrompt, catalogEntry, checkedPassages, mergeScreens, repairQuotes, safetyNet, verbatimRun
} from "../src/agent/recall.js";

const CARD = [
  "**Kind:** Empirical, quantitative",
  "**Concepts:** perceived values · value similarity",
  "",
  "### Question",
  "Do people know what others value?",
  "",
  "### Questions it answers",
  "- Are perceptions of compatriots' values accurate?",
  "- Do people think their own values are better than others'?",
  "",
  "### Main findings",
  "- People overestimate others' self-enhancement values. [p. 4]",
  "",
  "### In passing",
  "- cites evidence that teenagers judge their parents' values well [p. 9]",
  "",
  "### Also called",
  "value perception · 价值观感知"
].join("\n");

const OLD_CARD = "**Kind:** Theoretical\n**Concepts:** values · norms\n\n### Question\nWhat are norms?\n\n### Also called\nsocial norms";

const doc = (id, extra = {}) => ({ id, kind: "paper", title: `Title of ${id}`, byline: "Lee 2020", container: "", path: `Items/${id}.md`, collections: [], raw: "", body: "", abstract: "", profile: "", ...extra });

test("screening reads a profile's questions it answers and what it mentions in passing; an older profile, its question and names", () => {
  assert.equal(profileScreeningText(CARD), "Answers: Are perceptions of compatriots' values accurate? | Do people think their own values are better than others'?\nIn passing: cites evidence that teenagers judge their parents' values well");
  assert.equal(profileScreeningText(OLD_CARD), "Question: What are norms?\nConcepts: values · norms\nAlso called: social norms");
  assert.equal(profileScreeningText(""), "");
});

test("the screening list shows what each reference is, its abstract, collections and profile", () => {
  const entry = catalogEntry(doc("a2020", { body: "text", abstract: "An   abstract.", collections: ["Values/Perception"], profile: CARD, container: "JPSP" }));
  assert.equal(entry.split("\n")[0], "- a2020 · Lee 2020 · Title of a2020 · JPSP [full text] [collections: Values/Perception]");
  assert.match(entry, /\n {2}Abstract: An abstract\.\n {2}Answers: Are perceptions/);
  assert.match(entry, /\n {2}In passing: cites evidence/);
  assert.equal(catalogEntry(doc("b2021", { abstract: "x".repeat(2000) })).match(/x+…/)[0].length, 1501, "long abstracts are cut");
  assert.match(catalogEntry(doc("c2022")), /\[metadata only\]$/);

  const prompt = buildScreenPrompt({ documents: [doc("a2020"), doc("慢行2023", { title: "慢行" })], question: "And in China?", history: [{ role: "user", content: "Are perceptions accurate?" }, { role: "assistant", content: "Mostly." }] });
  assert.ok(prompt.indexOf("## Library") < prompt.indexOf("## Conversation so far") && prompt.indexOf("## Conversation so far") < prompt.indexOf("## Question\nAnd in China?"), "library first, so its prompt start can be cached");
  assert.match(prompt, /standalone: the question restated so it stands alone/);
  assert.match(prompt, /plus Chinese terms/);
});

test("screening runs are merged: papers any run picked, most votes first, concepts' terms pooled", () => {
  const merged = mergeScreens([
    { standalone: "", concepts: [{ name: "Perceived values", terms: ["perceived values", "metaperception"] }], papers: [{ id: "b", why: "x" }, { id: "a", why: "perceptions" }, { id: "nope", why: "?" }] },
    { standalone: "Are value perceptions accurate?", concepts: [{ name: "perceived values", terms: ["perceived values", "value perception"] }, { name: "", terms: ["z"] }], papers: [{ id: "a", why: "again" }, { id: "c", why: "y" }] }
  ], ["a", "b", "c"]);
  assert.deepEqual(merged.picked, ["a", "b", "c"]);
  assert.equal(merged.why.get("a"), "perceptions");
  assert.deepEqual(merged.concepts, [{ name: "perceived values", terms: ["perceived values", "metaperception", "value perception"] }]);
  assert.equal(merged.standalone, "Are value perceptions accurate?");
  assert.deepEqual(mergeScreens([null, { papers: [] }], ["a"]).picked, [], "a failed run counts as picking nothing");
});

test("the safety net adds papers screening left out whose full texts keep hitting the terms", () => {
  const many = "Perceived values matter.\n\n".repeat(4);
  const documents = [doc("picked", { body: many }), doc("missed", { body: many }), doc("once", { body: "Perceived values once." }), doc("abstract", { abstract: "Perceived values." })];
  assert.deepEqual(safetyNet(documents, [{ name: "p", terms: ["perceived values"] }], ["picked"]), ["missed"]);
  assert.deepEqual(safetyNet(documents, [], ["picked"]), []);
});

test("passages whose quotes aren't in the paper are dropped; a quote found on another page moves there", () => {
  const raw = "<!-- page 3 -->\nPeople overestimate how much others value power.\n\n<!-- page 4 -->\nTeenagers judged their parents' values with some accuracy.";
  const kept = checkedPassages(doc("a", { raw, body: raw }), [
    { page: 3, quote: "overestimate how much others value power", point: "Overestimation." },
    { page: 9, quote: "judged their parents' values with some accuracy", point: "Teens are accurate." },
    { page: 3, quote: "words that appear nowhere in this paper", point: "Invented." },
    { page: 3, quote: "how much \"others\" value power", point: "Quotes inside." },
    { page: 3, quote: "", point: "No quote." }
  ]);
  assert.deepEqual(kept, [
    { page: 3, quote: "overestimate how much others value power", point: "Overestimation." },
    { page: 4, quote: "judged their parents' values with some accuracy", point: "Teens are accurate." },
    { page: 3, quote: "how much 'others' value power", point: "Quotes inside." }
  ]);
});

test("the reader gets the whole paper and the grading rules; the answer gets core papers before related ones", () => {
  const read = buildReadPrompt({ document: doc("a", { body: "<!-- page 1 -->\nText." }), question: "Q?" });
  assert.match(read, /relevance: core = /);
  assert.match(read, /## Paper: a · Lee 2020 · Title of a\n\n<!-- page 1 -->\nText\.$/);
  const answer = buildAnswerPrompt({
    question: "Q?",
    read: [
      { document: doc("core1"), relevance: "core", passages: [{ page: 3, quote: "a quote here", point: "A point." }] },
      { document: doc("rel1"), relevance: "related", passages: [{ page: null, quote: "another quote", point: "B point." }] }
    ],
    abstracts: [doc("abs1", { abstract: "Only an abstract." })],
    left: 2
  });
  assert.match(answer, /## Core papers\n### core1 · Lee 2020 · Title of core1 \(core\)\n- \[core1, p\. 3, "a quote here"\] A point\./);
  assert.match(answer, /## Related papers\n### rel1 · Lee 2020 · Title of rel1 \(related\)\n- \[rel1, "another quote"\] B point\./);
  assert.match(answer, /## Candidates with only an abstract \(not read in full\)\n### abs1 · Lee 2020 · Title of abs1 \(cite as \[abs1\]\)\nOnly an abstract\./);
  assert.match(answer, /2 more candidate papers were not read/);
  assert.ok(!/Web search is on/.test(answer));
  assert.match(buildAnswerPrompt({ question: "Q", read: [], abstracts: [], web: true }), /Web search is on/);
});

test("the Agent reads each paper with the fast model, and screens and answers with the main one", () => {
  const settings = { aiProvider: "claude", claudeModel: "opus", claudeFastModel: "haiku" };
  assert.equal(providerConfig(settings, undefined, { role: "fast" }).model, "haiku");
  assert.equal(providerConfig(settings).model, "opus");
});

// A plugin over these references, for askLibrary.
function fakePlugin(references) {
  const entries = references.map(({ citekey, fulltext, note }) => ({ citekey, title: `Title of ${citekey}`, authors: ["Lee, Ann"], year: 2020, collections: [], file: { path: `Items/${citekey}.md`, note }, fulltext: fulltext ? { path: `Fulltext/${citekey}.md`, text: fulltext } : null }));
  return {
    settings: {},
    references: { entries: () => entries },
    app: {
      vault: { cachedRead: async (file) => file.text ?? file.note, adapter: { basePath: "/vault" } },
      metadataCache: { getFileCache: () => ({ frontmatter: {} }) }
    }
  };
}

test("askLibrary screens, adds what the full-text search finds, reads the candidates and answers from them", async () => {
  const fulltext = (sentence) => `---\nsource: x.pdf\n---\n<!-- page 2 -->\n${sentence}\n\n${sentence}\n\n${sentence}`;
  const plugin = fakePlugin([
    { citekey: "core2020", fulltext: fulltext("People misjudge the values of their compatriots."), note: "## Abstract\n\nPerceived values." },
    { citekey: "net2019", fulltext: fulltext("Perceived values of the family were measured."), note: "## Abstract\n\nFamilies." },
    { citekey: "none2018", fulltext: fulltext("Nothing about it."), note: "## Abstract\n\nOther." },
    { citekey: "abs2017", fulltext: null, note: "## Abstract\n\nPerceived values of migrants, an abstract." }
  ]);
  const calls = [];
  const run = async (prompt, settings, schema, cwd, options) => {
    calls.push({ role: options.role, web: options.web, prompt });
    if (schema?.properties?.papers) return { structured_output: { standalone: "Are perceptions of others' values accurate?", concepts: [{ name: "perceived values", terms: ["perceived values"] }], papers: [{ id: "core2020", why: "" }, { id: "none2018", why: "" }, { id: "abs2017", why: "" }] } };
    if (schema?.properties?.relevance) {
      assert.match(prompt, /## Question\nAre perceptions of others' values accurate\?/, "the reader gets the standalone question");
      if (prompt.includes("core2020")) return { structured_output: { relevance: "core", passages: [{ page: 2, quote: "People misjudge the values of their compatriots", point: "Misjudged." }] } };
      if (prompt.includes("net2019")) return { structured_output: { relevance: "related", passages: [{ page: 2, quote: "Perceived values of the family were measured", point: "Family." }, { page: 2, quote: "a quote the paper does not have", point: "Made up." }] } };
      return { structured_output: { relevance: "core", passages: [] } };
    }
    return { result: 'They often misjudge them [core2020, p. 2, "People misjudge the values of their compatriots"]; families too [net2019, p. 2, "Perceived values of the family were measured"]; migrants [abs2017].' };
  };
  const seen = [];
  const response = await askLibrary(plugin, "And are they accurate?", [{ role: "user", content: "Tell me about perceived values." }], { run, onStep: (steps) => seen.push(steps.at(-1).text) });

  assert.deepEqual(calls.map((call) => call.role), [undefined, undefined, "fast", "fast", "fast", undefined], "two screens, three reads, one answer");
  const answerPrompt = calls.at(-1).prompt;
  assert.ok(answerPrompt.indexOf("### core2020") < answerPrompt.indexOf("## Related papers") && answerPrompt.indexOf("## Related papers") < answerPrompt.indexOf("### net2019"));
  assert.ok(!answerPrompt.includes("none2018"), "a paper with no checked passage is left out");
  assert.ok(!answerPrompt.includes("a quote the paper does not have"));
  assert.match(answerPrompt, /### abs2017 · Lee 2020 · Title of abs2017 \(cite as \[abs2017\]\)\nPerceived values of migrants/);
  assert.match(answerPrompt, /## Conversation so far\nResearcher: Tell me about perceived values\./);

  assert.deepEqual(response.cited.map((source) => source.id), ["core2020", "net2019", "abs2017"]);
  assert.deepEqual(response.memory.plan.map((task) => task.status), ["done", "done", "done", "done"]);
  assert.deepEqual(response.memory.findings.map((finding) => finding.text).sort(), [
    '[core2020, p. 2, "People misjudge the values of their compatriots"] Misjudged.',
    '[net2019, p. 2, "Perceived values of the family were measured"] Family.'
  ]);
  assert.ok(seen.includes("Screened 4 references") && seen.some((text) => text.startsWith("Searched the full texts")) && seen.includes("Writing the answer"));
  assert.ok(READ_LIMIT >= 30);
});

test("askLibrary stops with an AbortError when stopped", async () => {
  const plugin = fakePlugin([{ citekey: "a", fulltext: null, note: "## Abstract\n\nx" }]);
  const controller = new AbortController();
  controller.abort();
  const run = async (prompt, settings, schema, cwd, { signal }) => {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    return {};
  };
  await assert.rejects(askLibrary(plugin, "Q", [], { run, signal: controller.signal }), { name: "AbortError" });
});

test("quotes the answer reworded are replaced by the paper's words, or left out", () => {
  const raw = "<!-- page 4 -->\nConservation values increased in importance within individuals following the onset of the pandemic.\n\n<!-- page 7 -->\nSelf-enhancement values were stable until the pandemic.";
  const read = [{
    document: { id: "dan2021", raw },
    passages: [
      { page: 4, quote: "Conservation values increased in importance within individuals following the onset", point: "" },
      { page: 7, quote: "Self-enhancement values were stable until the pandemic", point: "" }
    ]
  }];
  const answer = [
    "Exact. [dan2021, p. 4, \"conservation values increased in importance\"]",
    "Reworded. [dan2021, p. 4, \"conservation values rose in importance within individuals following the onset\"; other2020, p. 2, \"kept as it is\"]",
    "Invented. [dan2021, p. 9, \"nothing like this is in the paper at all\"]",
    "Abstract only. [abs2019]"
  ].join("\n");
  const { answer: fixed, corrected, dropped } = repairQuotes(answer, read);
  assert.equal(corrected, 1);
  assert.equal(dropped, 1);
  const lines = fixed.split("\n");
  assert.equal(lines[0], "Exact. [dan2021, p. 4, \"conservation values increased in importance\"]");
  assert.equal(lines[1], "Reworded. [dan2021, p. 4, \"Conservation values increased in importance within individuals following the onset\"; other2020, p. 2, \"kept as it is\"]");
  assert.equal(lines[2], "Invented. [dan2021, p. 9]");
  assert.equal(lines[3], "Abstract only. [abs2019]");
});

test("a quote keeps only the paper's own words: an added or changed word is cut", () => {
  const document = { id: "bar2014", raw: "<!-- page 14 -->\nSpecifically, we found no evidence for socialization in the vocational transition." };
  const [passage] = checkedPassages(document, [{ page: 14, quote: "there was no evidence for socialization in the vocational", point: "No socialization." }]);
  assert.equal(passage.quote, "no evidence for socialization in the vocational");
  const index = { letters: "specificallywefoundnoevidenceforsocializationinthevocationaltransition" };
  assert.equal(verbatimRun(index, "We found no evidence for socialization."), "We found no evidence for socialization");
  assert.equal(verbatimRun(index, "There was clear evidence of change here"), "");
  const { answer, corrected } = repairQuotes("[bar2014, p. 14, \"there was no evidence for socialization in the vocational\"]", [{ document, passages: [] }]);
  assert.equal(answer, "[bar2014, p. 14, \"no evidence for socialization in the vocational\"]");
  assert.equal(corrected, 1);
});
