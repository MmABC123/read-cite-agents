// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { unzipSync, zipSync } from "fflate";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { cslLanguage, literatureToCsl } from "../src/literature/csl.js";
import { englishFromRecord, pinyinName, pinyinPlace } from "../src/literature/english.js";

// The task pane scripts are plain browser scripts; run them in a sandbox to reach their helpers.
function loadCitations() {
  const sandbox = { TextDecoder, TextEncoder };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.resolve("integrations/word/citations.js"), "utf8"), sandbox);
  return sandbox.RcaCite;
}

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const citations = loadCitations();
const { makeFieldCode, fieldOoxml, stripCitationsXml, stripDocx } = citations;
// Arrays and objects from the sandbox belong to another realm; copy them for deepEqual.
const plain = (value) => (value === null ? null : JSON.parse(JSON.stringify(value)));
const parseFieldCode = (code) => plain(citations.parseFieldCode(code));
const parseCiteMarker = (text) => plain(citations.parseCiteMarker(text));

test("citation field codes carry cites, embedded CSL data and the generated text", () => {
  const items = { sagiv2022: { id: "sagiv2022", title: "Values & \"culture\" <2022>" }, other: { id: "other" } };
  const code = makeFieldCode({
    cites: [{ key: "sagiv2022", locator: " 12 ", prefix: "see", suffix: "" }, "lost"],
    form: "narrative",
    plain: "Sagiv (2022, p. 12)"
  }, items);
  assert.match(code, /^ ADDIN RCA_CITE \{"v":2,/);
  const parsed = parseFieldCode(code);
  assert.deepEqual(parsed.cites, [{ key: "sagiv2022", locator: "12", label: "page", prefix: "see" }, { key: "lost" }]);
  assert.deepEqual(parsed.keys, ["sagiv2022", "lost"]);
  assert.equal(parsed.form, "narrative");
  assert.equal(parsed.plain, "Sagiv (2022, p. 12)");
  assert.equal(parsed.custom, false);
  assert.deepEqual(Object.keys(parsed.items), ["sagiv2022"], "only cited references are embedded");
  assert.equal(parseFieldCode(makeFieldCode({ cites: ["a"], custom: true, form: "bogus" }, {})).form, "normal");
  assert.equal(parseFieldCode(makeFieldCode({ cites: ["a"], custom: true }, {})).custom, true);
  assert.doesNotMatch(makeFieldCode({ cites: ["a"] }, {}), /plain|custom|form|label/, "empty options are left out");

  assert.equal(parseFieldCode(" PAGE "), null);
  assert.equal(parseFieldCode(" ADDIN ZOTERO_ITEM CSL_CITATION {} "), null);
  assert.equal(parseFieldCode(" ADDIN RCA_BIBL {\"v\":1} "), null);
  assert.equal(parseFieldCode(" ADDIN RCA_CITE {broken "), null);
  assert.deepEqual(parseFieldCode(" ADDIN RCA_CITE {broken} ").cites, [], "unreadable JSON: no cites, text kept");
  assert.deepEqual(parseFieldCode(" ADDIN RCA_CITE {\"keys\": 3} ").cites, []);
  // Version 1 codes: a plain list of citekeys, no generated text.
  const v1 = parseFieldCode(' ADDIN RCA_CITE {"v":1,"keys":["a","b"],"items":{"a":{"id":"a"}}} ');
  assert.deepEqual(v1.cites, [{ key: "a" }, { key: "b" }]);
  assert.equal(v1.plain, "");
  assert.deepEqual(Object.keys(v1.items), ["a"]);

  assert.ok(citations.isBibliographyCode(citations.makeBibliographyCode()));
  assert.ok(!citations.isBibliographyCode(code));
  assert.ok(citations.sameText("(Sagiv,\u00a02022)\r", " (Sagiv, 2022)"));
  assert.ok(!citations.sameText("(Sagiv, 2022, see)", "(Sagiv, 2022)"));

  // The OOXML package is well-formed and round-trips the code through XML escaping.
  const xml = fieldOoxml(code, "(Sagiv & Schwartz, 2022)");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const instr = doc.getElementsByTagNameNS(W, "instrText")[0].textContent;
  assert.equal(instr, code);
  assert.equal(doc.getElementsByTagNameNS(W, "t")[0].textContent, "(Sagiv & Schwartz, 2022)");
});

test("[@citekey] markers give cites with locators, prefixes and suffixes", () => {
  assert.deepEqual(parseCiteMarker("[@sagiv2022personal]"), { cites: [{ key: "sagiv2022personal" }], form: "normal" });
  assert.deepEqual(parseCiteMarker("[@a; @b-c, p. 3; @a]").cites, [{ key: "a" }, { key: "b-c", locator: "3", label: "page" }]);
  assert.deepEqual(parseCiteMarker("[see @wang2020jiazhi, pp. 3-5 for a review]").cites,
    [{ key: "wang2020jiazhi", prefix: "see", locator: "3-5", label: "page", suffix: "for a review" }]);
  assert.deepEqual(parseCiteMarker("[@a, 33]").cites, [{ key: "a", locator: "33", label: "page" }], "a bare number is a page");
  assert.deepEqual(parseCiteMarker("[@a, chap. 2]").cites, [{ key: "a", locator: "2", label: "chapter" }]);
  assert.deepEqual(parseCiteMarker("[@a, and elsewhere]").cites, [{ key: "a", suffix: ", and elsewhere" }], "as in Pandoc, the comma stays");
  assert.deepEqual(parseCiteMarker("[@a-]").cites, [{ key: "a" }], "trailing hyphens are not part of the key");
  assert.equal(parseCiteMarker("[-@a]").form, "year");
  assert.equal(parseCiteMarker("[-@a; @b]").form, "normal");
  assert.deepEqual(parseCiteMarker("[@]").cites, []);
});

// The citeproc build, styles and locales the task pane ships; like taskpane.html, give the
// CommonJS file a module object and read CSL back out.
const CSL = (() => {
  const sandbox = { module: { exports: {} }, console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.resolve("integrations/word/vendor/citeproc.js"), "utf8"), sandbox);
  return sandbox.module.exports;
})();
const REFERENCES = {
  sagiv: { id: "sagiv", type: "article-journal", title: "Personal values across cultures", author: [{ family: "Sagiv", given: "Lilach" }, { family: "Schwartz", given: "Shalom" }], issued: { "date-parts": [[2022]] }, "container-title": "Annual Review of Psychology", volume: "73", page: "517-546" },
  wang: { id: "wang", type: "article-journal", title: "价值观研究", author: [{ family: "王", given: "伟" }], issued: { "date-parts": [[2020]] }, "container-title": "心理学报" }
};
function engine(file, locale, references = REFERENCES) {
  const read = (name) => fs.readFileSync(path.resolve("integrations/word/csl", name), "utf8");
  const sys = { retrieveLocale: (lang) => read(`locales-${lang === "zh-CN" ? "zh-CN" : "en-US"}.xml`), retrieveItem: (id) => references[id] };
  const result = new CSL.Engine(sys, read(file), locale, true);
  result.updateItems(Object.keys(references));
  result.setOutputFormat("text");
  return result;
}

