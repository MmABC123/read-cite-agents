// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPaperPrompt, fulltextBody, linkPageCitations, MAX_FULLTEXT_CHARS, quotedQuestion, renderChatNote, splitQuotedQuestion } from "../src/literature/paperChat.js";

const entry = {
  citekey: "lee2019",
  title: "Testing the refined value theory",
  authors: ["Lee, Julie A.", "Schwartz, Shalom H."],
  year: 2019,
  container: "Assessment",
  doi: "10.1177/1073191116683799",
  file: { path: "ReadCiteAgents/References/Items/lee2019.md" }
};
const FULLTEXT = "---\ncitekey: \"lee2019\"\npages: 2\n---\n%% Full text of lee2019, generated. %%\n\n<!-- page 1 -->\n\nIntro text.\n\n<!-- page 2 -->\n\nResults text.\n";

test("the paper prompt carries the full text, and keeps the researcher's own material apart", () => {
  assert.equal(fulltextBody(FULLTEXT), "<!-- page 1 -->\n\nIntro text.\n\n<!-- page 2 -->\n\nResults text.");
  const { prompt, truncated } = buildPaperPrompt({
    entry,
    fulltext: FULLTEXT,
    abstract: "Abstract text.",
    annotations: [{ page: 2, quote: "Results text.", comment: "Check the sample size." }, { page: 1, quote: "Intro text.", comment: "" }],
    myNotes: "My own view.",
    history: [{ role: "user", content: "What is it about?" }, { role: "assistant", content: "Values [p. 1]." }],
    question: "What did they find?"
  });
  assert.equal(truncated, false);
  assert.match(prompt, /cite the page and the passage as \[p\. N, "quote"\]/);
  assert.match(prompt, /5 to 12 consecutive words copied exactly/);
  assert.match(prompt, /## Paper\nTitle: Testing the refined value theory\nAuthors: Lee, Julie A\.; Schwartz, Shalom H\.\nYear: 2019/);
  assert.match(prompt, /## Full text\n<!-- page 1 -->\n\nIntro text\./);
  assert.ok(!prompt.includes("## Abstract"), "with the full text, the abstract is not repeated");
  assert.match(prompt, /- \[p\. 2\] Highlighted: "Results text\."\n  Their comment: Check the sample size\.\n- \[p\. 1\] Highlighted: "Intro text\."/);
  assert.match(prompt, /never as what the paper says/);
  assert.match(prompt, /## The researcher's own notes on this paper\nMy own view\./);
  assert.match(prompt, /## Conversation so far\nResearcher: What is it about\?\n\nYou: Values \[p\. 1\]\.\n\n## Question\nWhat did they find\?$/);
});

test("without full text the prompt says so and forbids page numbers; long texts are cut", () => {
  const { prompt } = buildPaperPrompt({ entry, abstract: "Abstract text.", question: "Methods?" });
  assert.match(prompt, /Only the metadata and the abstract are available/);
  assert.match(prompt, /## Abstract\nAbstract text\./);
  assert.ok(!prompt.includes("## Full text") && !prompt.includes("highlights and comments") && !prompt.includes("Conversation so far"));
  const long = buildPaperPrompt({ entry, fulltext: `<!-- page 1 -->\n\n${"x".repeat(MAX_FULLTEXT_CHARS + 10)}`, question: "?" });
  assert.equal(long.truncated, true);
  assert.match(long.prompt, /the rest of the text was cut for length/);
});

test("page citations become links that open the reader at that page", () => {
  const link = (page, label = `p. ${page}`) => `[${label}](obsidian://rca-pdf?key=lee2019&page=${page})`;
  assert.equal(linkPageCitations("Values are stable [p. 5].", "lee2019"), `Values are stable (${link(5)}).`);
  assert.equal(linkPageCitations("See [pp. 5-7] and [p. 3; p. 9].", "lee2019"), `See (${link(5, "pp. 5–7")}) and (${link(3)}; ${link(9)}).`);
  assert.equal(linkPageCitations("A [link](https://x.org) and [1] stay.", "lee2019"), "A [link](https://x.org) and [1] stay.");
  // With a quote: the link carries it (q), and only the page shows.
  assert.equal(linkPageCitations('Stable [p. 5, "values remained stable over two years"].', "lee2019"),
    "Stable ([p. 5](obsidian://rca-pdf?key=lee2019&page=5&q=values%20remained%20stable%20over%20two%20years)).");
  assert.equal(linkPageCitations('Both [pp. 3–4, "a (b) c"; p. 9, “价值观 稳定”].', "lee2019"),
    "Both ([pp. 3–4](obsidian://rca-pdf?key=lee2019&page=3&q=a%20%28b%29%20c); [p. 9](obsidian://rca-pdf?key=lee2019&page=9&q=%E4%BB%B7%E5%80%BC%E8%A7%82%20%E7%A8%B3%E5%AE%9A)).");
  assert.equal(linkPageCitations('Odd [p. 5, "x"; see "y"] stays.', "lee2019"), 'Odd [p. 5, "x"; see "y"] stays.');
  // The other ways models write pages: bare numbers in a list, and references outside brackets.
  assert.equal(linkPageCitations("Both [p. 4, 6].", "lee2019"), `Both (${link(4)}; ${link(6)}).`);
  assert.equal(linkPageCitations("(p. 6, Table 3) and p. 7:", "lee2019"), `(${link(6)}, Table 3) and ${link(7)}:`);
  assert.equal(linkPageCitations("See http://a.org/p.5 here.", "lee2019"), "See http://a.org/p.5 here.");
});

test("a question about a passage keeps the passage and its page apart from the question", () => {
  const content = quotedQuestion("Because this turned out\nto be the case", 6, "What does this mean?");
  assert.equal(content, "> Because this turned out\n> to be the case\n> (p. 6)\n\nWhat does this mean?");
  assert.deepEqual(splitQuotedQuestion(content), { quote: "Because this turned out\nto be the case", page: 6, question: "What does this mean?" });
  assert.deepEqual(splitQuotedQuestion("Plain question"), { quote: "", page: null, question: "Plain question" });
  const note = renderChatNote(entry, [{ role: "user", content }, { role: "assistant", content: "It means… [p. 6]" }], new Date("2026-09-25T10:30:00Z"));
  assert.match(note, /## What does this mean\?\n\n> Because this turned out\n> to be the case\n> \(\[p\. 6\]\(obsidian:/);
});

test("a conversation saves as a note linked to the reference", () => {
  const note = renderChatNote(entry, [
    { role: "user", content: "What did they find?" },
    { role: "assistant", content: "Support for 19 values [p. 2]." }
  ], new Date("2026-09-25T10:30:00Z"));
  assert.match(note, /^---\nreference: "\[\[ReadCiteAgents\/References\/Items\/lee2019\|lee2019\]\]"\ndate: "2026-09-25 10:30"\n---\n# Questions on lee2019/);
  assert.match(note, /## What did they find\?\n\nSupport for 19 values \(\[p\. 2\]\(obsidian:\/\/rca-pdf\?key=lee2019&page=2\)\)\.\n$/);
});

test("a full text from a Word document is used without page citations", () => {
  const { prompt } = buildPaperPrompt({ entry: { citekey: "wang2024", title: "Working paper" }, fulltext: "---\ncitekey: wang2024\n---\n# Working paper\n\n## Method\n\nN = 1,204.", question: "What is the sample?" });
  assert.match(prompt, /converted from a Word document, so it has no page numbers/);
  assert.doesNotMatch(prompt, /cite the page and the passage/);
  assert.match(prompt, /N = 1,204/);
});

test("the CLI's stream-json output gives the growing answer and the final payload", async () => {
  const { createStreamReader } = await import("../src/ai/cli.js");
  const seen = [];
  const reader = createStreamReader((text) => seen.push(text));
  const delta = (text) => JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "text_delta", text } } });
  const thinking = JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "hmm" } } });
  const lines = [thinking, delta("Values are"), delta(" stable [p. 5]."), JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Values are stable [p. 5]." })].join("\n");
  // Chunks split mid-line, as a pipe delivers them.
  reader.push(lines.slice(0, 150));
  reader.push(lines.slice(150));
  assert.deepEqual(seen, ["Values are", "Values are stable [p. 5]."]);
  assert.equal(reader.finish().result, "Values are stable [p. 5].");
});

test("while streaming, a tool call (web search) is reported and the text before it dropped", async () => {
  const { createStreamReader } = await import("../src/ai/cli.js");
  const seen = [];
  const tools = [];
  const reader = createStreamReader((text) => seen.push(text), (name) => tools.push(name));
  const event = (inner) => JSON.stringify({ type: "stream_event", event: inner });
  const delta = (text) => event({ type: "content_block_delta", delta: { type: "text_delta", text } });
  reader.push([
    delta("Let me search."),
    event({ type: "content_block_start", index: 1, content_block: { type: "server_tool_use", name: "web_search" } }),
    delta("Answer [p. 2]."),
    // A final result that keeps the text from before the search.
    JSON.stringify({ type: "result", is_error: false, result: "Let me search.Answer [p. 2]." })
  ].join("\n") + "\n");
  assert.deepEqual(tools, ["web_search"]);
  assert.deepEqual(seen, ["Let me search.", "Answer [p. 2]."]);
  assert.equal(reader.finish().result, "Answer [p. 2].");
});

test("with web search on, the paper stays first and web content is set apart", () => {
  const off = buildPaperPrompt({ entry, fulltext: FULLTEXT, question: "Q?" }).prompt;
  const on = buildPaperPrompt({ entry, fulltext: FULLTEXT, question: "Q?", web: true }).prompt;
  assert.doesNotMatch(off, /Web search is on/);
  assert.match(on, /Web search is on/);
  assert.match(on, /From the web:/);
});
