// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parse, stringify } from "yaml";
import { TFile } from "obsidian";
import { folderNode } from "./helpers.js";
import { citekeyBase, generateCitekey, isValidCitekey, titleWord } from "../src/literature/citekeys.js";
import { EMPTY_ABSTRACT, readSection, renderItemNote, replaceHeader, replaceSection } from "../src/literature/itemNote.js";
import { attachmentKind, linkTarget } from "../src/literature/attachments.js";
import { ReferenceLibrary } from "../src/literature/library.js";
import { fulltextPath, fulltextSourceOf, pageList, renderFulltextNote, supplementPath } from "../src/literature/fulltext.js";
import { ANNOTATION_COLORS, addAnnotationToNote, setAnnotationPalette, snapToWord, decodeRects, encodeRects, mergeRects, normalizeQuote, parseAnnotations, removeAnnotationFromNote, renderAnnotation, updateAnnotationInNote } from "../src/literature/annotations.js";

// --- pure helpers ---------------------------------------------------------------------------

test("citekeys come from the first author and year, with suffixes on collisions", () => {
  assert.equal(citekeyBase({ authors: ["Russo, Claudia"], year: 2022 }), "russo2022");
  assert.equal(citekeyBase({ authors: ["林, 晓雨"], year: 2023 }), "lin2023");
  assert.equal(citekeyBase({ authors: ["林晓雨"], year: 2023 }), "lin2023");
  assert.equal(citekeyBase({ authors: ["Müller, Jörg"], year: "2019-05" }), "muller2019");
  assert.equal(citekeyBase({ authors: ["World Health Organization"], year: 2020 }), "world2020");
  assert.equal(citekeyBase({ editors: ["Lee, Ann"], title: "X" }), "leend");
  assert.equal(citekeyBase({ title: "Values matter" }), "valuesnd");
  assert.equal(generateCitekey({ authors: ["Russo, C"], year: 2022 }, new Set(["russo2022"])), "russo2022a");
  assert.equal(generateCitekey({ authors: ["Russo, C"], year: 2022 }, ["Russo2022", "russo2022a"]), "russo2022b");
  assert.ok(isValidCitekey("lee2019-supp_1"));
});

test("citekeys add the first meaningful title word, so same-surname same-year papers differ", () => {
  assert.equal(citekeyBase({ authors: ["Sagiv, Lilach"], year: 2022, title: "Personal Values Across Cultures" }), "sagiv2022personal");
  assert.equal(citekeyBase({ authors: ["Schwartz, S. H."], year: 2012, title: "Refining the theory of basic individual values" }), "schwartz2012refining");
  assert.equal(citekeyBase({ authors: ["Ryan, R."], year: 2017, title: "The Self-Determination Theory" }), "ryan2017selfdetermination");
  assert.equal(citekeyBase({ authors: ["Lee, A."], year: 2019, title: "On 2 kinds of well-being" }), "lee2019kinds");
  assert.equal(citekeyBase({ authors: ["王晓明"], year: 2020, title: "价值观与主观幸福感" }), "wang2020jiazhi");
  assert.equal(citekeyBase({ authors: ["王丽"], year: 2020, title: "基于大五人格的职业选择" }), "wang2020dawu");
  assert.equal(citekeyBase({ authors: ["王丽"], year: 2020, title: "从众行为研究" }), "wang2020congzhong");
  assert.equal(citekeyBase({ authors: ["Li, M."], year: 2021, title: "“慢行”：COVID-19 之后" }), "li2021manxing");
  assert.equal(titleWord("The the of"), "");
});