test("citations render with locators, prefixes and the narrative and year-only forms", () => {
  const apa = engine("apa.csl", "en-US");
  const render = (citation) => citations.renderCitation(apa, { form: "normal", ...citation }, REFERENCES);
  assert.equal(render({ cites: [{ key: "sagiv", locator: "12", label: "page", prefix: "see" }, { key: "wang", locator: "3-5", label: "page" }] }),
    "(see Sagiv & Schwartz, 2022, p. 12; 王, 2020, pp. 3–5)");
  assert.equal(render({ cites: [{ key: "sagiv", locator: "2", label: "chapter" }], form: "narrative" }), "Sagiv & Schwartz (2022, Chapter 2)");
  assert.equal(citations.renderCitation(apa, { form: "narrative", cites: [{ key: "sagiv" }] }, REFERENCES, { apa: true }), "Sagiv and Schwartz (2022)",
    "APA: \"and\" in the running text");
  assert.equal(render({ cites: [{ key: "sagiv" }], form: "year" }), "(2022)");
  assert.equal(render({ cites: [{ key: "sagiv" }, { key: "gone" }] }), "(Sagiv & Schwartz, 2022) [Missing reference: gone]");
  assert.equal(render({ cites: [{ key: "gone" }] }), "[Missing reference: gone]");
  const gbt = engine("china-national-standard-gb-t-7714-2015-author-date.csl", "zh-CN");
  assert.equal(citations.renderCitation(gbt, { cites: [{ key: "wang" }], form: "narrative" }, REFERENCES), "王(2020)", "no space after a Chinese name");

  assert.deepEqual(plain(citations.entryFromCsl(REFERENCES.sagiv, "sagiv")),
    { citekey: "sagiv", title: "Personal values across cultures", authors: "Sagiv & Schwartz", year: 2022, container: "Annual Review of Psychology" });
  assert.equal(citations.entryFromCsl({ author: [{ family: "A" }, { family: "B" }, { family: "C" }] }, "k").authors, "A et al.");
  assert.deepEqual(plain(citations.entryFromCsl(undefined, "k")), { citekey: "k", title: "k", authors: "", year: "", container: "" });
});

