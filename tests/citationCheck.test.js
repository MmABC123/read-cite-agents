// Sample data: the people, papers and passages here are made up (see tests/README.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { citationTargets } from "../src/agent/citationCheck.js";
import { askLibrary } from "../src/agent/recall.js";

const paper = (citekey, authors, year, fulltext, abstract = "") => ({ citekey, title: `Title of ${citekey}`, authors, year, collections: [], file: { path: `Items/${citekey}.md`, note: abstract ? `## Abstract\n\n${abstract}` : "" }, fulltext: fulltext ? { text: `---\nsource: x.pdf\n---\n<!-- page 2 -->\n${fulltext}` } : null });

const LIBRARY = [
  paper("doe2018", ["Doe, Jane", "Roe, Rick"], 2018, "Noise was associated with how tired commuters felt in our survey."),
  paper("doe2012", ["Doe, Jane"], 2012, "", "An abstract on commuting."),
  paper("poe2016a", ["Poe, Pat"], 2016, "Trains are calm places for reading."),
  paper("poe2016b", ["Poe, Pat"], 2016, "Buses are loud places for reading."),
  paper("other2020", ["Moe, Max"], 2020, "Noise and tiredness were studied at length. Noise tires commuters. Noise again.")
];

const plugin = (entries = LIBRARY) => ({
  settings: {},
  collections: { collections: [] },
  collectionsReady: Promise.resolve(),
  references: { entries: () => entries },
  app: { vault: { cachedRead: async (file) => file.text ?? file.note, adapter: { basePath: "/vault" } }, metadataCache: { getFileCache: () => ({ frontmatter: {} }) } }
});

// An AI that says what the message asks for, gives `verdicts(prompt)` per paper, and answers.
function fakeAi({ task = "check", verdicts = () => [], answer = "Done." } = {}) {
  const calls = [];
  const run = async (prompt, settings, schema, cwd, options) => {
    const kind = schema?.properties?.task ? "task" : schema?.properties?.sentences ? "check" : schema?.properties?.papers ? "screen" : schema ? "read" : "answer";
    calls.push({ kind, prompt, role: options.role });
    if (kind === "task") {
      if (task instanceof Error) throw task;
      return { structured_output: { task } };
    }
    if (kind === "check") return { structured_output: { sentences: verdicts(prompt) } };
    if (kind === "screen") return { structured_output: { route: "none", standalone: "", concepts: [], papers: [] } };
    return { result: answer };
  };
  return { run, calls, kinds: () => calls.map((call) => call.kind) };
}

