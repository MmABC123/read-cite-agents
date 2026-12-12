// Sample data: the papers, answers and questions here are made up (see tests/README.md).
// Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_REPLY_QUOTE_CHARS, answerNumbers, cleanQuote, historyLine, makeReplyQuote, numberAnswers, questionWithReplyQuote, quotePreview, replyQuoteLabel, replyQuoteNote, wordEnd, wordStart
} from "../src/ai/replyQuote.js";
import { buildPaperPrompt, renderChatNote } from "../src/literature/paperChat.js";
import { agentHistory, buildAnswerPrompt, buildScreenPrompt } from "../src/agent/recall.js";
import { emptyMemory, renderResearchNote } from "../src/agent/researchAgent.js";
import { ConversationStore, newConversation } from "../src/history.js";

const entry = {
  citekey: "doe2024",
  title: "Commuting by bike and morning mood",
  authors: ["Doe, Jane"],
  year: 2024,
  file: { path: "ReadCiteAgents/References/Items/doe2024.md" }
};
const conversation = [
  { role: "user", content: "What did they find?" },
  { role: "assistant", content: "Cyclists reported better mood [p. 3, \"cyclists reported higher morning mood scores\"]." },
  { role: "user", content: "And the sample?" },
  { role: "assistant", content: "Could not get an answer: offline", error: true },
  { role: "user", content: "And the sample?" },
  { role: "assistant", content: "**120 office workers** in one city, followed for six weeks [p. 2, \"we followed 120 office workers\"]." }
];

test("answers are numbered in order, errors included, so the numbers match what the chat shows", () => {
  assert.deepEqual(answerNumbers(conversation), [null, 1, null, 2, null, 3]);
  const numbered = numberAnswers(conversation);
  assert.equal(numbered[5].answer, 3);
  assert.equal(conversation[5].answer, undefined, "the messages themselves are left alone");
  assert.equal(numbered[0], conversation[0]);
});

test("a quote is tidied, and needs an answer number and some text", () => {
  assert.equal(cleanQuote("  120 office  workers \n\n\n\n in one city "), "120 office workers\n\nin one city");
  assert.deepEqual(makeReplyQuote(3, " 120 office workers "), { answer: 3, text: "120 office workers", whole: false });
  assert.deepEqual(makeReplyQuote(1, "All of it", { whole: true }), { answer: 1, text: "All of it", whole: true });
  assert.equal(makeReplyQuote(0, "x"), null);
  assert.equal(makeReplyQuote(2, "   "), null);
  assert.equal(replyQuoteLabel({ answer: 3, whole: false }), "Answer 3");
  assert.equal(replyQuoteLabel({ answer: 1, whole: true }), "Answer 1 (whole)");
});

test("a selection's ends that cut a word take the whole word, except in Chinese", () => {
  const text = "Evidence for older adults is limited";
  assert.equal(wordStart(text, 5), 0, "“ence” → “Evidence”");
  assert.equal(wordEnd(text, 33), 36, "“limi” → “limited”");
  assert.equal(wordStart(text, 9), 9, "at a word's start already");
  assert.equal(wordEnd(text, 8), 8, "at a word's end already");
  assert.equal(wordStart("睡眠剥夺损害记忆", 2), 2);
  assert.equal(wordEnd("睡眠剥夺损害记忆", 6), 6);
});

test("a whole answer shows as plain text in its quote", () => {
  assert.equal(
    quotePreview("**Two studies agree.** Mood rose [doe2024, p. 3, \"mood scores rose\"].\n\n### Measures\n\n- A *diary* and a [scale](https://example.org) (p. 4)"),
    "Two studies agree. Mood rose.\nMeasures\n• A diary and a scale (p. 4)"
  );
});

test("the question names the answer it follows up and carries the quoted words", () => {
  const replyTo = makeReplyQuote(3, "120 office workers\nin one city");
  const question = questionWithReplyQuote("Why only one city?", replyTo);
  assert.match(question, /^The researcher is following up on part of your answer 3 in this conversation\./);
  assert.match(question, /answer about what these words say and mean in that answer/);
  assert.match(question, /Quoted from your answer 3:\n\n> 120 office workers\n> in one city\n\nTheir question:\nWhy only one city\?$/);
  assert.match(questionWithReplyQuote("Say more", makeReplyQuote(1, "Cyclists did better.", { whole: true })), /^The researcher is replying to your answer 1 in this conversation \(quoted in full below\)/);
  assert.equal(questionWithReplyQuote(" Plain question ", null), "Plain question");
  const long = questionWithReplyQuote("?", makeReplyQuote(2, "y".repeat(MAX_REPLY_QUOTE_CHARS + 50), { whole: true }));
  assert.ok(long.includes(`> ${"y".repeat(MAX_REPLY_QUOTE_CHARS)}…`) && !long.includes("y".repeat(MAX_REPLY_QUOTE_CHARS + 1)));
});