// Works whose citations would read the same: first author and year shared, co-authors differing.
test("same first author and year: APA adds names (all of them when et al. would be one), GB/T adds a, b", () => {
  const names = (...list) => list.map((name) => {
    const [family, given] = name.split(" ");
    return given ? { family, given } : { family };
  });
  const work = (id, author, title) => ({ id, type: "article-journal", title, author: names(...author), issued: { "date-parts": [[2020]] }, "container-title": "J" });
  const refs = Object.fromEntries([
    work("k1", ["Kapoor A", "Bloom B", "Montez C", "Warren D", "Hill E"], "Alpha"),
    work("k2", ["Kapoor A", "Bloom B", "Zucker C", "Tang D", "Hill E"], "Beta"),
    work("s1", ["Smith J", "Jones K", "Lee L", "Park M"], "Gamma"),
    work("s2", ["Smith J", "Jones K", "Brown L", "Park M"], "Delta"),
    work("c1", ["Chen J", "Jones K", "Lee L"], "Epsilon"),
    work("c2", ["Chen J", "Jones K", "Lee L"], "Zeta"),
    work("w1", ["王伟", "李明", "张华"], "甲"),
    work("w2", ["王伟", "陈刚", "赵敏"], "乙")
  ].map((item) => [item.id, item]));
  const ids = Object.keys(refs);
  const render = (style, key, form = "normal") => citations.renderCitation(style, { form, cites: [{ key }] }, refs, { apa: style === apa });

  const apa = engine("apa.csl", "en-US", refs);
  citations.spellOutLoneEtAl(apa, ids, refs);
  assert.equal(render(apa, "k1"), "(Kapoor, Bloom, Montez, et al., 2020)");
  assert.equal(render(apa, "k2"), "(Kapoor, Bloom, Zucker, et al., 2020)");
  assert.equal(render(apa, "s1"), "(Smith, Jones, Lee, & Park, 2020)", "et al. can't stand for one name");
  assert.equal(render(apa, "s2", "narrative"), "Smith, Jones, Brown, and Park (2020)");
  assert.equal(render(apa, "c1"), "(Chen et al., 2020a)", "same authors: a, b");
  assert.equal(render(apa, "c2"), "(Chen et al., 2020b)");

  const gbt = engine("china-national-standard-gb-t-7714-2015-author-date.csl", "zh-CN", refs);
  assert.equal(render(gbt, "k1"), "(Kapoor等, 2020a)");
  assert.equal(render(gbt, "k2"), "(Kapoor等, 2020b)");
  assert.equal(render(gbt, "w2", "narrative"), "王伟等(2020a)", "陈 sorts before 李");
  assert.equal(render(gbt, "w1", "narrative"), "王伟等(2020b)");
  gbt.setOutputFormat("text");
  const bibliography = gbt.makeBibliography()[1].map((entry) => entry.trim());
  assert.ok(bibliography.some((entry) => entry.startsWith("王伟, 陈刚, 赵敏, 2020a.")), "the year in the reference list carries the same letter");
  assert.ok(bibliography.some((entry) => entry.startsWith("KAPOOR A, BLOOM B, ZUCKER C, 等, 2020b.")));
});

