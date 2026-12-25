import { test } from "node:test";
import assert from "node:assert/strict";
import { chatChoice, chatSettings, forgetModelLists, menuModels, modelText, modelUsed, providerModels, searchModels, withRecent } from "../src/ai/chatModel.js";
import { providerConfig } from "../src/ai/providers.js";
import { DEFAULT_SETTINGS } from "../src/constants.js";

const SETTINGS = { ...DEFAULT_SETTINGS, chatgptModel: "gpt-main", chatgptEffort: "high", chatgptFastModel: "gpt-fast", openrouterModel: "acme/large", openrouterFastModel: "acme/small", openrouterEffort: "low" };

test("without a choice a chat runs on the settings' main model", () => {
  assert.equal(chatChoice(SETTINGS, "agentChatModel"), null);
  assert.equal(chatSettings(SETTINGS, null), SETTINGS);
  assert.deepEqual(modelUsed(SETTINGS), { provider: "chatgpt", model: "gpt-main", effort: "high" });
  const agentChatModel = { provider: "openrouter", model: "acme/other", effort: "low" };
  assert.equal(chatChoice({ ...SETTINGS, agentChatModel }, "agentChatModel"), null, "made for another provider than the settings' one");
  assert.equal(chatChoice({ ...SETTINGS, aiProvider: "openrouter", agentChatModel }, "agentChatModel"), agentChatModel, "it counts again with that provider");
});

test("a choice changes the model and effort of that chat only", () => {
  const own = { ...SETTINGS, aiProvider: "openrouter" };
  const choice = { provider: "openrouter", model: "acme/other", effort: "medium" };
  const settings = chatSettings(own, choice);
  assert.deepEqual(modelUsed(settings), choice);
  assert.equal(providerConfig(settings, undefined, { role: "fast" }).model, "acme/small", "papers are read with the settings' fast model");
  assert.equal(own.openrouterModel, "acme/large");
  assert.equal(modelText(choice), "other · medium");
  assert.equal(modelUsed(chatSettings(own, { ...choice, effort: "max" })).effort, "low", "a level the provider lacks: its own setting");
});

test("recent models: newest first, once each, a few", () => {
  let recent = [];
  for (const model of ["a", "b", "a", "c", "d", "e", "f", "g"]) recent = withRecent(recent, { provider: "openrouter", model, effort: "low" });
  assert.deepEqual(recent.map(({ model }) => model), ["g", "f", "e", "d", "c", "a"]);
});

test("the menu lists a short list whole, of a long one the settings' and recent models", () => {
  const short = [{ id: "gpt-main", name: "GPT Main" }, { id: "gpt-b", name: "GPT B" }];
  assert.deepEqual(menuModels(SETTINGS, { provider: "chatgpt", models: short }).map(({ name }) => name), ["GPT Main", "GPT B", "gpt-fast"]);
  const long = Array.from({ length: 300 }, (_, index) => ({ id: `acme/m${index}`, name: `M ${index}` }));
  const settings = { ...SETTINGS, recentChatModels: [{ provider: "openrouter", model: "acme/m7" }, { provider: "claude", model: "opus" }] };
  assert.deepEqual(menuModels(settings, { provider: "openrouter", models: long }).map(({ id }) => id), ["acme/large", "acme/small", "acme/m7"]);
});

test("searching: by words, and a model ID typed for a tool that can't list its models", () => {
  const openrouter = { provider: "openrouter", listsAll: true, models: [{ id: "acme/large", name: "Acme Large" }, { id: "other/one", name: "One" }] };
  const claude = { provider: "claude", listsAll: false, models: [{ id: "opus", name: "opus" }] };
  assert.deepEqual(searchModels(openrouter, "large acme").map(({ id }) => id), ["acme/large"]);
  assert.equal(searchModels(openrouter, "").length, 2);
  assert.deepEqual(searchModels(openrouter, "acme/none"), []);
  assert.deepEqual(searchModels(claude, "claude-new-1"), [{ id: "claude-new-1", name: "claude-new-1", typed: true }]);
  assert.equal(searchModels(claude, "opus").length, 1);
});

test("only the models of the settings' provider are offered", async () => {
  forgetModelLists();
  const asked = [];
  let answer = async () => [{ id: "acme/large", name: "Acme Large" }];
  const account = (id) => ({ models: () => { asked.push(id); return answer(); } });
  const settings = { ...SETTINGS, aiProvider: "openrouter" };
  const list = { provider: "openrouter", models: [{ id: "acme/large", name: "Acme Large" }], listsAll: true };
  assert.deepEqual(await providerModels(settings, { account }), list);
  assert.deepEqual(await providerModels(settings, { account }), list);
  assert.deepEqual(asked, ["openrouter"], "no other service is asked, and a list is kept for a while");
  assert.deepEqual((await providerModels({ ...SETTINGS, aiProvider: "claude" }, { account })).models.map(({ id }) => id), ["sonnet", "opus", "haiku"]);

  forgetModelLists();
  answer = async () => { throw new Error("offline"); };
  const offline = await providerModels(settings, { account });
  assert.deepEqual(offline, { provider: "openrouter", models: [], listsAll: false });
  assert.deepEqual(menuModels(settings, offline).map(({ id }) => id), ["acme/large", "acme/small"], "the settings' models are there without the list");
});
