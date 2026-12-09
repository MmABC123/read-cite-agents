import { test } from "node:test";
import assert from "node:assert/strict";
import { filesInFolder, isInsideFolder } from "../src/paths.js";
import { folderNode } from "./helpers.js";

test("a path is inside a folder only below it, not in a folder whose name starts the same", () => {
  assert.ok(isInsideFolder("ReadCiteAgents/References/Items/a.md", "ReadCiteAgents"));
  assert.ok(isInsideFolder("ReadCiteAgents\\References\\a.md", "ReadCiteAgents"));
  assert.ok(!isInsideFolder("ReadCiteAgentsx/a", "ReadCiteAgents"));
  assert.ok(!isInsideFolder("ReadCiteAgents", "ReadCiteAgents"));
});

test("filesInFolder walks one folder, at any depth, keeping the extensions asked for", () => {
  const file = (path) => ({ path, extension: path.split(".").pop() });
  const files = [file("Refs/Items/a.md"), file("Refs/Items/sub/b.md"), file("Refs/Items/c.pdf"), file("Other/d.md")];
  const vault = { getAbstractFileByPath: (path) => files.find((entry) => entry.path === path) || folderNode(files, path) };
  assert.deepEqual(filesInFolder(vault, "Refs/Items", ["md"]).map((entry) => entry.path).sort(), ["Refs/Items/a.md", "Refs/Items/sub/b.md"]);
  assert.deepEqual(filesInFolder(vault, "Refs/Items").length, 3);
  assert.deepEqual(filesInFolder(vault, "Missing"), []);
});