// GB/T 7714 (8.1.2, 10.2.2): "et al." after a work in English, 等 after one in Chinese, by the
// language literatureToCsl gives each reference.
test("GB/T 7714 writes et al. for works in English and 等 for works in Chinese", () => {
  assert.equal(cslLanguage("en", "Alpha"), "en");
  assert.equal(cslLanguage("English", "Alpha"), "en", "a language's name becomes its code");
  assert.equal(cslLanguage("", "Sleep and memory"), "en");
  assert.equal(cslLanguage(undefined, "睡眠与记忆"), "zh");
  assert.equal(cslLanguage("de-DE", "Schlaf"), "de-DE");
  const note = (citekey, authors, title, language) => ({ citekey, type: "article-journal", title, authors, year: 2020, "container-title": "J", language });
  const refs = Object.fromEntries([
    note("doe2020", ["Doe, Jane", "Roe, Rick", "Poe, Pat", "Moe, Max"], "Sleep and memory", "English"),
    note("wang2020", ["王伟", "李明", "张华", "赵敏"], "睡眠与记忆")
  ].map((frontmatter) => [frontmatter.citekey, literatureToCsl(frontmatter)]));
  const gbt = engine("china-national-standard-gb-t-7714-2015-author-date.csl", "zh-CN", refs);
  const render = (key) => citations.renderCitation(gbt, { form: "normal", cites: [{ key }] }, refs);
  assert.equal(render("doe2020"), "(Doe et al., 2020)");
  assert.equal(render("wang2020"), "(王伟等, 2020)");
  const bibliography = gbt.makeBibliography()[1].map((entry) => entry.trim());
  assert.ok(bibliography.some((entry) => entry.startsWith("DOE J, ROE R, POE P, et al., 2020.")), bibliography.join("\n"));
  assert.ok(bibliography.some((entry) => entry.startsWith("王伟, 李明, 张华, 等, 2020.")), bibliography.join("\n"));
});

test("Chinese names and places in pinyin: surnames read as surnames, compound surnames kept whole", () => {
  assert.equal(pinyinName("林晓雨"), "Lin, Xiaoyu");
  assert.equal(pinyinName("曾国藩"), "Zeng, Guofan", "曾 as a surname");
  assert.equal(pinyinName("单, 田芳"), "Shan, Tianfang");
  assert.equal(pinyinName("欧阳修"), "Ouyang, Xiu");
  assert.equal(pinyinName("王嘉安"), "Wang, Jia'an", "an apostrophe where syllables would run together");
  assert.equal(pinyinName("Doe, Jane"), "Doe, Jane");
  assert.equal(pinyinPlace("北京"), "Beijing");
  assert.equal(pinyinPlace("长沙市"), "Changsha");
  assert.equal(pinyinPlace("Springfield"), "Springfield");

  const record = { type: "article-journal", title: "A sample study: Analysing made-up data", authors: ["CHEN, Ming", "LIU, Jia"], "container-title": "Acta Exempli Sinica", volume: "8", doi: "10.9999/x", language: "en" };
  assert.deepEqual(englishFromRecord(record), {
    english: { "authors-en": ["Chen, Ming", "Liu, Jia"], "title-en": "A sample study: Analysing made-up data", "container-title-en": "Acta Exempli Sinica" },
    rest: { type: "article-journal", volume: "8", doi: "10.9999/x" }
  }, "a record in English for a work in Chinese gives its English version");
  assert.equal(englishFromRecord({ title: "示例研究" }), null);
});

