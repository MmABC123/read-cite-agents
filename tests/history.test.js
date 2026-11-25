// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import { Modal } from "obsidian";
import assert from "node:assert/strict";
import { ConversationStore, conversationPreview, conversationTitle, historyGroup, newConversation, storableMessages } from "../src/history.js";
import { HistoryModal, filterConversations, formatWhen } from "../src/ui/historyModal.js";
import { callUsage, describeUsage, estimateTokens, usageMeter } from "../src/ai/usage.js";

// The vault adapter, in memory.
function memoryAdapter() {
  const files = new Map();
  const folders = new Set();
  return {
    files,
    exists: async (path) => files.has(path) || folders.has(path),
    mkdir: async (path) => void folders.add(path),
    read: async (path) => files.get(path),
    write: async (path, text) => void files.set(path, text),
    remove: async (path) => void files.delete(path),
    list: async (dir) => ({ files: Array.from(files.keys()).filter((path) => path.startsWith(`${dir}/`)), folders: [] })
  };
}

test("conversations are saved as they go, listed newest first, reopened and deleted", async () => {
  const adapter = memoryAdapter();
  const store = new ConversationStore(adapter, ".obsidian/plugins/rca/history");
  const conversation = newConversation({ kind: "assistant", mode: "agent", scopeKey: "__all__" });
  assert.equal(await store.save(conversation), null, "nothing to save before an answer");
  assert.equal(adapter.files.size, 0);

  conversation.messages.push(
    { mode: "agent", role: "user", content: "Are values stable\nacross adulthood?" },
    { mode: "agent", role: "assistant", content: "Mostly [bardi2009, p. 5].", memory: { findings: [] }, usage: { calls: 3 } },
    { mode: "agent", role: "user", content: "And in children?" },
    { mode: "agent", role: "assistant", content: "Working…", pending: true, working: true }
  );
  const saved = await store.save(conversation);
  assert.equal(saved.title, "Are values stable across adulthood?");
  assert.equal(saved.messages.length, 3, "an answer still on its way is not saved");

  const paper = newConversation({ kind: "paper", citekey: "sagiv2022" });
  paper.messages.push({ role: "user", content: "> a quoted passage\n\nWhat does this mean?" }, { role: "assistant", content: "It means…" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await store.save(paper);

  const list = await store.list();
  assert.deepEqual(list.map((summary) => [summary.kind, summary.title, summary.count]),
    [["paper", "What does this mean?", 1], ["assistant", "Are values stable across adulthood?", 2]]);
  assert.equal(list[1].messages, undefined, "the list leaves the messages out");
  assert.deepEqual((await store.load(conversation.id)).messages[1].usage, { calls: 3 });

  await store.remove(conversation.id);
  assert.deepEqual((await store.list()).map((summary) => summary.id), [paper.id]);
  assert.throws(() => store.pathOf("../x"), /Invalid/);
});

test("titles and stored messages", () => {
  assert.equal(conversationTitle([]), "(no question)");
  assert.equal(conversationTitle([{ role: "user", content: "x".repeat(100) }]).length, 80);
  assert.deepEqual(storableMessages([{ role: "assistant", content: "a", streamed: "a" }]), [{ role: "assistant", content: "a" }]);
});

test("usage: exact when the AI reports it, estimated otherwise, added up per answer", () => {
  const exact = callUsage({ usage: { input_tokens: 1000, cache_read_input_tokens: 20000, output_tokens: 300 }, modelUsage: { "claude-sonnet": { contextWindow: 200000 } } }, "ignored");
  assert.deepEqual(exact, { input: 21000, output: 300, exact: true, contextWindow: 200000 });
  const estimated = callUsage({ result: "abcdefgh" }, "价值观abcd");
  assert.deepEqual(estimated, { input: 4, output: 2, exact: false, contextWindow: null });
  assert.equal(estimateTokens("价值观abcd"), 4);

  const meter = usageMeter();
  meter.add(exact);
  meter.add({ input: 50000, output: 500, exact: false, contextWindow: null });
  const total = meter.total();
  assert.deepEqual(total, { calls: 2, input: 71000, output: 800, peak: 50000, exact: false, contextWindow: 200000 });
  const { share, text, title } = describeUsage(total, 128000);
  assert.equal(share, 0.25, "the context the AI reported wins over the setting");
  assert.equal(text, "≈50k / 200k context (25%) · 2 AI calls · ≈71k in, 800 out");
  assert.match(title, /Estimated from the text/);
  assert.equal(describeUsage({ calls: 1, input: 9500, output: 10, peak: 9500, exact: true, contextWindow: null }, 200000).text, "9.5k / 200k context (5%) · 1 AI call · 9.5k in, 10 out");
});

test("conversations can be renamed, keep the name when saved again, and go to the trash", async () => {
  const adapter = memoryAdapter();
  const trashed = [];
  adapter.trashSystem = async (path) => {
    trashed.push(path);
    adapter.files.delete(path);
    return true;
  };
  const store = new ConversationStore(adapter, "h");
  const conversation = newConversation({ kind: "assistant", mode: "agent" });
  conversation.messages.push({ role: "user", content: "Are values stable?" }, { role: "assistant", content: "**Mostly** [bardi2009, p. 5, \"stable\"], with change." });
  await store.save(conversation);
  assert.equal(await store.rename(conversation.id, "  Value   stability "), "Value stability");
  assert.equal((await store.list())[0].title, "Value stability");
  assert.equal((await store.list())[0].preview, "Mostly , with change.");
  conversation.customTitle = "Value stability";
  conversation.messages.push({ role: "user", content: "And later?" }, { role: "assistant", content: "Yes." });
  assert.equal((await store.save(conversation)).title, "Value stability", "a saved answer keeps the name");
  assert.equal(await store.rename(conversation.id, ""), "Are values stable?", "an empty name goes back to the first question");
  await store.trash(conversation.id);
  assert.deepEqual(trashed, [`h/${conversation.id}.json`]);
  assert.deepEqual(await store.list(), []);
});

test("the history list: groups by date, filters, and short times", () => {
  const now = new Date(2026, 10, 15, 18, 0);
  assert.equal(historyGroup(new Date(2026, 10, 15, 9, 0), now), "Today");
  assert.equal(historyGroup(new Date(2026, 10, 14, 23, 0), now), "Yesterday");
  assert.equal(historyGroup(new Date(2026, 10, 10), now), "Previous 7 days");
  assert.equal(historyGroup(new Date(2026, 9, 25), now), "Previous 30 days");
  assert.equal(historyGroup(new Date(2026, 7, 3), now), "August 2026");
  assert.equal(formatWhen(new Date(2026, 10, 3), now), "Nov 3");
  assert.equal(formatWhen(new Date(2025, 10, 3), now), "Nov 3, 2025");
  assert.equal(conversationPreview([{ role: "assistant", content: "x".repeat(200) }]).length, 160);

  const summaries = [
    { id: "a", kind: "assistant", title: "Value stability", preview: "Rank-order stability is high" },
    { id: "b", kind: "paper", citekey: "bardi2009structure", title: "What is the sample?", preview: "Four studies" },
    { id: "c", kind: "paper", citekey: "sagiv2022", title: "Main finding", preview: "" }
  ];
  const ids = (options) => filterConversations(summaries, options).map((summary) => summary.id);
  assert.deepEqual(ids({}), ["a", "b", "c"]);
  assert.deepEqual(ids({ kind: "paper" }), ["b", "c"]);
  assert.deepEqual(ids({ query: "rank stability" }), ["a"], "searches the first answer too");
  assert.deepEqual(ids({ query: "structure of value change", paperTitle: () => "" }), []);
  assert.deepEqual(ids({ query: "structure", paperTitle: (citekey) => (citekey === "bardi2009structure" ? "The structure of intraindividual value change" : "") }), ["b"], "searches the paper's title");
  assert.deepEqual(ids({ citekey: "sagiv2022" }), ["c"]);
});

test("the history window keeps Modal's own open(), so the Conversations button opens it", () => {
  assert.equal(HistoryModal.prototype.open, Modal.prototype.open);
  assert.equal(typeof HistoryModal.prototype.openSummary, "function");
});
