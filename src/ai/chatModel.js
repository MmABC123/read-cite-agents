import { aiAccount } from "./chatgpt.js";
import { AI_PROVIDERS, aiProvider, providerConfig } from "./providers.js";

// Which model a chat (the Agent, Ask this paper) answers with: one of the provider chosen in the
// settings (Connect with). Each chat has its own choice, a setting: null for the main model, or
// { provider, model, effort }, which counts only while that provider is the settings' one. The
// Agent's reading of many papers takes the fast model, as in the settings. The conversation so far
// is part of every prompt, so the choice can change in the middle of one.

const RECENT_LIMIT = 6;

// A saved choice, or null when it is none or was made for another provider than the settings' one.
export function chatChoice(settings, settingKey) {
  const choice = settings?.[settingKey];
  return choice && choice.provider === aiProvider(settings).id && String(choice.model || "").trim() ? choice : null;
}

// The settings to run a chat's request with: its choice in place of the main model and effort.
export function chatSettings(settings, choice) {
  if (!choice) return settings;
  const provider = AI_PROVIDERS[choice.provider];
  const keys = provider.settingsKeys;
  return {
    ...settings,
    [keys.model]: choice.model,
    ...(provider.efforts.includes(choice.effort) ? { [keys.effort]: choice.effort } : {})
  };
}

// What a request with these settings runs on: { provider, model, effort }, kept with the answer.
export function modelUsed(settings) {
  const provider = aiProvider(settings);
  const { model, effort } = providerConfig(settings, provider);
  return { provider: provider.id, model, effort };
}

// "openai/gpt-6.2-sol" → "gpt-6.2-sol": an OpenRouter ID without the company.
export function shortModel(model) {
  return String(model || "").split("/").pop();
}

export function modelText({ model, effort }) {
  return [shortModel(model), effort].filter(Boolean).join(" · ");
}

// The models chosen lately, newest first, with this one: [{ provider, model }].
export function withRecent(recent, { provider, model }) {
  const others = (Array.isArray(recent) ? recent : []).filter((item) => item.provider !== provider || item.model !== model);
  return [{ provider, model }, ...others].slice(0, RECENT_LIMIT);
}

// The models of a provider the menu lists by itself: all of them, but for OpenRouter's hundreds (and
// the command-line tools, which can't list theirs) the ones in the settings and the recent ones.
const MENU_LIMIT = 12;
export function menuModels(settings, { provider: id, models }, choice = null) {
  const provider = AI_PROVIDERS[id];
  const known = new Map(models.map((model) => [model.id, model.name]));
  const keys = provider.settingsKeys;
  const own = [
    choice?.provider === id ? choice.model : "",
    providerConfig(settings, provider).model,
    String(settings[keys.fastModel] || "").trim() || provider.defaultFastModel,
    ...(settings.recentChatModels || []).filter((item) => item.provider === id).map((item) => item.model)
  ].filter(Boolean);
  const ids = models.length > 0 && models.length <= MENU_LIMIT ? [...models.map((model) => model.id), ...own.slice(0, 2)] : own;
  return Array.from(new Set(ids)).map((model) => ({ id: model, name: known.get(model) || model }));
}

// The models (providerModels) by words of their ID or name; with a word that names none of them
// exactly, the word itself as a model ID when the list isn't all there is.
export function searchModels({ models, listsAll }, query) {
  const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
  const found = models.filter((model) => words.every((word) => `${model.id} ${model.name}`.toLowerCase().includes(word)));
  const typed = String(query || "").trim();
  if (!typed || /\s/.test(typed) || listsAll || models.some((model) => model.id === typed)) return found;
  return [...found, { id: typed, name: typed, typed: true }];
}

// --- the provider's models --------------------------------------------------------------------

const CLI_MODELS = {
  claude: ["sonnet", "opus", "haiku"],
  codex: [AI_PROVIDERS.codex.defaultModel, AI_PROVIDERS.codex.defaultFastModel]
};
const KEEP_LIST = 10 * 60 * 1000;
const PATIENCE = 6000;
const lists = new Map(); // provider → { models, at }

// The models of the settings' provider: { provider, models: [{ id, name }], listsAll }. `listsAll`:
// whether they are all it has, so that no other can be typed. Without its list (signed out,
// offline, slow) the menu still offers the models of the settings.
export async function providerModels(settings, { account = aiAccount, now = Date.now } = {}) {
  const { id, account: hasAccount } = aiProvider(settings);
  if (!hasAccount) return { provider: id, models: CLI_MODELS[id].map((model) => ({ id: model, name: model })), listsAll: false };
  const kept = lists.get(id);
  if (kept && now() - kept.at < KEEP_LIST) return { provider: id, models: kept.models, listsAll: true };
  const models = await patiently(Promise.resolve().then(() => account(id).models()));
  if (models.length === 0) return { provider: id, models: [], listsAll: false };
  lists.set(id, { models, at: now() });
  return { provider: id, models, listsAll: true };
}

export function forgetModelLists() {
  lists.clear();
}

function patiently(models) {
  let timer;
  const late = new Promise((resolve) => {
    timer = window.setTimeout(() => resolve([]), PATIENCE);
  });
  return Promise.race([models.catch(() => []), late]).finally(() => window.clearTimeout(timer));
}
