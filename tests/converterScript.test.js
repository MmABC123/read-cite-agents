import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureConverterScript } from "../src/pdf/docling.js";

test("main.js carries converter.py and writes it to the plugin folder when missing or out of date", async () => {
  const plugin = { pluginDirectory: mkdtempSync(path.join(os.tmpdir(), "rca-plugin-")) };
  const source = readFileSync("converter.py", "utf8");
  const file = await ensureConverterScript(plugin);
  assert.equal(path.basename(file), "converter.bundled.py");
  assert.equal(readFileSync(file, "utf8"), source);
  writeFileSync(file, "old");
  await ensureConverterScript(plugin);
  assert.equal(readFileSync(file, "utf8"), source);
});
