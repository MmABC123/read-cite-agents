import { localeOfFile, parseStyleInfo } from "./styles.js";

// The official CSL style repository, as Zotero serves it (zotero.org/styles): a list of its 10,000+
// styles (general ones such as Chicago or Harvard, and journals' ones), searched here without the
// AI, and each style's .csl file. A journal's style is often "dependent": it only names a general
// style (its parent), which then has to be added too, unless the add-in carries it (APA, GB/T 7714
// author-date). A style in a language the add-in doesn't carry (en-US, zh-CN) also needs that
// language's locale file, from the CSL locales repository. Nothing is added without the user
// seeing the style rendered with sample references first (ui/findStyleModal.js).

export const STYLE_LIST_URL = "https://www.zotero.org/styles-files/styles.json";
const STYLE_URL = "https://www.zotero.org/styles/";
const LOCALE_URL = "https://raw.githubusercontent.com/citation-style-language/locales/master/";
const BUILT_IN_LOCALES = ["en-US", "zh-CN"];
const NAME = /^[a-z0-9][a-z0-9-]*$/;

// Shown before anything is typed: widely used general styles (by repository name). APA and
// GB/T 7714 author-date are built in.
export const SUGGESTED_STYLES = [
  "chicago-author-date",
  "harvard-cite-them-right",
  "modern-language-association",
  "nlm-citation-sequence",
  "ieee",
  "american-medical-association",
  "nature",
  "american-sociological-association",
  "china-national-standard-gb-t-7714-2015-numeric"
];

// Words a user may type for what the titles say in English.
const ALIASES = [
  [/国标|国家标准/g, " gb/t 7714 "],
  [/顺序编码制?|数字/g, " numeric "],
  [/著者[-－]?出版年制?/g, " author-date "],
  [/哈佛/g, " harvard "],
  [/芝加哥/g, " chicago "],
  [/温哥华/g, " vancouver "],
  [/\bmla\b/gi, " mla handbook "],
  [/\bama\b/gi, " ama manual "],
  [/\bgbt\b/gi, " gb/t "]
];

// The repository's list (its JSON) → [{ name, title, short, dependent, format, fields }].
export function parseStyleList(data) {
  const list = Array.isArray(data) ? data : [];
  return list
    .filter((entry) => entry && NAME.test(String(entry.name || "")) && entry.title)
    .map((entry) => ({
      name: String(entry.name),
      title: String(entry.title),
      short: String(entry.titleShort || ""),
      dependent: Boolean(entry.dependent),
      format: String(entry.categories?.format || ""),
      fields: Array.isArray(entry.categories?.fields) ? entry.categories.fields.map(String) : []
    }));
}

const normalize = (text) => String(text).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

function words(query) {
  let text = String(query || "");
  for (const [pattern, replacement] of ALIASES) text = text.replace(pattern, replacement);
  return normalize(text).split(/[\s,;:()]+/).map((word) => word.replace(/^[-–.]+|[-–.]+$/g, "")).filter(Boolean);
}

// Two editions of one style (titles that differ only in their numbers): the higher numbers first.
function newerEdition(a, b) {
  if (a.replace(/\d+/g, "#") !== b.replace(/\d+/g, "#")) return 0;
  const numbers = (title) => (title.match(/\d+/g) || []).map(Number);
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return y[i] - x[i];
  return 0;
}