// A reference in Chinese, cited in a paper in English: its English version, with "(in Chinese)".
test("a style in English cites a work in Chinese in English; a style in Chinese keeps the Chinese", () => {
  const frontmatter = {
    citekey: "chen", type: "article-journal", title: "示例研究：虚构数据的分析", authors: ["陈明", "刘佳"], year: 2022,
    "container-title": "示例学报", volume: "8", issue: "2", pages: "10-20",
    "title-en": "A sample study: Analysing made-up data", "container-title-en": "Acta Exempli Sinica"
  };
  const item = literatureToCsl(frontmatter);
  assert.equal(item.title, "示例研究：虚构数据的分析", "the Chinese stays the reference's own data");
  assert.deepEqual(item["rca-english"], {
    author: [{ family: "Chen", given: "Ming" }, { family: "Liu", given: "Jia" }],
    title: "A sample study: Analysing made-up data",
    "container-title": "Acta Exempli Sinica"
  });
  const own = literatureToCsl({ ...frontmatter, "authors-en": ["Chen, M.", "Liu, Jia"] })["rca-english"].author;
  assert.deepEqual(own, [{ family: "Chen", given: "M." }, { family: "Liu", given: "Jia" }], "English names given win over pinyin");
  assert.equal(literatureToCsl({ citekey: "doe", title: "Sleep", authors: ["Doe, Jane"] })["rca-english"], undefined, "only works in Chinese have one");
  const book = literatureToCsl({ citekey: "wang", type: "book", title: "虚构的方法论", authors: ["王芳"], year: 2018, publisher: "示例出版社", place: "北京" });
  const refs = { chen: item, wang: book, doe: literatureToCsl({ citekey: "doe", type: "article-journal", title: "Sleep and memory", authors: ["Doe, Jane"], year: 2021, "container-title": "J" }) };

  const apaStyle = { locale: "en-US" };
  const styled = citations.itemsForStyle(refs, apaStyle);
  assert.equal(styled.chen.title, "A sample study: Analysing made-up data (in Chinese)");
  assert.equal(styled.chen.language, "en");
  assert.equal(styled.chen["rca-english"], undefined, "citeproc gets plain CSL");
  assert.equal(styled.wang.title, "虚构的方法论", "without an English title the Chinese title stays");
  assert.deepEqual(plain(citations.lackingEnglishTitle(refs, ["chen", "wang", "doe"], apaStyle)), ["wang"]);
  const apa = engine("apa.csl", "en-US", styled);
  const render = (style, key, form = "normal") => citations.renderCitation(style, { form, cites: [{ key }] }, style === apa ? styled : refs, { apa: style === apa });
  assert.equal(render(apa, "chen"), "(Chen & Liu, 2022)");
  assert.equal(render(apa, "chen", "narrative"), "Chen and Liu (2022)", "APA's narrative \"and\" for the pinyin names");
  assert.equal(render(apa, "wang"), "(Wang, 2018)");
  const apaList = apa.makeBibliography()[1].map((entry) => entry.trim());
  assert.ok(apaList.some((entry) => entry === "Chen, M., & Liu, J. (2022). A sample study: Analysing made-up data (in Chinese). Acta Exempli Sinica, 8(2), 10–20."), apaList.join("\n"));

  const zh = { locale: "zh-CN" };
  assert.deepEqual(plain(citations.lackingEnglishTitle(refs, ["chen", "wang"], zh)), []);
  const gbt = engine("china-national-standard-gb-t-7714-2015-author-date.csl", "zh-CN", citations.itemsForStyle(refs, zh));
  assert.equal(render(gbt, "chen"), "(陈明等, 2022)");
  const chineseFirst = { locale: "en-US", xml: '<style default-locale-sort="zh-CN">' };
  assert.equal(citations.itemsForStyle(refs, chineseFirst).chen.title, "示例研究：虚构数据的分析", "a style that sorts as Chinese does is for papers in Chinese");


  // The document's choice wins over the style's language.
  assert.equal(citations.itemsForStyle(refs, apaStyle, "chinese").chen.title, "示例研究：虚构数据的分析", "a paper in Chinese with APA");
  assert.deepEqual(plain(citations.lackingEnglishTitle(refs, ["wang"], apaStyle, "chinese")), []);
  assert.equal(citations.itemsForStyle(refs, zh, "english").chen.title, "A sample study: Analysing made-up data (in Chinese)", "a paper in English with a style in Chinese");
  assert.deepEqual(plain(citations.lackingEnglishTitle(refs, ["chen", "wang"], zh, "english")), ["wang"]);
  assert.equal(citations.itemsForStyle(refs, apaStyle, "auto").chen.title, styled.chen.title);
  const apaChinese = engine("apa.csl", "en-US", citations.itemsForStyle(refs, apaStyle, "chinese"));
  assert.equal(citations.renderCitation(apaChinese, { form: "normal", cites: [{ key: "chen" }] }, refs), "(陈明 & 刘佳, 2022)");
});

