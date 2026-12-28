import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { extensionFolder, refreshExtension, saveExtension } from "../src/connector/extensionFolder.js";

const SOURCE = "integrations/browser/extension";
const tempFolder = async () => path.join(await fs.mkdtemp(path.join(os.tmpdir(), "rca-extension-")), "rca-browser");
const manifestIn = async (folder) => JSON.parse(await fs.readFile(path.join(folder, "manifest.json"), "utf8"));

test("the extension is saved whole, with the plugin's version", async () => {
  const folder = await saveExtension("3.4.5", await tempFolder());
  const names = async (dir) => (await fs.readdir(dir, { recursive: true })).filter((name) => !path.basename(name).startsWith(".")).sort();
  assert.deepEqual(await names(folder), await names(SOURCE));
  for (const name of ["popup.js", path.join("icons", "icon128.png")]) {
    assert.deepEqual(await fs.readFile(path.join(folder, name)), await fs.readFile(path.join(SOURCE, name)), name);
  }
  assert.deepEqual(await manifestIn(folder), { ...(await manifestIn(SOURCE)), version: "3.4.5" });
});

test("after an update of the plugin the folder is brought up to date", async () => {
  const folder = await saveExtension("2.9.0", await tempFolder());
  await fs.writeFile(path.join(folder, "popup.js"), "// old");
  assert.equal(await refreshExtension("2.10.0", folder), true);
  assert.equal((await manifestIn(folder)).version, "2.10.0");
  assert.equal(await fs.readFile(path.join(folder, "popup.js"), "utf8"), await fs.readFile(path.join(SOURCE, "popup.js"), "utf8"));
});

test("the folder is left alone at the same version, or when another vault's plugin is newer", async () => {
  const folder = await saveExtension("2.10.0", await tempFolder());
  assert.equal(await refreshExtension("2.10.0", folder), false);
  assert.equal(await refreshExtension("2.9.9", folder), false);
  assert.equal((await manifestIn(folder)).version, "2.10.0");
});

test("nothing is written for someone who never asked for the extension", async () => {
  const folder = await tempFolder();
  assert.equal(await refreshExtension("2.10.0", folder), false);
  await assert.rejects(fs.stat(folder), { code: "ENOENT" });
});

test("the folder is outside the vault, next to the certificate", () => {
  assert.equal(extensionFolder("darwin", "/Users/sample", {}), path.join("/Users/sample", "Library", "Application Support", "ReadCiteAgents", "browser-extension", "rca-browser"));
});
