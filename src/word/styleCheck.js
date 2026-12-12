import * as vm from "vm";
import { STYLES_FOLDER, collectStyles, parseStyleInfo } from "./styles.js";

// Checks a citation style before it can be saved to the Styles folder (used for the styles the AI
// writes, styleAi.js): the XML is well formed, the style is one the Word add-in can use (styles.js
// collectStyles: an in-text style with a citation format, its parent at hand when it has one), and
// the add-in's own citeproc renders a citation and a reference list from sample references with it.
// The samples are made up and cover what styles treat differently: a journal article with three
// authors and a DOI, a book, a chapter in an edited book, and two works in Chinese. As in Word,
// a style in English cites the works in Chinese in English (citations.js itemsForStyle): the
// article has an English title, the book has none.

export const SAMPLE_REFERENCES = [
  {
    id: "sample-article",
    type: "article-journal",
    title: "Made-up findings on everyday attention",
    author: [{ family: "Rivera", given: "Ana" }, { family: "Okafor", given: "Ben" }, { family: "Lindqvist", given: "Clara" }],
    "container-title": "Journal of Sample Studies",
    volume: "12",
    issue: "3",
    page: "45-67",
    DOI: "10.9999/sample.2021.003",
    issued: { "date-parts": [[2021]] },
    language: "en"
  },
  {
    id: "sample-book",
    type: "book",
    title: "A sample book about method",
    author: [{ family: "Hart", given: "Daniel" }],
    publisher: "Example Press",
    "publisher-place": "Springfield",
    issued: { "date-parts": [[2019]] },
    language: "en"
  },
  {
    id: "sample-chapter",
    type: "chapter",
    title: "A chapter in a made-up volume",
    author: [{ family: "Moreau", given: "Elise" }],
    editor: [{ family: "Grant", given: "Fay" }],
    "container-title": "Handbook of placeholder research",
    publisher: "Example Press",
    "publisher-place": "Springfield",
    page: "101-120",
    issued: { "date-parts": [[2020]] },
    language: "en"
  },
  {
    id: "sample-zh-article",
    type: "article-journal",
    title: "示例研究：虚构数据的分析",
    author: [{ family: "陈明" }, { family: "刘佳" }],
    "container-title": "示例学报",
    volume: "8",
    issue: "2",
    page: "10-20",
    issued: { "date-parts": [[2022]] },
    language: "zh",
    "rca-english": {
      author: [{ family: "Chen", given: "Ming" }, { family: "Liu", given: "Jia" }],
      title: "A sample study: Analysing made-up data",
      "container-title": "Acta Exempli Sinica"
    }
  },
  {
    id: "sample-zh-book",
    type: "book",
    title: "虚构的方法论",
    author: [{ family: "王芳" }],
    publisher: "示例出版社",
    "publisher-place": "北京",
    issued: { "date-parts": [[2018]] },
    language: "zh",
    "rca-english": { author: [{ family: "Wang", given: "Fang" }], "publisher-place": "Beijing" }
  }
];

// The references the preview's in-text citation cites together: one in English, one in Chinese.
const PREVIEW_CLUSTER = ["sample-article", "sample-zh-article"];

