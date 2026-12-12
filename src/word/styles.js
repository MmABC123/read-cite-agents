import { RCA_ROOT_FOLDER } from "../constants.js";
import { filesInFolder, isInsideFolder } from "../paths.js";
import { decodeEntities } from "../format.js";

// Citation styles for the Word add-in beyond the two it carries (integrations/word/csl): any CSL
// style the researcher puts in ReadCiteAgents/Styles, such as a .csl file from the CSL style
// repository (zotero.org/styles). A journal's style there is often a "dependent" one that only
// names its parent; the parent must then be a built-in style or another file in the folder.
// Languages the add-in doesn't carry (it has en-US and zh-CN) come from locales-xx-XX.xml files
// in the same folder, from the CSL locales repository; without one a style falls back to English.
// Nothing here goes online: the folder is the researcher's.

export const STYLES_FOLDER = `${RCA_ROOT_FOLDER}/Styles`;
export const APA_STYLE_ID = "http://www.zotero.org/styles/apa";
const CSL_NAMESPACE = "http://purl.org/net/xbiblio/csl";
const BUILT_IN_LOCALES = ["en-US", "zh-CN"];

function decodeXml(text) {
  return decodeEntities(text).trim();
}

function attributes(tag) {
  const found = {};
  for (const [, name, value] of String(tag).matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) found[name] = decodeXml(value);
  return found;
}

// What a CSL style file says about itself, or null when it isn't one.
export function parseStyleInfo(xml) {
  const text = String(xml || "").replace(/<!--[\s\S]*?-->/g, "");
  const root = text.match(/<style\b([^>]*)>/);
  if (!root || attributes(root[1]).xmlns !== CSL_NAMESPACE) return null;
  const rootAttributes = attributes(root[1]);
  const info = (text.match(/<info>([\s\S]*?)<\/info>/) || [])[1] || "";
  const element = (name) => decodeXml((info.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`)) || [])[1]);
  const links = Array.from(info.matchAll(/<link\b([^>]*)\/?>/g)).map(([, tag]) => attributes(tag));
  const parentLink = links.find((link) => link.rel === "independent-parent");
  const templateLink = links.find((link) => link.rel === "template");
  return {
    id: element("id"),
    title: element("title"),
    locale: rootAttributes["default-locale"] || "",
    noteStyle: rootAttributes.class === "note",
    parent: parentLink?.href || "",
    // The style it was made from, such as a copy of APA changed by the AI (styleAi.js).
    template: templateLink?.href || "",
    hasCitation: /<citation\b/.test(text)
  };
}

// The locale a vault file holds: "locales-de-DE.xml" → "de-DE".
export function localeOfFile(path) {
  const match = String(path).match(/(?:^|\/)locales-([a-z]{2,3}(?:-[A-Za-z0-9]+)*)\.xml$/);
  return match ? match[1] : null;
}

// The styles of the folder, each usable or with the problem that keeps it out, and its
// warnings. files: [{ path, text }] from the folder; builtIns: [{ file, text }] the add-in's own.
// A style's key is its CSL id, which survives renaming the file.
export function collectStyles(files, builtIns) {
  const builtInById = new Map();
  for (const { file, text } of builtIns) {
    const info = parseStyleInfo(text);
    if (info?.id) builtInById.set(info.id, { file, text, info });
  }
  const locales = {};
  for (const { path, text } of files) {
    const locale = localeOfFile(path);
    if (locale) locales[locale] = { path, text };
  }
  const parsed = files
    .filter(({ path }) => /\.csl$/i.test(path))
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(({ path, text }) => ({ path, text, info: parseStyleInfo(text) }));
  const independentById = new Map();
  for (const style of parsed) {
    if (style.info?.id && style.info.hasCitation && !independentById.has(style.info.id)) independentById.set(style.info.id, style);
  }
  const seen = new Map();
  const styles = parsed.map(({ path, text, info }) => {
    const style = { path, id: info?.id || "", label: info?.title || path.split("/").pop(), problems: [], warnings: [] };
    if (!info) return { ...style, problems: ["not a CSL style file"] };
    if (!info.id) return { ...style, problems: ["the file has no style id"] };
    if (seen.has(info.id)) return { ...style, problems: [`the same style as ${seen.get(info.id)}`] };
    seen.set(info.id, path);
    let parent = null;
    if (info.parent) {
      parent = independentById.get(info.parent) || builtInById.get(info.parent) || null;
      if (!parent) return { ...style, problems: [`it only points to its parent style (${info.parent}): add that style's .csl file too`] };
    } else if (!info.hasCitation) {
      return { ...style, problems: ["the file has no citation format"] };
    }
    const source = parent || { text, info };
    if (info.noteStyle || source.info.noteStyle) return { ...style, problems: ["footnote styles aren't supported: citations go in the text"] };
    const locale = info.locale || source.info.locale || "en-US";
    if (!BUILT_IN_LOCALES.includes(locale) && !locales[locale]) {
      style.warnings.push(`its language, ${locale}, falls back to English: add locales-${locale}.xml from the CSL locales repository`);
    }
    return {
      ...style,
      locale,
      parent: parent ? parent.info.id : "",
      // APA's own fixes in Word (taskpane.js) apply to APA, its journals and changed copies of it.
      apa: [info.id, source.info.id, info.template].includes(APA_STYLE_ID),
      xml: source.text,
      localeXml: locales[locale]?.text || ""
    };
  });
  return styles;
}

