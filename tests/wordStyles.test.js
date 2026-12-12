// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { Readable } from "node:stream";
import addinFiles from "rca:word-addin";
import RcaPlugin from "../src/main.js";
import { ReferenceLibrary } from "../src/literature/library.js";
import { WordServer } from "../src/word/server.js";
import { APA_STYLE_ID, addStyleFiles, builtInStyles, collectStyles, localeOfFile, parseStyleInfo, removeStyleFile, uploadProblem } from "../src/word/styles.js";
import { FIXTURE_ITEMS, fixtureVault } from "./helpers.js";

// A made-up independent style in German, a journal style that names APA as its parent, and one
// that names a parent nobody has.
const SAMPLE = `<?xml version="1.0" encoding="utf-8"?>
<!-- <style xmlns="http://purl.org/net/xbiblio/csl"> in a comment doesn't count -->
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" default-locale="de-DE">
  <info>
    <title>Sample Author-Year &amp; Co (made up)</title>
    <id>http://example.org/styles/sample-author-year</id>
    <updated>2026-12-06T00:00:00+00:00</updated>
  </info>
  <citation>
    <layout prefix="(" suffix=")" delimiter="; ">
      <names variable="author"><name form="short" and="symbol"/></names>
      <date variable="issued" prefix=" "><date-part name="year"/></date>
    </layout>
  </citation>
  <bibliography>
    <layout><names variable="author"><name/></names><text variable="title" prefix=". "/></layout>
  </bibliography>
</style>`;
const dependent = (id, parent, extra = "") => `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" ${extra}>
  <info>
    <title>Journal of Made-Up Studies</title>
    <id>${id}</id>
    <link href="${id}" rel="self"/>
    <link rel="independent-parent" href="${parent}"/>
  </info>
</style>`;
const NOTE_STYLE = SAMPLE.replace('class="in-text"', 'class="note"').replace("sample-author-year</id>", "sample-notes</id>");
const builtIns = builtInStyles(addinFiles);

test("a CSL file says what it is; other files are not styles", () => {
  assert.deepEqual(parseStyleInfo(SAMPLE), {
    id: "http://example.org/styles/sample-author-year",
    title: "Sample Author-Year & Co (made up)",
    locale: "de-DE",
    noteStyle: false,
    parent: "",
    template: "",
    hasCitation: true
  });
  assert.equal(parseStyleInfo(dependent("http://example.org/styles/j", APA_STYLE_ID)).parent, APA_STYLE_ID);
  assert.equal(parseStyleInfo("<html><body>not a style</body></html>"), null);
  assert.equal(parseStyleInfo('<style xmlns="http://example.org/other">'), null);
  assert.equal(localeOfFile("ReadCiteAgents/Styles/locales-de-DE.xml"), "de-DE");
  assert.equal(localeOfFile("ReadCiteAgents/Styles/notes.xml"), null);
  assert.deepEqual(builtIns.map(({ file }) => file).sort(), ["csl/apa.csl", "csl/china-national-standard-gb-t-7714-2015-author-date.csl"]);
});

