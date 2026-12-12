import { splitAuthorName } from "./entries.js";
import { pinyinName, pinyinPlace } from "./english.js";
import { parseDate } from "./itemTypes.js";

// Reference types stored under a name CSL doesn't have (Zotero does the same for preprints).
const CSL_TYPES = { preprint: "article" };

// Language names a reference may carry instead of a code.
const LANGUAGE_CODES = {
  english: "en", chinese: "zh", japanese: "ja", korean: "ko", german: "de", french: "fr", spanish: "es",
  "英文": "en", "英语": "en", "中文": "zh", "汉语": "zh", "日文": "ja", "日语": "ja"
};

// The language citeproc picks a style's terms by: GB/T 7714 writes "et al." for a work in English
// and 等 for one in Chinese. A code stays as it is, a language's name becomes its code, and a
// reference without one is taken to be in Chinese when its title is in Chinese characters and in
// English otherwise.
export function cslLanguage(language, title) {
  const value = String(language ?? "").trim();
  if (value) return LANGUAGE_CODES[value.toLowerCase()] || value;
  return /[\u3400-\u9fff]/.test(String(title ?? "")) ? "zh" : "en";
}

// Whether a reference is in Chinese (by its language, else by its title).
export function isChineseReference(frontmatter) {
  return cslLanguage(frontmatter.language, frontmatter.title).toLowerCase().startsWith("zh");
}

// Flat literature-note frontmatter → CSL-JSON for citeproc. "Family, Given" names become
// structured names; names without a comma (institutions) stay literal. Chinese names are cited in
// full ("林晓雨"), and the URL is dropped when a DOI already identifies the work.
//
// A reference in Chinese also carries its English version under "rca-english" (english.js), which
// styles in English use (citations.js itemsForStyle): the English authors, else the authors,
// editors and translators in pinyin; the English title, journal and publisher when the reference
// has them; the place in pinyin.
export function literatureToCsl(frontmatter) {
  const text = (value) => (value === undefined || value === null || value === "" ? undefined : String(value));
  const names = (value) => (Array.isArray(value) ? value : []).map((name) => {
    const { family, given } = splitAuthorName(name);
    if (/[\u3400-\u9fff]/.test(family)) return { family: `${family}${given}` };
    return given ? { family, given } : { literal: family };
  });
  const item = {
    id: String(frontmatter.citekey),
    type: CSL_TYPES[frontmatter.type] || text(frontmatter.type) || "document",
    title: text(frontmatter.title),
    author: names(frontmatter.authors),
    editor: names(frontmatter.editors),
    translator: names(frontmatter.translators),
    "container-title": text(frontmatter["container-title"]),
    volume: text(frontmatter.volume),
    issue: text(frontmatter.issue),
    page: text(frontmatter.pages),
    DOI: text(frontmatter.doi),
    URL: frontmatter.doi ? undefined : text(frontmatter.url),
    publisher: text(frontmatter.publisher),
    "publisher-place": text(frontmatter.place),
    ISBN: text(frontmatter.isbn),
    language: cslLanguage(frontmatter.language, frontmatter.title),
    edition: text(frontmatter.edition),
    "volume-title": text(frontmatter["volume-title"]),
    "number-of-volumes": text(frontmatter["number-of-volumes"]),
    "collection-title": text(frontmatter.series),
    "collection-number": text(frontmatter["series-number"]),
    genre: text(frontmatter.genre) || (frontmatter.type === "preprint" ? "Preprint" : undefined),
    version: text(frontmatter.version),
    "event-title": text(frontmatter.event),
    "event-place": text(frontmatter["event-place"]),
    // A number names a work (a report, standard or law number), never a range: citeproc would
    // print "2021-03" as "Nos. 2021–03" unless the hyphen is escaped.
    number: text(frontmatter.number)?.replace(/-/g, "\\-"),
    "title-short": text(frontmatter["short-title"]),
    ISSN: text(frontmatter.issn),
    PMID: text(frontmatter.pmid),
    PMCID: text(frontmatter.pmcid),
    medium: text(frontmatter.medium),
    archive: text(frontmatter.archive),
    archive_location: text(frontmatter["archive-location"]),
    note: text(frontmatter.extra)
  };
  const date = parseDate(frontmatter.date);
  if (date) item.issued = { "date-parts": date };
  else if (Number(frontmatter.year)) item.issued = { "date-parts": [[Number(frontmatter.year)]] };
  if (Number(frontmatter["original-year"])) item["original-date"] = { "date-parts": [[Number(frontmatter["original-year"])]] };
  const accessed = String(frontmatter.accessed || "").match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (accessed) item.accessed = { "date-parts": [accessed.slice(1).map(Number)] };
  if (isChineseReference(frontmatter)) {
    const list = (value) => (Array.isArray(value) ? value : []);
    const authors = list(frontmatter["authors-en"]).length > 0 ? list(frontmatter["authors-en"]) : list(frontmatter.authors).map(pinyinName);
    item["rca-english"] = withoutEmpty({
      author: names(authors),
      editor: names(list(frontmatter.editors).map(pinyinName)),
      translator: names(list(frontmatter.translators).map(pinyinName)),
      title: text(frontmatter["title-en"]),
      "container-title": text(frontmatter["container-title-en"]),
      publisher: text(frontmatter["publisher-en"]),
      "publisher-place": frontmatter.place ? pinyinPlace(frontmatter.place) : undefined
    });
  }
  return withoutEmpty(item);
}

function withoutEmpty(item) {
  for (const [key, value] of Object.entries(item)) {
    if (value === undefined || (Array.isArray(value) && value.length === 0)) delete item[key];
  }
  return item;
}