test("the bibliography is one field spanning a paragraph per entry, with citeproc's formatting", () => {
  const apa = engine("apa.csl", "en-US");
  apa.setOutputFormat("html");
  const [meta, entries] = apa.makeBibliography();
  const runs = plain(citations.htmlToRuns(entries[0]));
  assert.deepEqual(runs.map((run) => run.text).join(""), "Sagiv, L., & Schwartz, S. (2022). Personal values across cultures. Annual Review of Psychology, 73, 517–546.");
  assert.deepEqual(runs.filter((run) => run.italic).map((run) => run.text), ["Annual Review of Psychology", "73"]);
  assert.deepEqual(plain(citations.htmlToRuns('<span style="font-variant:small-caps;">Lee</span> &#60;x&#x3E;<sup>2</sup>')),
    [{ text: "Lee", smallCaps: true }, { text: " <x>" }, { text: "2", vertAlign: "superscript" }]);

  const xml = citations.bibliographyOoxml(entries, meta.hangingindent);
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const paragraphs = Array.from(doc.getElementsByTagNameNS(W, "p"));
  assert.equal(paragraphs.length, 2);
  assert.equal(doc.getElementsByTagNameNS(W, "fldChar").length, 3, "one field for the whole bibliography");
  assert.equal(paragraphs[0].getElementsByTagNameNS(W, "fldChar")[0].getAttribute("w:fldCharType"), "begin");
  assert.equal(paragraphs[1].getElementsByTagNameNS(W, "fldChar")[0].getAttribute("w:fldCharType"), "end");
  assert.ok(citations.isBibliographyCode(doc.getElementsByTagNameNS(W, "instrText")[0].textContent));
  assert.equal(doc.getElementsByTagNameNS(W, "ind")[0].getAttribute("w:hanging"), "720");
  assert.equal(doc.getElementsByTagNameNS(W, "i").length, 3, "both journal titles and the volume");
  assert.ok(citations.sameText(citations.bibliographyText(entries), paragraphs.map((p) => Array.from(p.getElementsByTagNameNS(W, "t")).map((t) => t.textContent).join("")).join("\r")));

  const empty = new DOMParser().parseFromString(citations.bibliographyOoxml([], true), "application/xml");
  assert.equal(empty.getElementsByTagNameNS(W, "p").length, 1);
  assert.equal(citations.bibliographyText([]), "(No citations yet)");
  assert.match(empty.documentElement.textContent, /\(No citations yet\)/);
});

function documentXml(body) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`;
}

const run = (inner) => `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman"/></w:rPr>${inner}</w:r>`;
const field = (code, result) => [
  run('<w:fldChar w:fldCharType="begin"/>'),
  run(`<w:instrText xml:space="preserve">${code.slice(0, 12)}</w:instrText>`),
  // Word often splits a long code over several runs.
  run(`<w:instrText xml:space="preserve">${code.slice(12)}</w:instrText>`),
  run('<w:fldChar w:fldCharType="separate"/>'),
  run(`<w:t>${result}</w:t>`),
  run('<w:fldChar w:fldCharType="end"/>')
].join("");

