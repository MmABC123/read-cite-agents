import test from "node:test";
import assert from "node:assert/strict";
import { FEATURES, activeFeatures, isFeatureOn, isModuleOn, switchModule } from "../src/modules.js";

test("everything is on by default, and the reader is part of the core", () => {
  assert.deepEqual([...activeFeatures({})], FEATURES);
  assert.equal(isFeatureOn({ reader: false }, "reader"), true, "the reader can't be switched off");
  assert.equal(isFeatureOn({}, "nope"), false, "unknown ids are off");
});

test("a feature is on when its module is on and its own switch isn't off", () => {
  assert.equal(isFeatureOn({ ai: false }, "agent"), false, "the AI options need AI");
  assert.equal(isFeatureOn({ ai: false }, "paperChat"), false);
  assert.equal(isFeatureOn({}, "rag"), false, "semantic search was removed");
  assert.equal(isFeatureOn({ agent: false }, "agent"), false);
  assert.equal(isFeatureOn({ agent: false }, "paperChat"), true);
  assert.equal(isFeatureOn({ integrations: false }, "word"), false);
  assert.equal(isFeatureOn({ word: false }, "mcp"), true);
  assert.equal(isModuleOn({ word: false, mcp: false }, "integrations"), true, "older settings: the module stays on, its options off");
});

test("switching only changes the one switch", () => {
  const off = switchModule({}, "agent", false);
  assert.deepEqual(off, { agent: false });
  assert.deepEqual(switchModule(off, "agent", true), {});
  assert.equal(isFeatureOn(switchModule({ ai: false }, "ai", true), "paperChat"), true);
});