// The first problem of an XML text's structure, or null: an unclosed or mismatched tag, text after
// the root element, a broken comment. Not a full XML parser: enough to tell the AI where its style
// breaks (citeproc's own errors say little), with the line number.
export function xmlProblem(xml) {
  const text = String(xml || "");
  const lineAt = (index) => text.slice(0, index).split("\n").length;
  const stack = [];
  let rootClosed = false;
  const tags = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<\?[\s\S]*?(?:\?>|$)|<!DOCTYPE[^>]*>|<\/?([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<[^>]*>?/g;
  let match;
  while ((match = tags.exec(text))) {
    const [tag, name, , selfClosing] = match;
    const line = lineAt(match.index);
    if (tag.startsWith("<!--")) {
      if (!tag.endsWith("-->")) return `line ${line}: a comment is never closed`;
      continue;
    }
    if (tag.startsWith("<![CDATA[") || tag.startsWith("<?") || tag.startsWith("<!DOCTYPE")) continue;
    if (!name) return `line ${line}: a broken tag (${tag.slice(0, 40)})`;
    if (tag.startsWith("</")) {
      const open = stack.pop();
      if (!open) return `line ${line}: </${name}> closes nothing`;
      if (open.name !== name) return `line ${line}: </${name}> closes <${open.name}> from line ${open.line}`;
      if (stack.length === 0) rootClosed = true;
      continue;
    }
    if (rootClosed) return `line ${line}: <${name}> comes after the root element`;
    if (!selfClosing) stack.push({ name, line });
    else if (stack.length === 0) rootClosed = true;
  }
  if (stack.length) return `<${stack[stack.length - 1].name}> from line ${stack[stack.length - 1].line} is never closed`;
  if (!rootClosed) return "no root element";
  return null;
}

// citeproc from the add-in's files that main.js carries ("vendor/citeproc.js"), run once in a
// context of its own, as the task pane runs it. → CSL (citeproc's module).
let cachedCiteproc = null;
export function loadCiteproc(addinFiles) {
  if (cachedCiteproc) return cachedCiteproc;
  const sandbox = { module: { exports: {} }, console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(addinFiles["vendor/citeproc.js"][1], sandbox);
  cachedCiteproc = sandbox.module.exports;
  return cachedCiteproc;
}

// The task pane's helpers (integrations/word/citations.js, RcaCite), run like citeproc above.
let cachedCite = null;
export function loadCiteHelpers(addinFiles) {
  if (cachedCite) return cachedCite;
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(addinFiles["citations.js"][1], sandbox);
  cachedCite = sandbox.RcaCite;
  return cachedCite;
}

// The locales the add-in carries, by language: { "en-US": xml, "zh-CN": xml }.
export function builtInLocales(addinFiles) {
  const locales = {};
  for (const [name, [, text]] of Object.entries(addinFiles)) {
    const match = name.match(/^csl\/locales-(.+)\.xml$/);
    if (match) locales[match[1]] = text;
  }
  return locales;
}

// Checks `xml` as the style file `path` would be in the folder, next to the folder's other files.
// → { ok, problems, warnings, style (collectStyles' entry), preview: { citation, bibliography } }.
// `CSL` is citeproc (loadCiteproc), `builtIns` the add-in's styles (styles.js builtInStyles),
// `locales` its locales (builtInLocales), `files` the folder's files ([{ path, text }]), `cite` the
// task pane's helpers (loadCiteHelpers), which cite the samples in Chinese as the style would.
export function checkStyle(xml, { CSL, cite = null, builtIns, locales, files = [], path = `${STYLES_FOLDER}/new-style.csl` }) {
  const fail = (problem, style = null) => ({ ok: false, problems: [problem], warnings: style?.warnings || [], style, preview: null });
  const structure = xmlProblem(xml);
  if (structure) return fail(`the XML is broken: ${structure}`);
  const others = files.filter((file) => file.path !== path);
  const id = parseStyleInfo(xml)?.id;
  const same = id && others.find((file) => /\.csl$/i.test(file.path) && parseStyleInfo(file.text)?.id === id);
  if (same) return fail(`the same style as ${same.path}`);
  const style = collectStyles([...others, { path, text: xml }], builtIns).find((entry) => entry.path === path);
  if (!style) return fail("it isn't a .csl file");
  if (style.problems.length) return fail(style.problems.join("; "), style);
  if (!/<bibliography\b/.test(style.xml)) return fail("the style has no bibliography (reference list) format", style);
  const retrieveLocale = (language) => {
    const wanted = String(language || "");
    if (wanted === style.locale && style.localeXml) return style.localeXml;
    if (locales[wanted]) return locales[wanted];
    const sameLanguage = Object.keys(locales).find((key) => key.split("-")[0] === wanted.split("-")[0]);
    return locales[sameLanguage] || locales["en-US"];
  };
  const byId = new Map(SAMPLE_REFERENCES.map((reference) => [reference.id, cite ? cite.itemForStyle(reference, style) : reference]));
  let citation;
  let bibliography;
  try {
    const rendered = new CSL.Engine({ retrieveLocale, retrieveItem: (id) => byId.get(id) }, style.xml, style.locale, true);
    rendered.updateItems([...byId.keys()]);
    rendered.setOutputFormat("text");
    for (const id of byId.keys()) {
      const single = rendered.makeCitationCluster([{ id }]);
      if (!String(single || "").trim() || /\[CSL STYLE ERROR/i.test(single)) return fail(`the citation of a sample ${byId.get(id).type} came out empty`, style);
    }
    citation = String(rendered.makeCitationCluster(PREVIEW_CLUSTER.map((id) => ({ id }))) || "").trim();
    const made = rendered.makeBibliography();
    // An array of this realm, not citeproc's context.
    bibliography = made ? Array.from(made[1], (entry) => String(entry).trim()) : [];
  } catch (error) {
    return fail(`citeproc couldn't render with it: ${error?.message || error}`, style);
  }
  if (!citation) return fail("the in-text citation came out empty", style);
  if (bibliography.length !== byId.size || bibliography.some((entry) => !entry)) {
    return fail(`the reference list has ${bibliography.filter(Boolean).length} entries for ${byId.size} sample references`, style);
  }
  const errorText = [citation, ...bibliography].find((text) => /\[CSL STYLE ERROR/i.test(text));
  if (errorText) return fail(`citeproc reported an error: ${errorText}`, style);
  return { ok: true, problems: [], warnings: style.warnings, style, preview: { citation, bibliography } };
}
