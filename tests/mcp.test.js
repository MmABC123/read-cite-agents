// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { VaultLibrary, referenceFromNote } from "../src/mcp/library.js";
import { handleMessage } from "../src/mcp/server.js";

// A vault with two references, one with a full text, and a collection tree.
function vault() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rca-mcp-"));
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  };
  put("ReadCiteAgents/References/Items/bardi2009.md", [
    "---", "citekey: bardi2009", "title: The structure of value change", "authors:", "  - Bardi, Anat", "  - Lee, Julie", "year: 2009",
    "container-title: JPSP", "type: article-journal", "collections:", "  - Values/Change", "---",
    "## Abstract", "Values change in structured ways.", "", "## My notes", "Key paper for chapter 2.", ""
  ].join("\n"));
  put("ReadCiteAgents/References/Items/lee2019.md", ["---", "citekey: lee2019", "title: Testing the theory", "authors:", "  - Lee, Julie", "year: 2019", "collections:", "  - Methods", "---", ""].join("\n"));
  put("ReadCiteAgents/References/Fulltext/bardi2009.md", ["---", "citekey: bardi2009", "---", "<!-- page 1 -->", "## Introduction", "", "Values are relatively stable in adulthood.", "", "<!-- page 2 -->", "## Method", "", "We surveyed 811 students."].join("\n"));
  put("ReadCiteAgents/References/collections.json", JSON.stringify({ version: 1, collections: [{ id: "v", name: "Values", parent: null }, { id: "c", name: "Change", parent: "v" }, { id: "m", name: "Methods", parent: null }] }));
  return dir;
}

test("the MCP server answers initialize, lists its read-only tools and runs them on the vault", async () => {
  const library = new VaultLibrary(vault());
  const ask = (method, params) => handleMessage(library, { jsonrpc: "2.0", id: 1, method, params });
  const text = async (name, args) => (await ask("tools/call", { name, arguments: args })).result.content[0].text;

  const init = await ask("initialize", { protocolVersion: "2025-06-18" });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.match(init.result.instructions, /\[citekey, p\. N, "quote"\]/);
  assert.equal((await ask("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion, "2025-06-18", "an unknown version gets ours");
  assert.equal(await handleMessage(library, { jsonrpc: "2.0", method: "notifications/initialized" }), null);

  const { tools } = (await ask("tools/list")).result;
  assert.deepEqual(tools.map((tool) => tool.name), ["list_collections", "find_references", "get_reference", "search_fulltext", "outline", "read_fulltext", "get_annotations"]);
  assert.ok(tools.every((tool) => tool.annotations.readOnlyHint && tool.inputSchema.type === "object"));

  assert.equal(await text("list_collections", {}), "Methods (1)\nValues (1)\n  Change (1)", "by name when not ordered");
  assert.match(await text("find_references", { collection: "values" }), /^1 references:\n- bardi2009: Bardi & Lee 2009 · The structure of value change · JPSP · collections: Values\/Change$/);
  assert.match(await text("find_references", { author: "lee" }), /lee2019: Lee 2019 · Testing the theory · collections: Methods · no full text/);
  const reference = await text("get_reference", { citekey: "bardi2009" });
  assert.match(reference, /Full text: yes, 2 pages/);
  assert.match(reference, /Abstract:\nValues change in structured ways\./);
  assert.match(await text("search_fulltext", { query: "stable adulthood" }), /1 matching paragraphs in 1 of 1 papers\.\nPapers with most hits: bardi2009 1\n- \[bardi2009, p\. 1\] Values are relatively stable in adulthood\./);
  assert.match(await text("search_fulltext", { terms: ["adults", "nothing"] }), /Paragraphs per term: adults 1, nothing 0\n- \[bardi2009, p\. 1\] \(adults\) Values are relatively stable/);
  assert.match(await text("outline", { citekey: "bardi2009" }), /2 pages\n {2}Introduction \(p\. 1\)\n {2}Method \(p\. 2\)/);
  assert.match(await text("read_fulltext", { citekey: "bardi2009", pages: "2" }), /pp\. 2–2:\n<!-- page 2 -->\n## Method\n\nWe surveyed 811 students\./);
  assert.match(await text("read_fulltext", { citekey: "lee2019" }), /has no full text/);
  assert.match(await text("get_annotations", { citekey: "bardi2009" }), /not findings of the paper[\s\S]*Their notes:\nKey paper for chapter 2\./);

  const missing = await ask("tools/call", { name: "get_reference", arguments: { citekey: "nope" } });
  assert.equal(missing.result.isError, true);
  assert.equal((await ask("resources/list")).error.code, -32601);
});

test("reference notes without a citekey or with broken frontmatter are skipped", () => {
  assert.equal(referenceFromNote("a.md", "---\ntitle: x\n---\n"), null);
  assert.equal(referenceFromNote("a.md", "---\ncitekey: [unclosed\n---\n"), null);
  assert.equal(referenceFromNote("a.md", "---\ncitekey: k\npdf: \"[[ReadCiteAgents/References/PDFs/k.pdf]]\"\n---\n").pdf, "ReadCiteAgents/References/PDFs/k.pdf");
});