test("in the conversation the model is given, answers carry their numbers and follow-ups what they quoted", () => {
  assert.equal(historyLine({ role: "assistant", content: "A", answer: 2 }), "You (answer 2): A");
  assert.equal(historyLine({ role: "assistant", content: "A" }, { you: "Assistant" }), "Assistant: A");
  assert.equal(historyLine({ role: "user", content: "Why?", replyTo: { answer: 2, text: "only  one\ncity", whole: false } }), "Researcher (following up your answer 2, about “only one city”): Why?");
  assert.equal(historyLine({ role: "user", content: "More?", replyTo: { answer: 1, text: "All", whole: true } }), "Researcher (following up your answer 1): More?");
  assert.equal(historyLine({ role: "user", content: "abcdef" }, { max: 3 }), "Researcher: abc…");
});

test("Ask this paper: the prompt numbers the answers and asks about the quoted part", () => {
  const replyTo = makeReplyQuote(3, "120 office workers");
  const history = numberAnswers(conversation).filter((message) => !message.error);
  const { prompt } = buildPaperPrompt({ entry, fulltext: "<!-- page 1 -->\n\nText.", history, question: "Is that enough?", replyTo });
  assert.match(prompt, /You \(answer 1\): Cyclists reported better mood/);
  assert.match(prompt, /You \(answer 3\): \*\*120 office workers\*\*/);
  assert.ok(!prompt.includes("offline"), "the failed answer is left out");
  assert.match(prompt, /## Question\nThe researcher is following up on part of your answer 3[\s\S]*> 120 office workers\n\nTheir question:\nIs that enough\?$/);
  // A passage from the PDF and a quoted answer together.
  const both = buildPaperPrompt({ entry, history, question: "> a passage\n> (p. 2)\n\nSame?", replyTo }).prompt;
  assert.match(both, /Their question:\n> a passage\n> \(p\. 2\)\n\nSame\?$/);
});

test("Ask this paper: a saved conversation shows what each follow-up quoted", () => {
  const messages = [...conversation.filter((message) => !message.error), { role: "user", content: "Is that enough?", replyTo: makeReplyQuote(3, "120 office workers") }, { role: "assistant", content: "Probably not." }];
  const note = renderChatNote(entry, messages, new Date(2026, 11, 1, 9, 0));
  assert.match(note, /## Is that enough\?\n\n> \[!quote\] Re: Answer 3\n> 120 office workers\n\nProbably not\./);
  assert.equal(replyQuoteNote({ answer: 2, text: "a\nb", whole: true }), "> [!quote] Re: Answer 2 (whole)\n> a\n> b");
});

test("the Agent: the history keeps the numbers and quotes, and both prompts carry the follow-up", () => {
  const messages = [
    { role: "user", content: "Does cycling help mood?" },
    { role: "assistant", content: "Yes, in two studies [doe2024, p. 3]." },
    { role: "user", content: "Which measures?" },
    { role: "assistant", content: "Error: offline" },
    { role: "user", content: "Which measures?", replyTo: makeReplyQuote(1, "in two studies") },
    { role: "assistant", content: "A mood scale and a diary." }
  ];
  const history = agentHistory(messages);
  assert.deepEqual(history, [
    { role: "user", content: "Does cycling help mood?" },
    { role: "assistant", content: "Yes, in two studies [doe2024, p. 3].", answer: 1 },
    { role: "user", content: "Which measures?", replyTo: { answer: 1, text: "in two studies", whole: false } },
    { role: "assistant", content: "A mood scale and a diary.", answer: 3 }
  ]);
  const question = questionWithReplyQuote("Were they validated?", makeReplyQuote(3, "a diary"));
  const screen = buildScreenPrompt({ documents: [], question, history });
  assert.match(screen, /Assistant \(answer 1\): Yes, in two studies/);
  assert.match(screen, /Researcher \(following up your answer 1, about “in two studies”\): Which measures\?/);
  assert.match(screen, /## Question\nThe researcher is following up on part of your answer 3[\s\S]*> a diary\n\nTheir question:\nWere they validated\?/);
  const answer = buildAnswerPrompt({ question, history, read: [], abstracts: [] });
  assert.match(answer, /## Question\nThe researcher is following up on part of your answer 3/);
});

test("the Agent: a research note shows the quoted answer under the question", () => {
  const note = renderResearchNote({ question: "Were they validated?", replyTo: makeReplyQuote(3, "a diary"), answer: "Partly.", memory: emptyMemory(), date: new Date(2026, 11, 1, 9, 0) });
  assert.match(note, /# Were they validated\?\n\n> \[!quote\] Re: Answer 3\n> a diary\n\n## Answer\n\nPartly\./);
});

test("a follow-up's quote is saved with the conversation and read back", async () => {
  const files = new Map();
  const adapter = {
    exists: async (path) => path === "history" || files.has(path),
    mkdir: async () => {},
    write: async (path, text) => void files.set(path, text),
    read: async (path) => files.get(path),
    list: async () => ({ files: [...files.keys()], folders: [] }),
    remove: async (path) => void files.delete(path)
  };
  const store = new ConversationStore(adapter, "history");
  const chat = newConversation({ kind: "paper", citekey: "doe2024" });
  chat.messages.push(...conversation.slice(0, 2), { role: "user", content: "Higher than what?", replyTo: makeReplyQuote(1, "better mood") }, { role: "assistant", content: "Than drivers." });
  await store.save(chat);
  const loaded = await store.load(chat.id);
  assert.deepEqual(loaded.messages[2].replyTo, { answer: 1, text: "better mood", whole: false });
});
