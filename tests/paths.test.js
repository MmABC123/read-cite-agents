import { test } from "node:test";
import assert from "node:assert/strict";
import { isInsideFolder } from "../src/paths.js";

test("a path is inside a folder only below it, not in a folder whose name starts the same", () => {
  assert.ok(isInsideFolder("ReadCiteAgents/References/Items/a.md", "ReadCiteAgents"));
  assert.ok(isInsideFolder("ReadCiteAgents\\References\\a.md", "ReadCiteAgents"));
  assert.ok(!isInsideFolder("ReadCiteAgentsx/a", "ReadCiteAgents"));
  assert.ok(!isInsideFolder("ReadCiteAgents", "ReadCiteAgents"));
});
