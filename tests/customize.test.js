// Sample data: the paths here are made up (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { customizeInstructions, REPOSITORY_URL } from "../src/customize.js";

test("the instructions for an AI make the change as a copy that updates leave alone", () => {
  const text = customizeInstructions({ version: "9.1.0", id: "rca", pluginDir: "/Users/sam/Vault/.obsidian/plugins/rca", vaultPath: "/Users/sam/Vault" });
  assert.match(text, /version 9\.1\.0/);
  assert.match(text, /Vault: \/Users\/sam\/Vault/);
  assert.ok(text.includes(`${REPOSITORY_URL} (tag 9.1.0 is this version)`));
  assert.match(text, /check out tag 9\.1\.0/);
  assert.match(text, /never in a built main\.js/);
  assert.match(text, /\/Users\/sam\/Vault\/\.obsidian\/plugins\/rca-custom/);
  assert.match(text, /"id" changed to "rca-custom"/);
  assert.match(text, /not data\.json or history\/ in \/Users\/sam\/Vault\/\.obsidian\/plugins\/rca\./);
  assert.match(text, /Don't push or publish anything/);
  assert.match(text, /turn off Read Cite \+ Agents, turn on Read Cite \+ Agents \(my copy\)/);
  assert.ok(text.endsWith("The change I want:\n"));
});

test("a copy already in use is changed in place", () => {
  const text = customizeInstructions({ version: "9.1.0", id: "rca-custom", pluginDir: "/Users/sam/Vault/.obsidian/plugins/rca-custom", vaultPath: "/Users/sam/Vault" });
  assert.match(text, /in my own copy of it/);
  assert.match(text, /My copy of the plugin: \/Users\/sam\/Vault\/\.obsidian\/plugins\/rca-custom \(id "rca-custom"\)/);
  assert.match(text, /Keep its manifest\.json id \("rca-custom"\)/);
  assert.doesNotMatch(text, /"id" changed to/);
});
