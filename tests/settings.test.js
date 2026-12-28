import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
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
    empty() {},
    addClass() {},
    appendText: (text) => void texts.push(text),
    createEl: (tag, options = {}) => {
      if (options.text) texts.push(options.text);
      return container(texts);
    },
    createDiv: (options = {}) => el.createEl("div", options),
    createSpan: (options = {}) => el.createEl("span", options)
  };
  return el;
}

const context = (settings = {}, plugin = {}) => ({
  app: {},
  refresh: () => {},
  plugin: {
    settings: { ...DEFAULT_SETTINGS, doclingPythonPath: "/opt/docling/bin/python", ...settings },
    isEnabled: () => true,
    saveSettings: async () => {},
    references: { entries: () => [] },
    fulltext: { statusOf: () => null },
    wordServer: { certificate: null },
    connectorServer: { running: false },
    chatgpt: { status: async () => null, models: async () => [] },
    apiKeys: { openai: { status: async () => null }, openrouter: { status: async () => null } },
    ...plugin
  },
  checks: {
    chatgpt: async () => null,
    apiKey: async () => null,
    apiModels: async () => [{ id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash" }],
    cli: async () => null,
    wordTrust: async () => null,
    codex: async () => ({ configPath: "~/.codex/config.toml", entry: null, current: false, node: null, toml: "", command: "" })
  }
});
const rows = (render, ...args) => {
  const el = container();
  render(el, context(...args));
  return el.texts;
};

test("every card's setup renders, starting with what matters most", () => {
  const first = (render, ...args) => rows(render, ...args)[0];
  assert.equal(first(renderAiSettings), "Connect with");
  assert.equal(first(renderFulltextSettings), "Docling's Python");
  assert.equal(first(renderWordSettings), "Certificate");
  assert.equal(first(renderConnectorSettings), "Extension in Chrome or Edge");
  assert.equal(first(renderCodexSettings), "Claude Desktop");
  assert.equal(first(renderReaderSettings), "Open PDFs with");
  assert.equal(first(renderFulltextOptions), "Model download address");
  assert.equal(first(renderLibrarySettings), "Email for metadata lookups");
  // With an API key the models are chosen in the setup itself, not in the fold under it.
  for (const aiProvider of ["chatgpt", "claude", "openai", "openrouter"]) {
    const key = aiProvider.startsWith("open");
    assert.equal(rows(renderAiSettings, { aiProvider }).includes("Main model"), key, aiProvider);
    assert.equal(rows(renderModelSettings, { aiProvider }).includes("Main model"), !key, aiProvider);
  }
});

test("papers that were added before Docling can be converted in one go", () => {
  const entries = [{ citekey: "rivera2019", pdf: {} }, { citekey: "okafor2020", pdf: {} }, { citekey: "hart2019", pdf: {}, fulltext: {} }, { citekey: "moreau2020" }];
  assert.equal(rows(renderFulltextSettings, {}, { references: { entries: () => entries } })[0], "2 papers without full text");
});

// The card with this Docling already checked, as it is after the page's first look.
async function withDocling(version, settings = {}, entries = []) {
  const python = "/opt/docling/bin/python";
  const el = container();
  renderFulltextSettings(el, context(settings, {
    doclingCheck: { python, result: Promise.resolve({ python, version }) },
    references: { entries: () => entries }
  }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return el.texts.join("\n");
}

// A home folder of its own, with this Docling in docling-env ("" for none): what this computer has
// must not matter.
async function withHome(venvVersion, run) {
  const home = mkdtempSync(path.join(tmpdir(), "rca-home-"));
  const windows = process.platform === "win32";
  const env = path.join(home, "docling-env");
  if (venvVersion) {
    mkdirSync(path.join(env, windows ? "Scripts" : "bin"), { recursive: true });
    writeFileSync(path.join(env, windows ? "Scripts/python.exe" : "bin/python"), "");
    mkdirSync(path.join(env, windows ? "Lib" : "lib/python3.12", "site-packages", `docling-${venvVersion}.dist-info`), { recursive: true });
  }
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  try {
    return await run();
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(home, { recursive: true, force: true });
  }
}

test("a newer Docling is changed with a command, or for the checked one already in docling-env", async () => {
  const command = await withHome("", () => withDocling("2.159.2"));
  assert.match(command, /Change to Docling 2\.69\.1/);
  assert.match(command, /docling==2\.69\.1/);
  assert.match(command, /Waiting for Docling 2\.69\.1/);
  assert.match(await withHome("2.159.2", () => withDocling("2.159.2")), /Change to Docling 2\.69\.1/, "a newer one there doesn't count");
  const there = await withHome("2.69.1", () => withDocling("2.159.2"));
  assert.match(there, /Use Docling 2\.69\.1/);
  assert.doesNotMatch(there, /docling==/);
});

test("a Docling newer than the checked one comes with a warning, then the papers to convert again", () => withHome("", async () => {
  const old = { citekey: "rivera2019", pdf: {}, fulltext: {}, fulltextFrom: "pdf", fulltextDocling: "" };
  const newer = await withDocling("2.159.2", { doclingNewer: "2.159.2" }, [old]);
  assert.match(newer, /You have Docling 2\.159\.2/);
  assert.match(newer, /the 1 paper it may have affected/);
  assert.doesNotMatch(newer, /paper to convert again/, "only once the version is changed");
  const changed = await withDocling("2.69.1", { doclingNewer: "2.159.2" }, [old, { ...old, citekey: "hart2019", fulltextDocling: "2.69.1" }]);
  assert.match(changed, /1 paper to convert again/);
  assert.doesNotMatch(changed, /You have Docling/);
  assert.doesNotMatch(await withDocling("2.69.1", {}, [old]), /You have Docling|convert again/);
}));

test("the settings no longer ask for the AI's context window", () => {
  assert.ok(!("aiContextWindow" in DEFAULT_SETTINGS));
  assert.ok(OBSOLETE_SETTINGS.includes("aiContextWindow"));
});

test("the full-text section has no knowledge libraries or search index", () => {
  assert.doesNotMatch([...rows(renderFulltextSettings), ...rows(renderFulltextOptions)].join(" "), /Sources|knowledge librar|index/i);
});

test("cleaning old settings never removes a current one", () => {
  assert.deepEqual(OBSOLETE_SETTINGS.filter((key) => key in DEFAULT_SETTINGS), []);
  assert.ok(OBSOLETE_SETTINGS.includes("embeddingApiKey") && OBSOLETE_SETTINGS.includes("collectionLibraries"));
});
