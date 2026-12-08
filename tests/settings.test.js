import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, OBSOLETE_SETTINGS } from "../src/constants.js";
import { renderAiSettings, renderModelSettings } from "../src/ui/settings/ai.js";
import { renderCodexSettings } from "../src/ui/settings/codex.js";
import { renderConnectorSettings } from "../src/ui/settings/connector.js";
import { renderFulltextOptions, renderFulltextSettings } from "../src/ui/settings/fulltext.js";
import { renderLibrarySettings } from "../src/ui/settings/library.js";
import { renderReaderSettings } from "../src/ui/settings/reader.js";
import { renderWordSettings } from "../src/ui/settings/word.js";

// A container that records the headings and texts it is given.
function container(texts = []) {
  const el = {
    texts,
    createEl: (tag, options = {}) => {
      if (options.text) texts.push(options.text);
      return container(texts);
    },
    createDiv: (options = {}) => el.createEl("div", options),
    createSpan: (options = {}) => el.createEl("span", options)
  };
  return el;
}

test("every settings section renders on its own", () => {
  const plugin = {
    settings: { ...DEFAULT_SETTINGS },
    isEnabled: () => true,
    saveSettings: async () => {},
    wordServer: { certificate: null },
    connectorServer: { running: false },
    chatgpt: { status: async () => null, models: async () => [] },
    apiKeys: { openai: { status: async () => null }, openrouter: { status: async () => null } }
  };
  const checks = {
    chatgpt: async () => null,
    apiKey: async () => null,
    apiModels: async () => [{ id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash" }],
    cli: async () => null,
    wordTrust: async () => null,
    codex: async () => ({ configPath: "~/.codex/config.toml", entry: null, current: false, node: null, toml: "", command: "" })
  };
  const context = { app: {}, plugin, refresh: () => {}, checks };
  const headings = [];
  for (const render of [renderAiSettings, renderFulltextSettings, renderWordSettings, renderConnectorSettings, renderCodexSettings, renderReaderSettings, renderModelSettings, renderFulltextOptions, renderLibrarySettings]) {
    const el = container();
    render(el, context);
    headings.push(el.texts[0]);
  }
  assert.deepEqual(headings, ["AI", "Full text (Docling)", "Word citations", "Browser extension", "AI apps (MCP)", "Reading", "Models", "Full text", "Reference library"]);
  // The AI sections with Claude Code and with an OpenAI API key, not the default ChatGPT, too.
  for (const aiProvider of ["claude", "openai", "openrouter"]) {
    const other = { ...context, plugin: { ...plugin, settings: { ...plugin.settings, aiProvider } } };
    const ai = container();
    renderAiSettings(ai, other);
    assert.equal(ai.texts[0], "AI");
    const models = container();
    renderModelSettings(models, other);
    // With an API key the models are chosen in the AI section, not under Advanced.
    assert.equal(models.texts[0], aiProvider === "claude" ? "Models" : undefined);
  }
});

test("the settings no longer ask for the AI's context window", () => {
  assert.ok(!("aiContextWindow" in DEFAULT_SETTINGS));
  assert.ok(OBSOLETE_SETTINGS.includes("aiContextWindow"));
});

test("the full-text section has no knowledge libraries or search index", () => {
  const plugin = { settings: { ...DEFAULT_SETTINGS }, isEnabled: () => true, saveSettings: async () => {} };
  const el = container();
  renderFulltextSettings(el, { app: {}, plugin, refresh: () => {} });
  renderFulltextOptions(el, { app: {}, plugin, refresh: () => {} });
  assert.doesNotMatch(el.texts.join(" "), /Sources|knowledge librar|index/i);
});

test("cleaning old settings never removes a current one", () => {
  assert.deepEqual(OBSOLETE_SETTINGS.filter((key) => key in DEFAULT_SETTINGS), []);
  assert.ok(OBSOLETE_SETTINGS.includes("embeddingApiKey") && OBSOLETE_SETTINGS.includes("collectionLibraries"));
});