// The styles that match every word of the query (in the title, short title or name), best first:
// whole-title and title-start matches, the widely used styles (SUGGESTED_STYLES: Cite Them Right
// for "Harvard", not a journal named Harvard), the repository's base styles ("generic-base": Chicago
// itself before a university's copy of it), general styles before journals' ones; among editions
// of one style the newest; then shorter titles. Footnote styles stay in the list (marked by the caller): the user should see why the
// one they looked for can't be added.
export function searchStyles(list, query, { limit = 40 } = {}) {
  const wanted = words(query);
  if (wanted.length === 0) return [];
  const phrase = normalize(String(query).trim());
  const scored = [];
  for (const style of list) {
    const title = normalize(style.title);
    const haystack = `${title} ${normalize(style.short)} ${style.name.replace(/-/g, " ")} ${style.format}`;
    if (!wanted.every((word) => haystack.includes(word))) continue;
    let score = 0;
    if (title === phrase || normalize(style.short) === phrase || style.name === phrase) score += 100;
    else if (title.startsWith(phrase)) score += 40;
    score += wanted.filter((word) => new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}`).test(title)).length * 5;
    if (title.startsWith(wanted[0])) score += 15;
    if (SUGGESTED_STYLES.includes(style.name)) score += 50;
    if (style.fields.includes("generic-base")) score += 10;
    if (!style.dependent) score += 8;
    if (style.format === "note") score -= 80;
    scored.push({ style, score });
  }
  scored.sort((a, b) => b.score - a.score || newerEdition(a.style.title, b.style.title) || a.style.title.length - b.style.title.length || a.style.title.localeCompare(b.style.title));
  return scored.slice(0, limit).map(({ style }) => style);
}

// The suggested styles found in the list, in SUGGESTED_STYLES' order.
export function suggestedStyles(list) {
  const byName = new Map(list.map((style) => [style.name, style]));
  return SUGGESTED_STYLES.map((name) => byName.get(name)).filter(Boolean);
}

// A style's repository name from its id ("http://www.zotero.org/styles/apa" → "apa"), or "".
export function repositoryName(id) {
  const match = String(id || "").match(/^https?:\/\/www\.zotero\.org\/styles\/([a-z0-9][a-z0-9-]*)$/);
  return match ? match[1] : "";
}

// What a style's format means, for its row.
export function describeFormat(format) {
  return {
    "author-date": "Author–date",
    author: "Author (page)",
    numeric: "Numbered",
    label: "Labels",
    note: "Footnotes: not supported"
  }[format] || "";
}

// Downloads a style with what it needs and returns the files to add, [{ name, text }] (the style
// first), and the style's info. `get(url)` → the response text (it throws when the request fails);
// `builtIns`: the add-in's styles ([{ text }]); `files`: the Styles folder ([{ path, text }]).
// → { files, info, parent: { title, builtIn } | null, locale: "de-DE" | "" (a locale it downloaded) }.
export async function downloadStyle(name, { get, builtIns = [], files = [] }) {
  if (!NAME.test(String(name))) throw new Error(`"${name}" isn't a style name of the repository`);
  const text = await get(`${STYLE_URL}${name}`);
  const info = parseStyleInfo(text);
  if (!info) throw new Error(`the repository didn't send a CSL style for ${name}`);
  const result = [{ name: `${name}.csl`, text }];
  const atHand = [...builtIns.map((style) => ({ text: style.text, builtIn: true })), ...files.filter((file) => /\.csl$/i.test(file.path)).map((file) => ({ text: file.text, builtIn: false }))];
  let parent = null;
  let source = info;
  if (info.parent) {
    const known = atHand.find((style) => parseStyleInfo(style.text)?.id === info.parent);
    if (known) {
      source = parseStyleInfo(known.text);
      parent = { title: source.title, builtIn: known.builtIn };
    } else {
      const parentName = repositoryName(info.parent);
      if (!parentName) throw new Error(`its parent style (${info.parent}) isn't in the repository`);
      const parentText = await get(`${STYLE_URL}${parentName}`);
      source = parseStyleInfo(parentText);
      if (!source?.hasCitation) throw new Error(`the repository didn't send its parent style, ${parentName}`);
      result.push({ name: `${parentName}.csl`, text: parentText });
      parent = { title: source.title, builtIn: false };
    }
  }
  const locale = info.locale || source.locale || "en-US";
  let addedLocale = "";
  const haveLocale = BUILT_IN_LOCALES.includes(locale) || files.some((file) => localeOfFile(file.path) === locale);
  if (!haveLocale && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(locale) && !source.noteStyle) {
    try {
      const localeText = await get(`${LOCALE_URL}locales-${locale}.xml`);
      if (/<locale\b[^>]*xmlns="http:\/\/purl\.org\/net\/xbiblio\/csl"/.test(localeText)) {
        result.push({ name: `locales-${locale}.xml`, text: localeText });
        addedLocale = locale;
      }
    } catch {
      // Without it the style falls back to English terms; the folder's list says so.
    }
  }
  return { files: result, info, parent, locale: addedLocale };
}