test("checking a citation reads the paper cited and nothing else", async () => {
  const ai = fakeAi({
    verdicts: () => [{ sentence: 1, verdict: "overclaimed", reason: "只是相关。", correction: "Noise is associated with tiredness (Doe & Roe, 2018).", passages: [{ page: 2, quote: "Noise was associated with how tired commuters felt", point: "相关。" }, { page: 2, quote: "words this paper never uses anywhere", point: "编造。" }] }],
    answer: '说得过头了 [doe2018, p. 2, "Noise was associated with how tired commuters felt"]。'
  });
  const response = await askLibrary(plugin(), "引用准确吗?\nNoise makes commuters tired (Doe & Roe, 2018).", [], { run: ai.run });
  assert.deepEqual(ai.kinds(), ["task", "check", "answer"], "no screening, one paper read");
  assert.deepEqual(ai.calls.map((call) => call.role), ["fast", undefined, undefined], "the main model judges");
  assert.match(ai.calls[1].prompt, /## Sentences citing this paper\n1\. Noise makes commuters tired \(Doe & Roe, 2018\)\./);
  assert.match(ai.calls[1].prompt, /## Paper: doe2018 · [^\n]*\n\n<!-- page 2 -->\nNoise was associated/);
  assert.ok(ai.calls.every((call) => !call.prompt.includes("other2020")), "papers on the topic are left out");
  assert.match(ai.calls[2].prompt, /- Sentence 1: overclaimed\. 只是相关。\n {2}Suggested wording: Noise is associated[^\n]*\n {2}- \[doe2018, p\. 2, "Noise was associated with how tired commuters felt"\] 相关。/);
  assert.ok(!ai.calls[2].prompt.includes("words this paper never uses"), "a quote that isn't in the paper is dropped");
  assert.deepEqual(response.cited.map((source) => source.id), ["doe2018"]);
  assert.deepEqual(response.memory.plan, [{ task: "Find the cited papers", status: "done" }, { task: "Read them", status: "done" }, { task: "Answer", status: "done" }]);
  assert.equal(response.memory.findings.length, 1);
});

test("a cited paper that is missing, or has only an abstract, is reported and not looked for elsewhere", async () => {
  const ai = fakeAi();
  await askLibrary(plugin(), "Check: Noise tires people (Zed, 2011). Commuting is long (Doe, 2012).", [], { run: ai.run });
  assert.deepEqual(ai.kinds(), ["task", "answer"]);
  const prompt = ai.calls[1].prompt;
  assert.match(prompt, /- \(Zed, 2011\) → NOT IN THE LIBRARY/);
  assert.match(prompt, /## Cited papers with only an abstract\n### doe2012 [^\n]*\(cite as \[doe2012\]\)\nAn abstract on commuting\./);
});

test("a paper whose reading fails or skips a sentence is reported as unchecked", async () => {
  const ai = fakeAi({ verdicts: () => [{ sentence: 1, verdict: "accurate", reason: "Yes.", correction: "", passages: [] }] });
  await askLibrary(plugin(), "Check: Noise tires (Doe & Roe, 2018). Trains tire (Doe & Roe, 2018).", [], { run: ai.run });
  assert.match(ai.calls.at(-1).prompt, /no verdict on sentence 2/);
  assert.match(ai.calls.at(-1).prompt, /Sentence 1: accurate\. Yes\.\n {2}\(no passage confirmed/);
});

test("a question that only mentions a citation, or can't be told, still gets the whole library", async () => {
  for (const task of ["other", new Error("offline")]) {
    const ai = fakeAi({ task });
    await askLibrary(plugin(), "Which other papers agree with Doe and Roe (2018)?", [], { run: ai.run });
    assert.deepEqual(ai.kinds(), ["task", "screen", "screen", "answer"]);
  }
  const plain = fakeAi();
  await askLibrary(plugin(), "Is noise tiring?", [], { run: plain.run });
  assert.deepEqual(plain.kinds(), ["screen", "screen", "answer"], "no citations: nothing extra is asked");
});

test("the answer is told when a citation fits several papers", async () => {
  const ai = fakeAi({ verdicts: () => [{ sentence: 1, verdict: "accurate", reason: "Yes.", correction: "", passages: [] }] });
  await askLibrary(plugin(), "Check: Trains are calm (Poe, 2016).", [], { run: ai.run });
  assert.deepEqual(ai.kinds(), ["task", "check", "check", "answer"]);
  assert.match(ai.calls.at(-1).prompt, /- \(Poe, 2016\) → fits several papers in the library, all checked: \[poe2016a\][^\n]*\[poe2016b\]/);
  assert.match(ai.calls.at(-1).prompt, /A citation that fits several papers is ambiguous: say so plainly/);
});

test("a citation that fits several papers takes them all; each paper gets the sentences citing it", () => {
  const documents = LIBRARY.map(({ citekey, authors, year }) => ({ id: citekey, authors: authors.map((name) => name.split(",")[0]), year }));
  const targets = citationTargets("Reading is easy. Trains help (Poe, 2016). Noise tires (Doe & Roe, 2018; Poe, 2016).", documents);
  assert.deepEqual(targets.papers.map(({ document, sentences }) => [document.id, sentences]), [["poe2016a", [1, 2]], ["poe2016b", [1, 2]], ["doe2018", [2]]]);
  assert.deepEqual(targets.citations.map((citation) => citation.status), ["ambiguous", "found"]);
  assert.equal(targets.sentences[0].before, "Reading is easy.");
});