test("the plain-text copy keeps citation text and drops our fields and controls only", () => {
  const cite = makeFieldCode({ cites: ["sagiv2022"] }, {}).replace(/"/g, "&quot;");
  const xml = documentXml([
    `<w:p>${run("<w:t xml:space=\"preserve\">Values matter </w:t>")}${field(cite, "(Sagiv, 2022)")}${run("<w:t>.</w:t>")}</w:p>`,
    `<w:p>${field(" PAGE ", "7")}</w:p>`,
    `<w:p><w:sdt><w:sdtPr><w:tag w:val="rca-cite:abc"/></w:sdtPr><w:sdtContent>${run("<w:t>(Old, 2020)</w:t>")}</w:sdtContent></w:sdt></w:p>`,
    `<w:sdt><w:sdtPr><w:tag w:val="rca-bib"/></w:sdtPr><w:sdtContent><w:p>${run("<w:t>Sagiv, L. (2022).</w:t>")}</w:p></w:sdtContent></w:sdt>`,
    `<w:p>${run('<w:fldChar w:fldCharType="begin"/>')}${run(`<w:instrText>${citations.makeBibliographyCode().replace(/"/g, "&quot;")}</w:instrText>`)}`
      + `${run('<w:fldChar w:fldCharType="separate"/>')}${run("<w:t>Lee, A. (2019).</w:t>")}</w:p>`
      + `<w:p>${run("<w:t>Wang, B. (2020).</w:t>")}${run('<w:fldChar w:fldCharType="end"/>')}</w:p>`,
    `<w:sdt><w:sdtPr><w:tag w:val="someone-else"/></w:sdtPr><w:sdtContent><w:p>${run("<w:t>keep</w:t>")}</w:p></w:sdtContent></w:sdt>`
  ].join(""));
  const stripped = stripCitationsXml(xml, { DOMParser, XMLSerializer });
  const doc = new DOMParser().parseFromString(stripped, "application/xml");
  const paragraphs = Array.from(doc.getElementsByTagNameNS(W, "p")).map((p) => p.textContent);
  assert.deepEqual(paragraphs, ["Values matter (Sagiv, 2022).", " PAGE 7", "(Old, 2020)", "Sagiv, L. (2022).", "Lee, A. (2019).", "Wang, B. (2020).", "keep"]);
  assert.ok(!stripped.includes("RCA_") && !stripped.includes("rca-"), "no trace of our citations or bibliography");
  assert.equal(doc.getElementsByTagNameNS(W, "fldChar").length, 3, "the PAGE field survives");
  assert.equal(doc.getElementsByTagNameNS(W, "sdt").length, 1, "other content controls survive");
  assert.match(stripped, /Times New Roman/, "formatting of the citation text is kept");

  const docx = zipSync({
    "[Content_Types].xml": new TextEncoder().encode("<Types/>"),
    "word/document.xml": new TextEncoder().encode(xml),
    "word/styles.xml": new TextEncoder().encode("<w:styles/>")
  });
  const { bytes, changed } = stripDocx(docx, { unzipSync, zipSync, DOMParser, XMLSerializer });
  assert.equal(changed, 1);
  const files = unzipSync(bytes);
  assert.deepEqual(Object.keys(files).sort(), ["[Content_Types].xml", "word/document.xml", "word/styles.xml"]);
  assert.ok(!new TextDecoder().decode(files["word/document.xml"]).includes("RCA"));
});

test("the task pane script parses", () => {
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(path.resolve("integrations/word/taskpane.js"), "utf8")));
});

test("documents from before the rename to MmScholar (MMRAG_CITE, mmrag-* tags) are still read", () => {
  assert.deepEqual(parseFieldCode(' ADDIN MMRAG_CITE {"keys":["lee2019"],"items":{}} ').cites, [{ key: "lee2019" }]);
  const xml = `<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body><w:p>${field(" ADDIN MMRAG_CITE {} ", "(Lee, 2019)")}</w:p>`
    + `<w:sdt><w:sdtPr><w:tag w:val="mmrag-bib"/></w:sdtPr><w:sdtContent><w:p>${run("<w:t>Lee (2019).</w:t>")}</w:p></w:sdtContent></w:sdt></w:body></w:document>`;
  const stripped = stripCitationsXml(xml, { DOMParser, XMLSerializer });
  assert.ok(!/MMRAG|mmrag|fldChar|sdt/.test(stripped));
  assert.match(stripped, /\(Lee, 2019\)[\s\S]*Lee \(2019\)\./);
  assert.match(makeFieldCode({ cites: ["a"] }, {}), /^ ADDIN RCA_CITE /, "new citations use the new name");
});

test("hand edits are shown as a word diff inside their sentence", () => {
  const diff = (from, to) => plain(citations.diffText(from, to));
  assert.deepEqual(diff("(Sagiv & Schwartz, 2022)", "(e.g., Sagiv & Schwartz, 2022)"),
    [{ type: "same", text: "(" }, { type: "ins", text: "e.g., " }, { type: "same", text: "Sagiv & Schwartz, 2022)" }]);
  // Whatever the alignment, dropping insertions gives the old text and dropping deletions the new.
  for (const [from, to] of [["(Wang, 2020)", "Wang (2020)"], ["(Lee et al., 2019)", "(Lee et al., 2019, Study 2)"], ["", "x"], ["(王, 2020)", "(王伟, 2020)"]]) {
    const parts = diff(from, to);
    assert.equal(parts.filter((part) => part.type !== "ins").map((part) => part.text).join(""), from);
    assert.equal(parts.filter((part) => part.type !== "del").map((part) => part.text).join(""), to);
  }
  assert.deepEqual(diff("(Lee, 2019)", "(Lee, 2019)"), [{ type: "same", text: "(Lee, 2019)" }]);

  const snippet = (paragraph, cite, radius) => plain(citations.contextSnippet(paragraph, cite, radius));
  assert.deepEqual(snippet("Values matter (Sagiv, 2022).\r", "(Sagiv, 2022)"), { before: "Values matter ", cite: "(Sagiv, 2022)", after: "." });
  const long = snippet("One two three four five six (Lee, 2019) seven eight nine ten eleven", "(Lee, 2019)", 12);
  assert.equal(long.before, "…five six ");
  assert.equal(long.after, " seven eight…");
  assert.deepEqual(snippet("Something else", "(Lee, 2019)"), { before: "", cite: "(Lee, 2019)", after: "" });
});

test("APA labels datasets [Data set]", () => {
  const apa = engine("apa.csl", "en-US");
  const sys = apa.sys;
  const item = { id: "wvs", type: "dataset", title: "World Values Survey", editor: [{ family: "Inglehart", given: "R." }], issued: { "date-parts": [[2014]] }, publisher: "JD Systems Institute" };
  const original = sys.retrieveItem;
  sys.retrieveItem = (id) => (id === "wvs" ? item : original(id));
  apa.updateItems(["wvs"]);
  assert.match(apa.makeBibliography()[1].join(""), /\[Data set\]/);
});

test("documents from before the rename to Read Cite + Agents (MMSCHOLAR_*, mmscholar-* tags) are still read", () => {
  assert.deepEqual(parseFieldCode(' ADDIN MMSCHOLAR_CITE {"v":2,"cites":[{"key":"lee2019"}],"items":{}} ').cites, [{ key: "lee2019" }]);
  assert.ok(citations.isBibliographyCode(' ADDIN MMSCHOLAR_BIBL {"v":1} '));
  const xml = `<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body><w:p>${field(" ADDIN MMSCHOLAR_CITE {} ", "(Lee, 2019)")}</w:p>`
    + `<w:sdt><w:sdtPr><w:tag w:val="mmscholar-bib"/></w:sdtPr><w:sdtContent><w:p>${run("<w:t>Lee (2019).</w:t>")}</w:p></w:sdtContent></w:sdt></w:body></w:document>`;
  const stripped = stripCitationsXml(xml, { DOMParser, XMLSerializer });
  assert.ok(!/MMSCHOLAR|mmscholar|fldChar|sdt/.test(stripped));
  assert.match(stripped, /\(Lee, 2019\)[\s\S]*Lee \(2019\)\./);
});