// The folder's files, read from the vault.
export async function readStyleFiles(vault) {
  const files = filesInFolder(vault, STYLES_FOLDER, ["csl", "xml"]);
  return Promise.all(files.map(async (file) => ({ path: file.path, text: await vault.cachedRead(file) })));
}

// The add-in's own styles, from the files main.js carries ({ "csl/apa.csl": ["utf8", text] }).
export function builtInStyles(addinFiles) {
  return Object.entries(addinFiles)
    .filter(([name]) => /^csl\/.*\.csl$/.test(name))
    .map(([file, [, text]]) => ({ file, text }));
}

// Why a chosen file can't go in the folder, or null: it must be a CSL style (.csl) or a CSL
// locale (locales-xx-XX.xml).
export function uploadProblem(name, text) {
  if (/\.csl$/i.test(name)) return parseStyleInfo(text) ? null : "not a CSL style file";
  if (localeOfFile(name)) return /<locale\b[^>]*xmlns="http:\/\/purl\.org\/net\/xbiblio\/csl"/.test(text) ? null : "not a CSL locale file";
  return "only .csl styles and locales-xx-XX.xml files go in the Styles folder";
}

// Adds files ([{ name, text }]) to the folder, replacing ones of the same name. → [{ name, added,
// replaced, problem }].
export async function addStyleFiles(app, files) {
  const results = [];
  for (const { name, text } of files) {
    const fileName = String(name).split(/[\\/]/).pop();
    const problem = uploadProblem(fileName, text);
    if (problem) {
      results.push({ name: fileName, problem });
      continue;
    }
    if (!await app.vault.adapter.exists(STYLES_FOLDER)) await app.vault.createFolder(STYLES_FOLDER);
    const path = `${STYLES_FOLDER}/${fileName}`;
    const existing = app.vault.getAbstractFileByPath(path);
    if (existing) await app.vault.modify(existing, text);
    else await app.vault.create(path, text);
    results.push({ name: fileName, added: true, replaced: Boolean(existing) });
  }
  return results;
}

// Moves a file of the folder to the trash (Obsidian's or the system's, as the user set it).
export async function removeStyleFile(app, path) {
  if (!isInsideFolder(path, STYLES_FOLDER)) throw new Error(`${path} is not in ${STYLES_FOLDER}`);
  const file = app.vault.getAbstractFileByPath(path);
  if (file) await app.fileManager.trashFile(file);
}

// Resolves with [{ name, text }] for the files chosen in the system file dialog, or [] when it is
// cancelled. The input belongs to the window that was clicked (Obsidian's activeDocument): the
// settings may be a window of their own, and only the clicked window may open a file dialog.
export function pickStyleFiles(doc = activeDocument) {
  return new Promise((resolve) => {
    const input = doc.createElement("input");
    input.type = "file";
    input.accept = ".csl,.xml";
    input.multiple = true;
    input.addEventListener("cancel", () => resolve([]));
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      resolve(await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() }))));
    };
    input.click();
  });
}
