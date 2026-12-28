// Without Docling, converting offers to set it up instead of failing for every file. Sample data is
// made up (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Notice } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/constants.js";
import { FulltextConverter, mayHaveMergedNumbers } from "../src/literature/fulltext.js";
import { isDoclingInVenv, isVenvPython, needsDocling, rememberNewerDocling, venvDoclingVersion } from "../src/pdf/docling.js";

const node = () => ({ append() {}, addEventListener() {} });
globalThis.activeDocument ??= { createDocumentFragment: node, createElement: node };

// A home folder of its own: whether this computer has Docling must not matter.
function withHome(run) {
  const home = mkdtempSync(path.join(tmpdir(), "rca-home-"));
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  return Promise.resolve().then(() => run(home)).finally(() => {
    Object.assign(process.env, before);
    if (before.USERPROFILE === undefined) delete process.env.USERPROFILE;
    rmSync(home, { recursive: true, force: true });
  });
}

const makePlugin = () => ({
  settings: { ...DEFAULT_SETTINGS },
  isEnabled: () => true,
  saveSettings: async () => {},
  app: { workspace: { trigger() {} } }
});
const papers = ["rivera2019", "okafor2020", "hart2019"].map((citekey) => ({ citekey, pdf: { path: `${citekey}.pdf` } }));

test("PDFs just added offer the setup once, and nothing is marked as failed", () => withHome(async () => {
  const plugin = makePlugin();
  const converter = new FulltextConverter(plugin);
  Notice.messages.length = 0;
  converter.enqueue(papers, { auto: true });
  assert.equal(converter.statusOf("rivera2019"), "queued");
  await converter.whenIdle();
  assert.equal(Notice.messages.length, 1);
  assert.deepEqual([converter.running, converter.queue.length, converter.status.size], [false, 0, 0]);
  converter.enqueue(papers, { auto: true });
  await converter.whenIdle();
  assert.equal(Notice.messages.length, 1, "not again in this session");
}));

test("Docling counts as installed once its package is in ~/docling-env", () => withHome((home) => {
  const plugin = makePlugin();
  const windows = process.platform === "win32";
  const bin = path.join(home, "docling-env", windows ? "Scripts" : "bin");
  const packages = path.join(home, "docling-env", ...(windows ? ["Lib"] : ["lib", "python3.12"]), "site-packages");
  assert.equal(needsDocling(plugin), true);
  mkdirSync(bin, { recursive: true });
  mkdirSync(path.join(packages, "docling_core-2.50.0.dist-info"), { recursive: true });
  writeFileSync(path.join(bin, windows ? "python.exe" : "python"), "");
  assert.equal(isDoclingInVenv(), false, "still installing");
  mkdirSync(path.join(packages, "docling-2.69.1.dist-info"));
  assert.equal(isDoclingInVenv(), true);
  assert.equal(venvDoclingVersion(), "2.69.1");
  assert.equal(isVenvPython(path.join(bin, "python")), true);
  assert.equal(isVenvPython(path.join(home, "docling-env-2", "bin", "python")), false);
  assert.equal(needsDocling(plugin), false);
}));

test("full texts that a newer Docling may have made are found", async () => {
  const plugin = makePlugin();
  const made = (fulltextDocling, more = {}) => ({ citekey: "rivera2019", pdf: {}, fulltext: {}, fulltextFrom: "pdf", fulltextDocling, ...more });
  assert.equal(mayHaveMergedNumbers(made(""), plugin.settings), false, "no newer Docling was ever here");
  await rememberNewerDocling(plugin, "2.69.1");
  assert.equal(plugin.settings.doclingNewer, "");
  await rememberNewerDocling(plugin, "2.159.2");
  assert.equal(plugin.settings.doclingNewer, "2.159.2");
  assert.equal(mayHaveMergedNumbers(made(""), plugin.settings), true);
  assert.equal(mayHaveMergedNumbers(made("2.69.1"), plugin.settings), false, "converted again");
  assert.equal(mayHaveMergedNumbers(made("2.159.2"), DEFAULT_SETTINGS), true);
  assert.equal(mayHaveMergedNumbers(made("", { fulltextFrom: "word" }), plugin.settings), false, "Word files aren't read that way");
  assert.equal(mayHaveMergedNumbers(made("", { fulltext: null }), plugin.settings), false);
});

test("a conversion by a newer Docling says so once per session", () => {
  const converter = new FulltextConverter(makePlugin());
  assert.equal(converter.newerNote(false), "");
  assert.match(converter.newerNote(true), /numbers in tables together/);
  assert.equal(converter.newerNote(true), "");
});