test("Chinese surnames use their surname reading, and title polyphones follow their word", () => {
  assert.equal(citekeyBase({ authors: ["曾国藩"], year: 2020 }), "zeng2020");
  assert.equal(citekeyBase({ authors: ["单, 霁翔"], year: 2020 }), "shan2020");
  assert.equal(citekeyBase({ authors: ["解缙"], year: 2020 }), "xie2020");
  assert.equal(citekeyBase({ authors: ["欧阳修"], year: 2020 }), "ouyang2020");
  assert.equal(citekeyBase({ authors: ["长孙无忌"], year: 2020 }), "zhangsun2020");
  assert.equal(titleWord("重庆城市居民的幸福感"), "chongqing");
  assert.equal(titleWord("重要他人对青少年的影响"), "zhongyao");
  assert.equal(titleWord("银行职员的职业倦怠"), "yinhang");
  assert.ok(!isValidCitekey("lee 2019") && !isValidCitekey("-x") && !isValidCitekey(""));
});

test("the note template keeps a header, an abstract and a protected notes section", () => {
  const note = renderItemNote({ citekey: "lee2019", title: "Testing values", authors: ["Lee, Julie", "Ye, Sam"], year: 2019, "container-title": "Assessment", volume: "26", issue: "2", pages: "166-180" }, { abstract: "Short abstract." });
  assert.match(note, /^---\ncitekey: "lee2019"\ntitle: "Testing values"\n/);
  assert.match(note, /\n# Testing values\n\nLee & Ye · 2019 · \*Assessment\* · 26\(2\), 166-180\n/);
  assert.equal(readSection(note, "Abstract"), "Short abstract.");
  assert.match(note, /## My notes\n\n%%/);

  const empty = renderItemNote({ citekey: "x2020", title: "X" });
  assert.ok(empty.includes(EMPTY_ABSTRACT));
  assert.equal(readSection(empty, "Abstract"), "");

  const withNotes = note.replace(/%%.*%%/, "My own thoughts.");
  const retitled = replaceHeader(withNotes, { citekey: "lee2019", title: "Renamed", authors: ["Lee, Julie"], year: 2020 });
  assert.match(retitled, /\n# Renamed\n\nLee · 2020\n\n## Abstract/);
  assert.ok(retitled.includes("My own thoughts."));
  assert.ok(retitled.startsWith("---\ncitekey"), "frontmatter is untouched");

  const newAbstract = replaceSection(retitled, "Abstract", "Updated abstract.");
  assert.equal(readSection(newAbstract, "Abstract"), "Updated abstract.");
  assert.ok(newAbstract.includes("My own thoughts."));
  const inserted = replaceSection("---\na: 1\n---\n# T\n\n## My notes\n\nmine\n", "Abstract", "New.");
  assert.ok(inserted.indexOf("## Abstract") < inserted.indexOf("## My notes"));
});

test("PDF links", () => {
  assert.equal(linkTarget("[[ReadCiteAgents/References/PDFs/a.pdf|alias]]"), "ReadCiteAgents/References/PDFs/a.pdf");
  assert.equal(linkTarget("[[a.pdf#page=3]]"), "a.pdf");
});

// --- ReferenceLibrary against an in-memory vault --------------------------------------------

function memoryVault() {
  const files = new Map();
  const trashed = [];
  const makeFile = (path) => {
    const file = Object.assign(new TFile(), { path });
    file.name = path.split("/").pop();
    file.basename = file.name.replace(/\.[^.]+$/, "");
    file.extension = file.name.split(".").pop();
    file.stat = { size: 0, mtime: 1 };
    return file;
  };
  const frontmatterOf = (text) => {
    const match = text.match(/^---\n([\s\S]*?)\n---/);
    return match ? parse(match[1]) || {} : null;
  };
  const vault = {
    getMarkdownFiles: () => [...files.values()].filter((entry) => entry.file.extension === "md").map((entry) => entry.file),
    getFiles: () => [...files.values()].map((entry) => entry.file),
    getAbstractFileByPath: (path) => files.get(path)?.file || folderNode([...files.values()].map((entry) => entry.file), path),
    create: async (path, text) => {
      if (files.has(path)) throw new Error("exists");
      const file = makeFile(path);
      files.set(path, { file, text });
      return file;
    },
    createBinary: async (path, data) => {
      const file = makeFile(path);
      files.set(path, { file, data });
      return file;
    },
    modifyBinary: async (file, data) => {
      files.get(file.path).data = data;
    },
    createFolder: async () => {},
    adapter: { exists: async () => true },
    process: async (file, transform) => {
      const entry = files.get(file.path);
      entry.text = transform(entry.text);
    },
    cachedRead: async (file) => files.get(file.path).text
  };
  const app = {
    vault,
    metadataCache: {
      getFileCache: (file) => {
        const entry = files.get(file.path);
        if (!entry?.text) return null;
        // Body links only, like Obsidian (frontmatter links are reported separately).
        const body = entry.text.replace(/^---\n[\s\S]*?\n---/, "");
        const links = Array.from(body.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g), (match) => ({ link: match[1] }));
        const blocks = Object.fromEntries(Array.from(body.matchAll(/\^([A-Za-z0-9-]+)\s*$/gm), (match) => [match[1], {}]));
        return { frontmatter: frontmatterOf(entry.text), links, blocks };
      },
      getFirstLinkpathDest: (link) => files.get(link)?.file || null
    },
    fileManager: {
      processFrontMatter: async (file, mutate) => {
        const entry = files.get(file.path);
        const frontmatter = frontmatterOf(entry.text) || {};
        mutate(frontmatter);
        entry.text = entry.text.replace(/^---\n[\s\S]*?\n---/, `---\n${stringify(frontmatter, { lineWidth: 0 }).trimEnd()}\n---`);
      },
      trashFile: async (file) => {
        trashed.push(file.path);
        files.delete(file.path);
      },
      renameFile: async (file, newPath) => {
        const entry = files.get(file.path);
        files.delete(file.path);
        const moved = makeFile(newPath);
        files.set(newPath, { ...entry, file: moved });
        Object.assign(file, moved);
      }
    }
  };
  return { app, files, trashed, text: (path) => files.get(path)?.text };
}

const ITEMS = "ReadCiteAgents/References/Items";
const PDFS = "ReadCiteAgents/References/PDFs";

test("creating a reference writes a complete note with a fresh citekey", async () => {
  const { app, text } = memoryVault();
  const library = new ReferenceLibrary(app);
  const file = await library.createItem({ type: "book", title: "Values", authors: ["Schwartz, Shalom H."], year: 2012, publisher: "" }, { abstract: "About values.", collection: "价值观/理论" });
  assert.equal(file.path, `${ITEMS}/schwartz2012values.md`);
  const [entry] = library.entries();
  assert.equal(entry.citekey, "schwartz2012values");
  assert.deepEqual(entry.collections, ["价值观/理论"]);
  assert.equal(entry.evidence, "abstract");
  assert.ok(!/publisher/.test(text(file.path)), "empty fields are not written");
  const second = await library.createItem({ type: "book", title: "Values II", authors: ["Schwartz, S"], year: 2012 });
  assert.equal(second.basename, "schwartz2012valuesa");
  await assert.rejects(library.createItem({ citekey: "schwartz2012values", title: "Dup" }), /already used/);
});

test("editing updates the shown fields, the header and the abstract, and keeps my notes", async () => {
  const { app, text } = memoryVault();
  const library = new ReferenceLibrary(app);
  const file = await library.createItem({ type: "article-journal", title: "Old title", authors: ["Lee, Julie"], year: 2019, publisher: "Kept publisher" });
  await app.vault.process(file, (current) => current.replace(/%%.*%%/, "My own thoughts."));
  await library.updateItem(file, { type: "article-journal", title: "New title", authors: ["Lee, Julie"], year: 2020, "container-title": "Assessment", volume: "" },
    ["title", "authors", "year", "container-title", "volume"], "Fresh abstract.");
  const note = text(file.path);
  const [entry] = library.entries();
  assert.equal(entry.title, "New title");
  assert.equal(entry.year, 2020);
  assert.equal(entry.publisher, "Kept publisher", "fields the form did not show are left alone");
  assert.match(note, /\n# New title\n\nLee · 2020 · \*Assessment\*\n/);
  assert.equal(readSection(note, "Abstract"), "Fresh abstract.");
  assert.ok(note.includes("My own thoughts."));
  assert.equal(entry.evidence, "abstract");
});

test("PDFs attach as <citekey>.pdf, replace cleanly and link themselves by name", async () => {
  const { app, files, trashed } = memoryVault();
  const library = new ReferenceLibrary(app);
  await library.createItem({ type: "article-journal", title: "A", authors: ["Lee, J"], year: 2019 });
  await library.createItem({ type: "article-journal", title: "B", authors: ["Sagiv, L"], year: 2022 });
  const lee = () => library.entries().find((entry) => entry.citekey === "lee2019");

  await library.attachPdf(lee(), { data: new ArrayBuffer(4) });
  assert.equal(lee().pdf.path, `${PDFS}/lee2019.pdf`);
  assert.equal(lee().evidence, "pdf");
  assert.equal(lee().pdfLink, `[[${PDFS}/lee2019.pdf]]`);

  await library.attachPdf(lee(), { data: new ArrayBuffer(8) });
  assert.deepEqual(trashed, [`${PDFS}/lee2019.pdf`], "the replaced PDF goes to trash");
  assert.ok(files.has(`${PDFS}/lee2019.pdf`));

  const download = await app.vault.createBinary(`${PDFS}/1-s2.0-S019.pdf`, new ArrayBuffer(1));
  const sagiv = library.entries().find((entry) => entry.citekey === "sagiv2022");
  await library.attachPdf(sagiv, { file: download });
  assert.ok(files.has(`${PDFS}/sagiv2022.pdf`) && !files.has(`${PDFS}/1-s2.0-S019.pdf`), "a vault PDF is renamed to its citekey");

  await library.detachPdf(library.entries().find((entry) => entry.citekey === "sagiv2022"));
  assert.ok(files.has(`${PDFS}/sagiv2022.pdf`), "unlinking keeps the file");
  assert.equal(library.entries().find((entry) => entry.citekey === "sagiv2022").pdf, null);
  await library.autoLinkByFilename(app.vault.getAbstractFileByPath(`${PDFS}/sagiv2022.pdf`));
  assert.equal(library.entries().find((entry) => entry.citekey === "sagiv2022").pdf.path, `${PDFS}/sagiv2022.pdf`);

  const stray = await app.vault.createBinary(`${PDFS}/lee2019-copy.pdf`, new ArrayBuffer(1));
  await library.autoLinkByFilename(stray);
  assert.equal(lee().pdf.path, `${PDFS}/lee2019.pdf`, "names that are not a citekey do not auto-link");

  await app.vault.createBinary(`${PDFS}/occupied.pdf`, new ArrayBuffer(1));
  await library.createItem({ citekey: "occupied", title: "C" });
  const blocked = await app.vault.createBinary(`${PDFS}/other.pdf`, new ArrayBuffer(1));
  await assert.rejects(library.attachPdf(library.entries().find((entry) => entry.citekey === "occupied"), { file: blocked }), /already exists/);
});

test("trashing a reference can take its PDF along", async () => {
  const { app, trashed } = memoryVault();
  const library = new ReferenceLibrary(app);
  await library.createItem({ title: "A", authors: ["Lee, J"], year: 2019 });
  await library.attachPdf(library.entries()[0], { data: new ArrayBuffer(1) });
  await library.trashItem(library.entries()[0], { withPdf: true });
  assert.deepEqual(trashed.sort(), [`${ITEMS}/lee2019.md`, `${PDFS}/lee2019.pdf`]);
});

// --- annotations -----------------------------------------------------------------------------

const RECTS = [{ page: 3, x: 0.12, y: 0.34, w: 0.5, h: 0.015 }, { page: 3, x: 0.1, y: 0.36, w: 0.2, h: 0.015 }];
const NOTE = "---\ncitekey: s\n---\n# T\n\n## Abstract\n\nA.\n\n## My notes\n\nmine";

test("highlight geometry and quotes are normalised", () => {
  assert.equal(encodeRects(RECTS), "3:0.1200,0.3400,0.5000,0.0150;3:0.1000,0.3600,0.2000,0.0150");
  assert.deepEqual(decodeRects(encodeRects(RECTS)), RECTS);
  assert.deepEqual(decodeRects("junk;2:0.1,0.2,0.3,0.04"), [{ page: 2, x: 0.1, y: 0.2, w: 0.3, h: 0.04 }]);
  // Spans on one line merge; the next line and the next page stay apart.
  const merged = mergeRects([
    { page: 1, x: 0.1, y: 0.2, w: 0.1, h: 0.02 },
    { page: 1, x: 0.21, y: 0.201, w: 0.2, h: 0.019 },
    { page: 1, x: 0.1, y: 0.23, w: 0.3, h: 0.02 },
    { page: 2, x: 0.1, y: 0.2, w: 0.1, h: 0.02 }
  ]);
  assert.equal(merged.length, 3);
  assert.ok(Math.abs(merged[0].w - 0.31) < 1e-9);
  assert.equal(normalizeQuote("self-con-\ncept   clarity\n and  values "), "self-concept clarity and values");
});

test("plain highlights go to Highlights as one line, commented ones to Annotations as a callout", () => {
  const plain = { id: "h1abc", citekey: "s", color: "yellow", pageLabel: "519", rects: RECTS, quote: "Values guide behavior." };
  assert.equal(renderAnnotation(plain),
    "- 🟡 Values guide behavior. · p. 519 [↗](obsidian://rca-pdf?key=s&a=h1abc) %%rca 3:0.1200,0.3400,0.5000,0.0150;3:0.1000,0.3600,0.2000,0.0150%% ^h1abc");
  let note = addAnnotationToNote(NOTE, plain);
  note = addAnnotationToNote(note, { ...plain, id: "h2def", color: "", quote: "Second %% line\nwraps." });
  note = addAnnotationToNote(note, { ...plain, id: "h3ghi", color: "red", comment: "I doubt this.\nSee Lee 2019." });
  assert.match(note, /## Abstract\n\nA\.\n\n## Annotations\n\n> \[!highlight\|red\] p\. 519 · \[↗\]\(obsidian:\/\/rca-pdf\?key=s&a=h3ghi\) %%rca 3:[^%]+%%\n> Values guide behavior\.\n>\n> 💬 I doubt this\.\n> See Lee 2019\.\n\n\^h3ghi\n\n## Highlights\n\n- 🟡 [^\n]+\^h1abc\n- ⚪ Second % line wraps\. [^\n]+\^h2def\n\n## My notes\n\nmine$/);

  const annotations = parseAnnotations(note);
  assert.deepEqual(annotations.map((a) => [a.id, a.kind, a.color, a.page, a.pageLabel]),
    [["h3ghi", "comment", "red", 3, "519"], ["h1abc", "highlight", "yellow", 3, "519"], ["h2def", "highlight", "", 3, "519"]]);
  assert.equal(annotations[0].comment, "I doubt this.\nSee Lee 2019.");
  assert.equal(annotations[0].quote, "Values guide behavior.");
  assert.deepEqual(annotations[1].rects, RECTS);

  // Adding a comment moves a highlight to Annotations; clearing it moves it back; colour changes stay put.
  const commented = updateAnnotationInNote(note, "h1abc", { comment: "Key claim." }, "s");
  assert.deepEqual(parseAnnotations(commented).map((a) => [a.id, a.kind]), [["h3ghi", "comment"], ["h1abc", "comment"], ["h2def", "highlight"]]);
  const cleared = updateAnnotationInNote(commented, "h3ghi", { comment: "" }, "s");
  assert.deepEqual(parseAnnotations(cleared).map((a) => [a.id, a.kind, a.color]), [["h1abc", "comment", "yellow"], ["h2def", "highlight", ""], ["h3ghi", "highlight", "red"]]);
  const recoloured = updateAnnotationInNote(note, "h2def", { color: "green" }, "s");
  assert.match(recoloured, /- 🟢 Second/);

  // Deleting the last entry of a section removes the section; my notes are never touched.
  let emptied = removeAnnotationFromNote(note, "h3ghi");
  assert.ok(!emptied.includes("## Annotations"));
  emptied = removeAnnotationFromNote(removeAnnotationFromNote(emptied, "h1abc"), "h2def");
  assert.equal(emptied, NOTE);
  assert.throws(() => removeAnnotationFromNote(NOTE, "nope"), /not found/);
});

test("underlines are highlights drawn differently: stored in the hidden geometry, either section", () => {
  const plain = { id: "h1abc", color: "blue", style: "underline", pageLabel: "519", rects: RECTS, quote: "Values guide behavior.", comment: "", citekey: "s" };
  assert.match(renderAnnotation(plain), /%%rca underline 3:0\.1200,[^%]+%% \^h1abc$/);
  let note = addAnnotationToNote(NOTE, plain);
  note = addAnnotationToNote(note, { ...plain, id: "h2def", style: "highlight", comment: "Why?" });
  assert.deepEqual(parseAnnotations(note).map((a) => [a.id, a.kind, a.style, a.color]), [["h2def", "comment", "highlight", "blue"], ["h1abc", "highlight", "underline", "blue"]]);
  assert.deepEqual(parseAnnotations(note)[1].rects, RECTS);
  // Switching style keeps the comment and the section; a comment keeps the style.
  const switched = updateAnnotationInNote(note, "h2def", { style: "underline" }, "s");
  assert.deepEqual(parseAnnotations(switched).map((a) => [a.id, a.style, a.comment]), [["h2def", "underline", "Why?"], ["h1abc", "underline", ""]]);
  const commented = updateAnnotationInNote(note, "h1abc", { comment: "Note." }, "s");
  assert.deepEqual(parseAnnotations(commented).find((a) => a.id === "h1abc").style, "underline");
});

test("the library adds, counts, updates and deletes annotations in the note", async () => {
  const { app, text } = memoryVault();
  const library = new ReferenceLibrary(app);
  const item = await library.createItem({ title: "Values", authors: ["Lee, A"], year: 2019 });
  let [entry] = library.entries();
  const id = await library.addAnnotation(entry, { color: "yellow", rects: RECTS, quote: "Values guide behavior.", pageLabel: "3", comment: "" });
  assert.match(id, /^h[a-z0-9]{4}$/);
  const second = await library.addAnnotation(entry, { color: "blue", rects: RECTS, quote: "A definition.", pageLabel: "3", comment: "Use this definition." });
  [entry] = library.entries();
  assert.equal(entry.annotationCount, 2);
  assert.equal(library.entryByCitekey(entry.citekey.toUpperCase())?.file, entry.file);
  assert.equal(library.entryByCitekey("missing"), null);
  await library.updateAnnotation(entry, id, { comment: "Now with a thought." });
  assert.deepEqual((await library.annotations(entry)).map((a) => a.kind), ["comment", "comment"]);
  await library.deleteAnnotation(entry, second);
  assert.deepEqual((await library.annotations(entry)).map((a) => a.id), [id]);
  assert.match(text(item.path), /## My notes/);
});

test("a full text records which pages were read with OCR and which to check", () => {
  assert.equal(pageList([7, 1, 2, 3, 9, 10, 3]), "1-3, 7, 9-10");
  assert.equal(pageList([]), "");
  const note = renderFulltextNote({ citekey: "lin2023", sourcePath: `${PDFS}/lin2023.pdf`, sourceModified: 5, pages: 10, ocr: true, ocrPages: [5, 6, 7], checkPages: [7], formulas: false, converted: "2026-11-14" }, "<!-- page 1 -->");
  assert.match(note, /\nocr: true\nocr-pages: "5-7"\ncheck-pages: "7"\n/);
  assert.doesNotMatch(renderFulltextNote({ citekey: "a", sourcePath: `${PDFS}/a.pdf`, pages: 1, converted: "2026-11-14" }, ""), /ocr-pages|check-pages/);
});

test("a reference's full text is Fulltext/<citekey>.md, and makes it full-text evidence", async () => {
  const note = renderFulltextNote({ citekey: "lee2019", sourcePath: `${PDFS}/lee2019.pdf`, sourceModified: 5, pages: 2, ocr: true, formulas: true, converted: "2026-09-25" },
    "<!-- page 1 -->\n\nIntro.\n\n<!-- page 2 -->\n\nMore.\n");
  assert.equal(note, [
    "---",
    "citekey: \"lee2019\"",
    "pages: 2",
    `source: "[[${PDFS}/lee2019.pdf]]"`,
    "ocr: true",
    "formulas: true",
    "source-modified: 5",
    "converted: \"2026-09-25\"",
    "---",
    "%% Full text of lee2019, converted by Read Cite \+ Agents from its PDF. Don't edit it: it is replaced when the file is converted again. %%",
    "",
    "<!-- page 1 -->\n\nIntro.\n\n<!-- page 2 -->\n\nMore.",
    ""
  ].join("\n"));

  const { app, trashed } = memoryVault();
  const library = new ReferenceLibrary(app);
  await library.createItem({ title: "Values", authors: ["Lee, A"], year: 2019 });
  let [entry] = library.entries();
  assert.equal(entry.fulltext, null);
  await library.attachPdf(entry, { data: new ArrayBuffer(1) });
  [entry] = library.entries();
  assert.equal(entry.evidence, "pdf");
  const pdfModified = entry.pdf.stat.mtime;
  // Notes converted before Word support recorded "pdf-modified"; they are still read.
  await app.vault.create(fulltextPath(entry.citekey), `---\ncitekey: "${entry.citekey}"\nsource: "[[${entry.pdf.path}]]"\npdf-modified: ${pdfModified}\n---\nx`);
  [entry] = library.entries();
  assert.equal(entry.fulltext.path, `ReadCiteAgents/References/Fulltext/${entry.citekey}.md`);
  assert.equal(entry.evidence, "fulltext");
  assert.equal(entry.fulltextOutdated, null);
  entry.pdf.stat.mtime = pdfModified + 10;
  assert.equal(library.entries()[0].fulltextOutdated, "changed", "a PDF replaced after conversion marks the full text outdated");
  await library.trashItem(library.entries()[0], { withPdf: true });
  assert.ok(trashed.includes(fulltextPath(entry.citekey)), "trashing with the PDF takes the full text along");
});

test("Word files are attachments; without a PDF one is the full text, with a PDF it can be indexed", async () => {
  const { app, files, trashed, text } = memoryVault();
  const library = new ReferenceLibrary(app);
  await library.createItem({ title: "Working paper", authors: ["Wang, W"], year: 2024 });
  let [entry] = library.entries();
  const draft = await library.attachFile(entry, { name: "Draft v2: final?.docx", data: new ArrayBuffer(2) });
  assert.equal(draft.path, `ReadCiteAgents/References/Attachments/${entry.citekey}/Draft v2 final .docx`, "stored under the citekey, with a vault-safe name");
  await library.attachFile(entry, { name: "Draft v2: final?.docx", data: new ArrayBuffer(3) });
  assert.equal(files.get(draft.path).data.byteLength, 3, "the same name replaces the file");
  assert.match(text(entry.file.path), /attachments:\n {2}- "\[\[ReadCiteAgents\/References\/Attachments\/.*Draft v2 final \.docx\]\]"\n/);
  [entry] = library.entries();
  assert.equal(entry.attachmentFiles.length, 1, "attached once");
  assert.equal(fulltextSourceOf(entry), entry.attachmentFiles[0], "without a PDF, the Word file is the full-text source");
  assert.equal(entry.evidence, "metadata");

  await app.vault.create(fulltextPath(entry.citekey), renderFulltextNote({ citekey: entry.citekey, sourcePath: draft.path, sourceModified: 1, pages: 0, converted: "2026-09-26" }, "# Working paper\n\nText."));
  [entry] = library.entries();
  assert.equal(entry.evidence, "fulltext");
  assert.equal(entry.fulltextFrom, "word");
  assert.match(text(entry.fulltext.path), /converted by Read Cite \+ Agents from a Word document/);

  await library.attachPdf(entry, { data: new ArrayBuffer(1) });
  [entry] = library.entries();
  assert.equal(entry.fulltextSource, entry.pdf, "a PDF takes over as the source");
  assert.equal(entry.fulltextOutdated, "replaced", "the Word-based full text should be converted again from the PDF");

  const supplement = supplementPath(entry.citekey, draft);
  assert.equal(supplement, `ReadCiteAgents/References/Fulltext/${entry.citekey} - Draft v2 final .md`);
  await app.vault.create(supplement, renderFulltextNote({ citekey: entry.citekey, sourcePath: draft.path, sourceModified: 1, pages: 0, converted: "2026-09-26", supplement: true }, "Text."));
  [entry] = library.entries();
  assert.equal(entry.supplements.get(draft.path).path, supplement);
  assert.match(text(supplement), /supplement: true/);
  await library.removeAttachment(entry, entry.attachmentFiles[0]);
  assert.ok(trashed.includes(draft.path) && trashed.includes(supplement), "the attachment goes with its Markdown");
  assert.ok(!trashed.includes(fulltextPath(entry.citekey)), "the full text did not come from it");
  assert.doesNotMatch(text(entry.file.path), /attachments/);
  assert.equal(attachmentKind("Paper.DOCX"), "word");
  assert.equal(attachmentKind("old.doc"), "old-word");
  assert.equal(attachmentKind("data.xlsx"), null);
});

test("custom highlight colours replace the defaults per slot; bad values fall back", () => {
  setAnnotationPalette({ yellow: "#AA00FF", red: "nope" });
  assert.deepEqual(ANNOTATION_COLORS.map((color) => color.hex), ["#aa00ff", "#ea5252", "#2ea043", "#086ddd"]);
  setAnnotationPalette({});
  assert.equal(ANNOTATION_COLORS[0].hex, "#ffd000");
});

test("selection ends inside a word move to the word's edges; Chinese text is left exact", () => {
  const text = "psi might be a primitive form of";
  assert.equal(snapToWord(text, text.indexOf("rimitive"), -1), text.indexOf("primitive"));
  assert.equal(snapToWord(text, text.indexOf("tive form"), 1), text.indexOf(" form"));
  // Already on an edge (or on a space): unchanged.
  assert.equal(snapToWord(text, text.indexOf("primitive"), -1), text.indexOf("primitive"));
  assert.equal(snapToWord(text, text.indexOf(" form"), 1), text.indexOf(" form"));
  assert.equal(snapToWord("Eysenck’s (1966)", 3, 1), 9);
  assert.equal(snapToWord("价值观的结构", 2, -1), 2);
});

test("notes written before the rename to Read Cite + Agents (%%mmscholar markers) are still read", () => {
  const plain = { id: "h1abc", citekey: "s", color: "yellow", pageLabel: "519", rects: RECTS, quote: "Values guide behavior." };
  let note = addAnnotationToNote(NOTE, plain);
  note = addAnnotationToNote(note, { ...plain, id: "h2def", color: "red", comment: "Why?" });
  const legacy = note.replace(/%%rca /g, "%%mmscholar ").replace(/obsidian:\/\/rca-pdf/g, "obsidian://mmscholar-pdf");
  assert.ok(legacy.includes("%%mmscholar 3:") && !legacy.includes("%%rca"));
  assert.deepEqual(parseAnnotations(legacy).map((a) => [a.id, a.kind, a.page]), [["h2def", "comment", 3], ["h1abc", "highlight", 3]]);
  assert.deepEqual(parseAnnotations(legacy)[1].rects, RECTS);
});