test("the folder's styles: usable ones resolved, the others with what keeps them out", () => {
  const folder = "ReadCiteAgents/Styles";
  const styles = collectStyles([
    { path: `${folder}/sample.csl`, text: SAMPLE },
    { path: `${folder}/journal-apa.csl`, text: dependent("http://example.org/styles/journal-apa", APA_STYLE_ID) },
    { path: `${folder}/journal-sample.csl`, text: dependent("http://example.org/styles/journal-sample", "http://example.org/styles/sample-author-year", 'default-locale="zh-CN"') },
    { path: `${folder}/orphan.csl`, text: dependent("http://example.org/styles/orphan", "http://example.org/styles/missing") },
    { path: `${folder}/zz-sample-copy.csl`, text: SAMPLE },
    { path: `${folder}/notes.csl`, text: NOTE_STYLE },
    { path: `${folder}/broken.csl`, text: "<p>oops</p>" },
    { path: `${folder}/readme.md`, text: "ignored" }
  ], builtIns);
  const byFile = Object.fromEntries(styles.map((style) => [style.path.split("/").pop(), style]));
  assert.deepEqual(Object.keys(byFile).sort(), ["broken.csl", "journal-apa.csl", "journal-sample.csl", "notes.csl", "orphan.csl", "sample.csl", "zz-sample-copy.csl"]);

  assert.deepEqual(byFile["sample.csl"].problems, []);
  assert.equal(byFile["sample.csl"].label, "Sample Author-Year & Co (made up)");
  assert.equal(byFile["sample.csl"].locale, "de-DE");
  assert.match(byFile["sample.csl"].warnings[0], /de-DE, falls back to English: add locales-de-DE\.xml/);
  assert.equal(byFile["sample.csl"].apa, false);

  const journal = byFile["journal-apa.csl"];
  assert.deepEqual(journal.problems, []);
  assert.equal(journal.parent, APA_STYLE_ID, "a built-in style can be the parent");
  assert.equal(journal.apa, true, "APA's own fixes apply to its journals");
  assert.equal(journal.locale, "en-US");
  assert.equal(journal.xml, addinFiles["csl/apa.csl"][1], "rendered with the parent's XML");
  assert.equal(byFile["journal-sample.csl"].locale, "zh-CN", "a journal's own language wins over its parent's");
  assert.deepEqual(byFile["journal-sample.csl"].warnings, []);
  assert.equal(byFile["journal-sample.csl"].xml, SAMPLE);

  assert.match(byFile["orphan.csl"].problems[0], /parent style \(http:\/\/example\.org\/styles\/missing\): add that style's \.csl file too/);
  assert.match(byFile["zz-sample-copy.csl"].problems[0], /the same style as ReadCiteAgents\/Styles\/sample\.csl/);
  assert.match(byFile["notes.csl"].problems[0], /footnote styles aren't supported/);
  assert.deepEqual(byFile["broken.csl"].problems, ["not a CSL style file"]);

  const withLocale = collectStyles([
    { path: `${folder}/sample.csl`, text: SAMPLE },
    { path: `${folder}/locales-de-DE.xml`, text: "<locale xml:lang=\"de-DE\"/>" }
  ], builtIns);
  assert.deepEqual(withLocale[0].warnings, []);
  assert.equal(withLocale[0].localeXml, "<locale xml:lang=\"de-DE\"/>");
});

test("a resolved folder style renders with the task pane's citeproc", () => {
  const sandbox = { module: { exports: {} }, console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.resolve("integrations/word/vendor/citeproc.js"), "utf8"), sandbox);
  const CSL = sandbox.module.exports;
  const reference = { id: "sagiv", type: "article-journal", title: "Personal values across cultures", author: [{ family: "Sagiv", given: "Lilach" }, { family: "Schwartz", given: "Shalom" }], issued: { "date-parts": [[2022]] } };
  const english = fs.readFileSync(path.resolve("integrations/word/csl/locales-en-US.xml"), "utf8");
  const [sample, journal] = collectStyles([
    { path: "ReadCiteAgents/Styles/a.csl", text: SAMPLE },
    { path: "ReadCiteAgents/Styles/b.csl", text: dependent("http://example.org/styles/journal-apa", APA_STYLE_ID) }
  ], builtIns);
  const render = (style) => {
    const engine = new CSL.Engine({ retrieveLocale: () => english, retrieveItem: () => reference }, style.xml, style.locale, true);
    engine.updateItems(["sagiv"]);
    engine.setOutputFormat("text");
    return engine.makeCitationCluster([{ id: "sagiv" }]);
  };
  assert.equal(render(sample), "(Sagiv & Schwartz 2022)");
  assert.equal(render(journal), "(Sagiv & Schwartz, 2022)");
});

test("the Word server lists the folder's usable styles and gives one ready to render", async () => {
  const fixture = fixtureVault(FIXTURE_ITEMS, "ReadCiteAgents/References/Items");
  fixture.files.push(
    { path: "ReadCiteAgents/Styles/sample.csl", extension: "csl", text: SAMPLE },
    { path: "ReadCiteAgents/Styles/journal-apa.csl", extension: "csl", text: dependent("http://example.org/styles/journal-apa", APA_STYLE_ID) },
    { path: "ReadCiteAgents/Styles/orphan.csl", extension: "csl", text: dependent("http://example.org/styles/orphan", "http://example.org/styles/missing") },
    { path: "Notes/elsewhere.csl", extension: "csl", text: dependent("http://example.org/styles/elsewhere", APA_STYLE_ID) }
  );
  const plugin = Object.create(RcaPlugin.prototype);
  plugin.app = fixture.app;
  plugin.references = new ReferenceLibrary(plugin.app);
  const get = async (url) => {
    const response = { status: 0, body: "" };
    const incoming = Object.assign(Readable.from([]), { method: "GET", url, headers: { host: "localhost:23121" } });
    await new WordServer(plugin).handleRequest(incoming, {
      writeHead: (status) => Object.assign(response, { status }),
      end: (body) => {
        response.body = String(body ?? "");
      }
    });
    return { status: response.status, json: JSON.parse(response.body) };
  };
  const list = await get("/api/styles");
  assert.deepEqual(list.json, [
    { id: "http://example.org/styles/journal-apa", label: "Journal of Made-Up Studies", locale: "en-US" },
    { id: "http://example.org/styles/sample-author-year", label: "Sample Author-Year & Co (made up)", locale: "de-DE" }
  ], "only the folder's usable styles, by file name");
  const one = await get(`/api/style?id=${encodeURIComponent("http://example.org/styles/journal-apa")}`);
  assert.equal(one.status, 200);
  assert.deepEqual(Object.keys(one.json).sort(), ["apa", "id", "label", "locale", "localeXml", "xml"]);
  assert.equal(one.json.apa, true);
  assert.equal(one.json.xml, addinFiles["csl/apa.csl"][1]);
  assert.equal((await get(`/api/style?id=${encodeURIComponent("http://example.org/styles/orphan")}`)).status, 404);
  assert.equal((await get("/api/style?id=apa")).status, 404, "built-in styles come with the task pane");
});

test("styles are added and removed in Obsidian: only CSL styles and locales, same name replaced, to the trash", async () => {
  assert.equal(uploadProblem("sample.csl", SAMPLE), null);
  assert.equal(uploadProblem("locales-de-DE.xml", '<locale xmlns="http://purl.org/net/xbiblio/csl" version="1.0" xml:lang="de-DE">'), null);
  assert.equal(uploadProblem("fake.csl", "<html/>"), "not a CSL style file");
  assert.equal(uploadProblem("locales-de-DE.xml", "<html/>"), "not a CSL locale file");
  assert.match(uploadProblem("notes.txt", "x"), /only \.csl styles and locales-xx-XX\.xml/);

  const files = new Map();
  const trashed = [];
  const folders = [];
  const app = {
    vault: {
      adapter: { exists: async (path) => folders.includes(path) },
      createFolder: async (path) => folders.push(path),
      getAbstractFileByPath: (path) => (files.has(path) ? { path } : null),
      create: async (path, text) => files.set(path, text),
      modify: async (file, text) => files.set(file.path, text)
    },
    fileManager: { trashFile: async (file) => trashed.push(file.path) }
  };
  const results = await addStyleFiles(app, [
    { name: "/Users/me/Downloads/sample.csl", text: SAMPLE },
    { name: "fake.csl", text: "<html/>" }
  ]);
  assert.deepEqual(results, [{ name: "sample.csl", added: true, replaced: false }, { name: "fake.csl", problem: "not a CSL style file" }]);
  assert.deepEqual(folders, ["ReadCiteAgents/Styles"], "the folder is made when first needed");
  assert.deepEqual([...files.keys()], ["ReadCiteAgents/Styles/sample.csl"]);
  const updated = SAMPLE.replace("2026-12-06", "2026-12-07");
  assert.deepEqual(await addStyleFiles(app, [{ name: "sample.csl", text: updated }]), [{ name: "sample.csl", added: true, replaced: true }]);
  assert.equal(files.get("ReadCiteAgents/Styles/sample.csl"), updated);

  await removeStyleFile(app, "ReadCiteAgents/Styles/sample.csl");
  assert.deepEqual(trashed, ["ReadCiteAgents/Styles/sample.csl"]);
  await assert.rejects(removeStyleFile(app, "ReadCiteAgents/References/Items/x.md"), /not in ReadCiteAgents\/Styles/);
});
