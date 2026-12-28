import test from "node:test";
import assert from "node:assert/strict";
import { FEATURES, NEW_INSTALL_SWITCHES, activeFeatures, cleanSwitches, isFeatureOn, isModuleOn, switchFeature, switchModule } from "../src/modules.js";

test("everything is on by default, and the reader is part of the core", () => {
  assert.deepEqual([...activeFeatures({})], FEATURES);
  assert.equal(isFeatureOn({ reader: false }, "reader"), true, "the reader can't be switched off");
  assert.equal(isFeatureOn({}, "nope"), false, "unknown ids are off");
});

test("a new install starts without the features that connect other apps", () => {
  const on = activeFeatures(NEW_INSTALL_SWITCHES);
  for (const id of ["word", "browser", "codex"]) assert.equal(on.has(id), false, id);
  for (const id of ["reader", "fulltext", "ai", "agent"]) assert.equal(on.has(id), true, id);
  assert.deepEqual([...activeFeatures(switchFeature(NEW_INSTALL_SWITCHES, "word", true))].filter((id) => ["word", "browser", "codex"].includes(id)), ["word"]);
});

test("a feature is on when its module is on and its own switch isn't off", () => {
  assert.equal(isFeatureOn({ ai: false }, "agent"), false, "the AI features need AI");
  assert.equal(isFeatureOn({ ai: false }, "paperChat"), false);
  assert.equal(isFeatureOn({}, "rag"), false, "semantic search was removed");
  assert.equal(isFeatureOn({ agent: false }, "agent"), true, "AI is one switch: its features have none of their own");
  assert.equal(isFeatureOn({}, "searchProfiles"), true);
  assert.equal(isFeatureOn({ integrations: false }, "word"), false);
  assert.equal(isFeatureOn({ word: false }, "codex"), true);
  assert.equal(isFeatureOn({}, "mcp"), false, "Claude Desktop needs no switch: it runs its own extension");
  assert.equal(isModuleOn({ word: false, codex: false }, "integrations"), true, "older settings: the module stays on, its options off");
});

test("switching only changes the one switch", () => {
  const off = switchModule({}, "word", false);
  assert.deepEqual(off, { word: false });
  assert.deepEqual(switchModule(off, "word", true), {});
  assert.equal(isFeatureOn(switchModule({ ai: false }, "ai", true), "paperChat"), true);
});

test("switching an integration on in a switched-off Integrations module keeps the others off", () => {
  const next = switchFeature({ integrations: false }, "word", true);
  assert.equal(isFeatureOn(next, "word"), true);
  assert.equal(isFeatureOn(next, "browser"), false);
  assert.equal(isFeatureOn(next, "codex"), false);
  assert.deepEqual(switchFeature({}, "word", false), { word: false });
  assert.deepEqual(switchFeature({ ai: false }, "ai", true), {}, "a module's base feature is the module's switch");
});

test("old switches of the AI features and of removed features are dropped", () => {
  assert.deepEqual(cleanSwitches({ ai: false, agent: false, paperChat: false, mcp: false, rag: false, word: false }), { ai: false, word: false });
});
