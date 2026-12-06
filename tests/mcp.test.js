// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { VaultLibrary, citationsIn, claimTerms, referenceFromNote } from "../src/mcp/library.js";
import { citedSentences, matchCitation } from "../src/mcp/inTextCitations.js";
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
  assert.deepEqual(tools.map((tool) => tool.name), ["find_references", "get_reference", "search_fulltext", "read_fulltext", "check_citations"]);
  assert.ok(tools.every((tool) => tool.annotations.readOnlyHint && tool.annotations.destructiveHint === false && tool.inputSchema.type === "object"));

  assert.match(await text("find_references", {}), /^Collections:\nMethods \(1\)\nValues \(1\)\n {2}Change \(1\)\n\n2 references:/, "without criteria, the collection tree first (by name when not ordered)");
  assert.match(await text("find_references", { collection: "values" }), /^1 references:\n- bardi2009: Bardi & Lee 2009 · The structure of value change · JPSP · collections: Values\/Change$/);
  assert.match(await text("find_references", { author: "lee" }), /lee2019: Lee 2019 · Testing the theory · collections: Methods · no full text/);
  const reference = await text("get_reference", { citekey: "bardi2009" });
  assert.match(reference, /Full text: yes, 2 pages/);
  assert.match(reference, /Abstract:\nValues change in structured ways\.\n\nHeadings:\n {2}Introduction \(p\. 1\)\n {2}Method \(p\. 2\)$/, "headings with their pages; no notes unless asked");
  assert.match(await text("get_reference", { citekey: "lee2019" }), /Full text: no \(its PDF hasn't been converted/);
  assert.match(await text("search_fulltext", { query: "stable adulthood" }), /1 matching paragraphs in 1 of 1 papers\.\nPapers with most hits: bardi2009 1\n- \[bardi2009, p\. 1\] Values are relatively stable in adulthood\./);
  assert.match(await text("search_fulltext", { terms: ["adults", "nothing"] }), /Paragraphs per term: adults 1, nothing 0\n- \[bardi2009, p\. 1\] \(adults\) Values are relatively stable/);
  assert.match(await text("read_fulltext", { citekey: "bardi2009", pages: "2" }), /pp\. 2–2:\n<!-- page 2 -->\n## Method\n\nWe surveyed 811 students\./);
  assert.match(await text("read_fulltext", { citekey: "lee2019" }), /has no full text/);
  assert.match(await text("get_reference", { citekey: "bardi2009", include_notes: true }), /not findings of the paper[\s\S]*Their notes:\nKey paper for chapter 2\./);

  const missing = await ask("tools/call", { name: "get_reference", arguments: { citekey: "nope" } });
  assert.equal(missing.result.isError, true);
  assert.equal((await ask("resources/list")).error.code, -32601);
});

test("reference notes without a citekey or with broken frontmatter are skipped", () => {
  assert.equal(referenceFromNote("a.md", "---\ntitle: x\n---\n"), null);
  assert.equal(referenceFromNote("a.md", "---\ncitekey: [unclosed\n---\n"), null);
  assert.equal(referenceFromNote("a.md", "---\ncitekey: k\npdf: \"[[ReadCiteAgents/References/PDFs/k.pdf]]\"\n---\n").pdf, "ReadCiteAgents/References/PDFs/k.pdf");
});

test("in-text citations are found sentence by sentence, whatever their form", () => {
  const passage = "Values differ. For example, self-direction aligns with autonomy (Doe & Roe, 2018). Doe et al. (2012) refined it, as did others (e.g., Doe, 2012, 2013; see also Lönnqvist & Doe, 2010, p. 4). 慢行影响幸福感（林晓雨，2020；张三等，2019）。It is on p. 5 of the report.";
  const sentences = citedSentences(passage);
  const cites = (sentence) => sentence.citations.map((citation) => `${citation.names.join("+")}${citation.etAl ? " et al." : ""} ${citation.year}${citation.locator ? ` ${citation.locator}` : ""}`);
  assert.deepEqual(sentences.map((sentence) => sentence.claim), ["Values differ.", "For example, self-direction aligns with autonomy.", "Doe et al. refined it, as did others.", "慢行影响幸福感。", "It is on p. 5 of the report."]);
  assert.deepEqual(cites(sentences[1]), ["Doe+Roe 2018"]);
  assert.deepEqual(cites(sentences[2]), ["Doe et al. 2012", "Doe 2012", "Doe 2013", "Lönnqvist+Doe 2010 p. 4"]);
  assert.deepEqual(cites(sentences[3]), ["林晓雨 2020", "张三 et al. 2019"]);
  assert.equal(sentences[1].text, "For example, self-direction aligns with autonomy (Doe & Roe, 2018).");
});

test("citations match a reference by first author, year and the number of authors", () => {
  const references = [
    { citekey: "doe2018", year: 2018, authors: ["Doe, Jane", "Roe, Rick"] },
    { citekey: "doe2012a", year: 2012, authors: ["Doe, Jane"] },
    { citekey: "doe2012b", year: 2012, authors: ["Doe, Jane", "Poe, Pat", "Moe, Max"] },
    { citekey: "lonnqvist2010", year: 2010, authors: ["Lönnqvist, Jan", "Doe, Jane"] },
    { citekey: "lin2020", year: 2020, authors: ["林晓雨"] }
  ];
  const match = (names, year, etAl = false) => matchCitation({ names, year, etAl }, references);
  assert.equal(match(["Doe", "Roe"], "2018").reference.citekey, "doe2018");
  assert.equal(match(["Doe"], "2012").reference.citekey, "doe2012a", "one author: the single-author paper");
  assert.equal(match(["Doe"], "2012", true).reference.citekey, "doe2012b", "et al.: three or more authors");
  assert.equal(match(["Lonnqvist", "Doe"], "2010").reference.citekey, "lonnqvist2010", "accents don't matter");
  assert.equal(match(["林晓雨"], "2020").reference.citekey, "lin2020");
  const missing = match(["Doe"], "2017", true);
  assert.equal(missing.status, "missing");
  assert.deepEqual(missing.near.map((reference) => reference.citekey), ["doe2018"], "the same first author a year off");
  assert.equal(match(["Doe", "Bardi"], "2012").status, "mismatch");
  assert.equal(matchCitation({ names: ["Doe"], year: "2012", etAl: false }, [...references, { citekey: "doe2012c", year: 2012, authors: ["Doe, John"] }]).status, "ambiguous");
});

test("a claim's content words are searched; a passage's own citations are pointed out", () => {
  assert.deepEqual(claimTerms("For example, self-direction aligns with autonomy and the competence.", ["needs"]), ["example", "self-direction", "aligns", "autonomy", "competence", "needs"]);
  assert.deepEqual(citationsIn("As Deci and Ryan (2000) argue, needs matter (Ryan & Deci, 2017; Doe et al., 2019). In 2010 nothing."), ["Deci and Ryan (2000)", "(Ryan & Deci, 2017; Doe et al., 2019)"]);
});

test("check_citations reports what is missing or has no full text, and gives each cited sentence its evidence", async () => {
  const library = new VaultLibrary(vault());
  const ask = (method, params) => handleMessage(library, { jsonrpc: "2.0", id: 1, method, params });
  const text = async (args) => (await ask("tools/call", { name: "check_citations", arguments: args })).result.content[0].text;
  const report = await text({ text: "Values change in adulthood. Values are stable in adults (Bardi & Lee, 2009). Testing helps (Lee, 2019). Others agree (Smith et al., 2017)." });
  assert.match(report, /^4 sentences, 3 with citations, 1 without; 3 distinct citations\./);
  assert.match(report, /- \(Bardi & Lee, 2009\) → bardi2009 \(Bardi & Lee 2009 · The structure of value change\)\n/);
  assert.match(report, /- \(Lee, 2019\) → lee2019 \(Lee 2019 · Testing the theory\): NO FULL TEXT/);
  assert.match(report, /- \(Smith et al\., 2017\) → NOT IN THE LIBRARY/);
  assert.match(report, /## Sentence 2: Values are stable in adults \(Bardi & Lee, 2009\)\.\n\(The sentence before it has no citation: "Values change in adulthood\."\)/);
  assert.match(report, /- \[bardi2009, p\. 1\] Values are relatively stable in adulthood\./);
  assert.match(report, /### lee2019 \(Lee 2019 · Testing the theory\)\nNo full text\. Abstract:/);
  assert.match(report, /### \(Smith et al\., 2017\): cannot check here/);
  assert.match(report, /Overclaimed \(the paper says less/);
  assert.match(report, /Judge from the researcher's copies[^\n]*Don't search the web or go by memory unless the researcher asked you to[^\n]*tell the researcher it isn't in their library/, "the library first; the web only when asked");
  assert.match(await text({ text: "No citations here." }), /^No in-text citations found/);

  const { prompts } = (await ask("prompts/list")).result;
  assert.deepEqual(prompts.map((prompt) => prompt.name), ["verify-citations"]);
  const prompt = (await ask("prompts/get", { name: "verify-citations", arguments: { text: "A (Bardi & Lee, 2009)." } })).result;
  assert.match(prompt.messages[0].content.text, /Call check_citations with it[\s\S]*\n\nA \(Bardi & Lee, 2009\)\.$/);
  assert.equal((await ask("prompts/get", { name: "verify-citations", arguments: {} })).error.code, -32602);
  assert.ok((await ask("initialize", {})).result.capabilities.prompts);
});

test("get_reference gives a paper's AI search profile, as a pointer, without its comment or links", async () => {
  const dir = vault();
  writeFileSync(path.join(dir, "ReadCiteAgents/References/Items/lee2019.md"), [
    "---", "citekey: lee2019", "title: Testing the theory", "authors:", "  - Lee, Julie", "year: 2019", "profile-kind: theoretical", "---",
    "## Abstract", "An abstract.", "", "## AI search profile", "", "%% AI search profile: made by AI. %%", "", "**Kind:** Theoretical", "", "### Main findings", "- Values form a circle. ([p. 3](obsidian://rca-pdf?key=lee2019&page=3))", ""
  ].join("\n"));
  const library = new VaultLibrary(dir);
  const reply = await handleMessage(library, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_reference", arguments: { citekey: "lee2019" } } });
  const text = reply.result.content[0].text;
  assert.match(text, /AI search profile \(a pointer for choosing what to read; check its findings in the text before citing them\):\n\*\*Kind:\*\* Theoretical\n\n### Main findings\n- Values form a circle\. \[p\. 3\]$/);
  assert.ok(!text.includes("%%") && !text.includes("Headings:"), "no comment; no headings without a full text");
});
