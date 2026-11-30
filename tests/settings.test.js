import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, OBSOLETE_SETTINGS } from "../src/constants.js";
import { renderAiSettings } from "../src/ui/settings/ai.js";
import { renderCodexSettings } from "../src/ui/settings/codex.js";
import { renderFulltextSettings } from "../src/ui/settings/fulltext.js";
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

test("every module's settings section renders on its own", () => {
  const plugin = {
    settings: { ...DEFAULT_SETTINGS },
    isEnabled: () => true,
    saveSettings: async () => {},
    wordServer: { certificate: null },
    chatgpt: { status: async () => null, models: async () => [] }
  };
  const context = { app: {}, plugin, refresh: () => {} };
  const headings = [];
  for (const render of [renderLibrarySettings, renderReaderSettings, renderFulltextSettings, renderAiSettings, renderWordSettings, renderCodexSettings]) {
    const el = container();
    render(el, context);
    headings.push(el.texts[0]);
  }
  assert.deepEqual(headings, ["Reference library", "PDF reader", "Full-text conversion (Docling)", "AI", "Word citations", "Codex"]);
  // The AI section with Claude Code, not the default ChatGPT, too.
  const el = container();
  renderAiSettings(el, { ...context, plugin: { ...plugin, settings: { ...plugin.settings, aiProvider: "claude" } } });
  assert.equal(el.texts[0], "AI");
});

test("the full-text section has no knowledge libraries or search index", () => {
  const plugin = { settings: { ...DEFAULT_SETTINGS }, isEnabled: () => true, saveSettings: async () => {} };
  const el = container();
  renderFulltextSettings(el, { app: {}, plugin, refresh: () => {} });
  assert.doesNotMatch(el.texts.join(" "), /Sources|knowledge librar|index/i);
});

test("cleaning old settings never removes a current one", () => {
  assert.deepEqual(OBSOLETE_SETTINGS.filter((key) => key in DEFAULT_SETTINGS), []);
  assert.ok(OBSOLETE_SETTINGS.includes("embeddingApiKey") && OBSOLETE_SETTINGS.includes("collectionLibraries"));
});
