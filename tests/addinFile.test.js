// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { ADDIN_FILE_NAME, addinFilePath, macAddinFolder, showAddinFile } from "../src/word/addinFile.js";

const MANIFEST = "<OfficeApp><Id>00000000-1111-2222-3333-444444444444</Id></OfficeApp>";
const tempHome = () => fs.mkdtemp(path.join(os.tmpdir(), "rca-addin-"));
const recorder = (failing = () => false) => {
  const calls = [];
  return { calls, exec: async (file, args) => (calls.push([file, ...args]), { ok: !failing(args), output: "" }) };
};

test("on macOS the add-in file is saved and shown in Finder with Word's add-in folder", async () => {
  const home = await tempHome();
  const { calls, exec } = recorder();
  const { file, needsFolder } = await showAddinFile(MANIFEST, { platform: "darwin", home, env: {}, exec });
  assert.equal(file, addinFilePath("darwin", home, {}));
  assert.equal(path.basename(file), ADDIN_FILE_NAME);
  assert.equal(await fs.readFile(file, "utf8"), MANIFEST);
  assert.equal(needsFolder, false);
  assert.deepEqual(calls, [["open", macAddinFolder(home)], ["open", "-R", file]]);
});

test("without Word's wef folder, Finder shows the folder to make it in", async () => {
  const home = await tempHome();
  const { calls, exec } = recorder((args) => args[0] === macAddinFolder(home));
  const { needsFolder } = await showAddinFile(MANIFEST, { platform: "darwin", home, env: {}, exec });
  assert.equal(needsFolder, true);
  assert.deepEqual(calls[1], ["open", path.dirname(macAddinFolder(home))]);
});

test("on Windows it is shown selected in File Explorer", async () => {
  const home = await tempHome();
  const env = { APPDATA: path.join(home, "AppData") };
  const { calls, exec } = recorder(() => true);
  const { file } = await showAddinFile(MANIFEST, { platform: "win32", home, env, exec });
  assert.equal(file, path.join(home, "AppData", "ReadCiteAgents", "word-addin", ADDIN_FILE_NAME));
  assert.deepEqual(calls, [["explorer.exe", `/select,${file}`]]);
});

test("other systems are told the add-in is for macOS and Windows", async () => {
  await assert.rejects(showAddinFile(MANIFEST, { platform: "linux" }), /macOS and Windows/);
});
