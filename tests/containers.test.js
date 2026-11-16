// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { literatureToCsl } from "../src/literature/csl.js";
import { ITEM_FIELDS, ITEM_TYPES, chapterFromBook, fieldsForType, fieldsLostBy, itemTypeById, parseDate } from "../src/literature/itemTypes.js";
import { cslToItemData } from "../src/literature/lookup.js";

// The citeproc build and styles the Word task pane ships.
const CSL = (() => {
  const sandbox = { module: { exports: {} }, console };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(path.resolve("integrations/word/vendor/citeproc.js"), "utf8"), sandbox);
  return sandbox.module.exports;
})();

function reference(style, frontmatter) {
  const read = (name) => fs.readFileSync(path.resolve("integrations/word/csl", name), "utf8");
  const item = literatureToCsl(frontmatter);
  const zh = style.startsWith("china");
  const engine = new CSL.Engine({ retrieveLocale: (lang) => read(`locales-${lang === "zh-CN" ? "zh-CN" : "en-US"}.xml`), retrieveItem: () => item }, read(style), zh ? "zh-CN" : "en-US");
  engine.updateItems([item.id]);
  engine.setOutputFormat("text");
  return { citation: engine.makeCitationCluster([{ id: item.id }]), entry: engine.makeBibliography()[1][0].trim() };
}
const APA = "apa.csl";
const GBT = "china-national-standard-gb-t-7714-2015-author-date.csl";

const HANDBOOK = {
  citekey: "gilbert1998handbook",
  type: "book",
  title: "The handbook of social psychology",
  editors: ["Gilbert, Daniel T.", "Fiske, Susan T.", "Lindzey, Gardner"],
  year: 1998,
  edition: "4",
  volume: "1",
  "number-of-volumes": "2",
  series: "Handbooks of psychology",
  publisher: "McGraw-Hill",
  place: "Boston",
  isbn: "9780195213768",
  language: "en",
  collections: ["Attitudes"]
};

test("every type's fields are defined", () => {
  for (const type of ITEM_TYPES) for (const field of type.fields) assert.ok(ITEM_FIELDS[field], `${type.id}: ${field}`);
  assert.equal(itemTypeById("entry-encyclopedia").label, "Encyclopedia / dictionary entry");
});

test("a chapter stores its book's details and cites like APA and GB/T want", () => {
  const chapter = {
    citekey: "eagly1998attitude",
    type: "chapter",
    title: "Attitude structure and function",
    authors: ["Eagly, Alice H.", "Chaiken, Shelly"],
    ...Object.fromEntries(["editors", "year", "edition", "volume", "publisher", "place"].map((field) => [field, HANDBOOK[field]])),
    "container-title": HANDBOOK.title,
    pages: "269-322"
  };
  const apa = reference(APA, chapter);
  assert.equal(apa.citation, "(Eagly & Chaiken, 1998)");
  assert.equal(apa.entry, "Eagly, A. H., & Chaiken, S. (1998). Attitude structure and function. In D. T. Gilbert, S. T. Fiske, & G. Lindzey (Eds.), The handbook of social psychology (4th ed., Vol. 1, pp. 269–322). McGraw-Hill.");
  assert.match(reference(GBT, chapter).entry, /^EAGLY A H, CHAIKEN S, 1998\. Attitude structure and function\[M\]\/\/GILBERT D T, FISKE S T, LINDZEY G\. The handbook of social psychology/);
});

test("volume titles, translators and original years reach the reference list", () => {
  const volume = reference(APA, {
    citekey: "thelen2006", type: "chapter", title: "Dynamic systems of development", authors: ["Thelen, Esther", "Smith, Linda B."],
    editors: ["Lerner, Richard M."], "container-title": "Handbook of child psychology", volume: "1", "volume-title": "Theoretical models of human development",
    edition: "6", pages: "258-312", publisher: "Wiley", year: 2006
  });
  assert.match(volume.entry, /Handbook of child psychology: Vol\. 1\. Theoretical models of human development \(6th ed\., pp\. 258–312\)/);
  const translated = reference(APA, {
    citekey: "freud1955", type: "book", title: "The interpretation of dreams", authors: ["Freud, Sigmund"], translators: ["Strachey, James"],
    publisher: "Basic Books", year: 1955, "original-year": 1900
  });
  assert.equal(translated.citation, "(Freud, 1900/1955)");
  assert.equal(translated.entry, "Freud, S. (1955). The interpretation of dreams (J. Strachey, Trans.). Basic Books. (Original work published 1900)");
  assert.match(reference(GBT, { citekey: "freud1955", type: "book", title: "释梦", authors: ["弗洛伊德"], translators: ["孙名之"], publisher: "商务印书馆", place: "北京", year: 1996 }).entry, /孙名之, 译/);
  const entry = reference(APA, {
    citekey: "apa2018value", type: "entry-encyclopedia", title: "Value", authors: ["American Psychological Association"],
    "container-title": "APA dictionary of psychology", year: 2018, url: "https://dictionary.apa.org/value"
  });
  assert.equal(entry.entry, "American Psychological Association. (2018). Value. In APA dictionary of psychology. https://dictionary.apa.org/value");
  const item = literatureToCsl(HANDBOOK);
  assert.equal(item["collection-title"], "Handbooks of psychology");
  assert.equal(item["number-of-volumes"], "2");
});

test("New chapter in this book copies the book's details", () => {
  assert.deepEqual(chapterFromBook(HANDBOOK), {
    type: "chapter",
    "container-title": "The handbook of social psychology",
    authors: [],
    editors: ["Gilbert, Daniel T.", "Fiske, Susan T.", "Lindzey, Gardner"],
    year: 1998, edition: "4", volume: "1", series: "Handbooks of psychology", publisher: "McGraw-Hill", place: "Boston", isbn: "9780195213768", language: "en"
  });
  const authored = chapterFromBook({ type: "book", title: "Motivation science", authors: ["Kruglanski, Arie W."], year: 2020 });
  assert.deepEqual(authored.authors, ["Kruglanski, Arie W."], "a chapter of an authored book starts with the book's authors");
  assert.deepEqual(authored.editors, undefined);
});

test("imported CSL keeps the part-of details", () => {
  const data = cslToItemData({
    type: "book-chapter",
    title: "Values and behavior",
    author: [{ family: "Sagiv", given: "Lilach" }],
    editor: [{ family: "Roccas", given: "Sonia" }],
    translator: [{ family: "Doe", given: "Jane" }],
    "container-title": ["Values and behavior: Taking a cross cultural perspective"],
    "collection-title": ["Cultural psychology"],
    "collection-number": 3,
    edition: "2",
    volume: "1",
    issued: { "date-parts": [[2017]] },
    "original-date": { "date-parts": [[1990]] }
  });
  assert.equal(data.type, "chapter");
  assert.deepEqual(data.translators, ["Doe, Jane"]);
  assert.equal(data.series, "Cultural psychology");
  assert.equal(data["series-number"], "3");
  assert.equal(data.edition, "2");
  assert.equal(data["original-year"], 1990);
  assert.equal(cslToItemData({ type: "reference-entry", title: "Value" }).type, "entry-encyclopedia");
});

test("datasets, preprints, software, news articles and talks cite as APA and GB/T want", () => {
  const cases = [
    [{ citekey: "wvs6", type: "dataset", title: "World Values Survey: Round six - Country-pooled datafile", editors: ["Inglehart, Ronald", "Haerpfer, Christian"], year: 2014, version: "20180912", publisher: "JD Systems Institute", place: "Madrid", doi: "10.14281/18241.8" },
      "Inglehart, R., & Haerpfer, C. (Eds.). (2014). World Values Survey: Round six - Country-pooled datafile (Version 20180912) [Data set]. JD Systems Institute. https://doi.org/10.14281/18241.8", /\[DS\/OL\]/],
    [{ citekey: "lee2024", type: "preprint", title: "Values in the lab", authors: ["Lee, Julie A."], year: 2024, publisher: "PsyArXiv", doi: "10.31234/osf.io/abcde" },
      "Lee, J. A. (2024). Values in the lab [Preprint]. PsyArXiv. https://doi.org/10.31234/osf.io/abcde", /Values in the lab\[A\/OL\]/],
    [{ citekey: "r2023", type: "software", title: "R: A language and environment for statistical computing", authors: ["R Core Team"], year: 2023, version: "4.3.1", publisher: "R Foundation for Statistical Computing", place: "Vienna", url: "https://www.R-project.org/" },
      "R Core Team. (2023). R: A language and environment for statistical computing (Version 4.3.1) [Computer software]. R Foundation for Statistical Computing. https://www.R-project.org/", /\[CP\/OL\]/],
    [{ citekey: "wang2023", type: "article-newspaper", title: "青年价值观调查", authors: ["王伟"], date: "2023-05-04", "container-title": "人民日报", pages: "5", place: "北京", language: "zh" },
      "王伟. (2023, May 4). 青年价值观调查. 人民日报, 5.", /\[N\]\. 人民日报, 2023-05-04\(5\)/],
    [{ citekey: "haidt2022", type: "article-magazine", title: "Why we are so polarized", authors: ["Haidt, Jonathan"], date: "2022-05", "container-title": "The Atlantic", volume: "329", issue: "4", pages: "54-65" },
      "Haidt, J. (2022, May). Why we are so polarized. The Atlantic, 329(4), 54–65.", /\[J\]\. The Atlantic, 329\(4\): 54-65/],
    [{ citekey: "doe2024", type: "speech", title: "Values and well-being across countries", authors: ["Doe, Jane"], date: "2024-05-23/2024-05-26", genre: "Paper presentation", event: "Annual Convention of the Association for Psychological Science", "event-place": "Washington, DC" },
      "Doe, J. (2024, May 23–26). Values and well-being across countries [Paper presentation]. Annual Convention of the Association for Psychological Science, Washington, DC.", /\[Z\]/]
  ];
  for (const [frontmatter, apa, gbt] of cases) {
    assert.equal(reference(APA, frontmatter).entry, apa, frontmatter.type);
    assert.match(reference(GBT, frontmatter).entry, gbt, frontmatter.type);
  }
});

test("dates, and imports of the new types", () => {
  assert.deepEqual(parseDate("2024-05-23"), [[2024, 5, 23]]);
  assert.deepEqual(parseDate("2022-05"), [[2022, 5]]);
  assert.deepEqual(parseDate("2024-05-23/2024-05-26"), [[2024, 5, 23], [2024, 5, 26]]);
  assert.equal(parseDate("May 2024"), null);

  const dataset = cslToItemData({ type: "dataset", title: "World Values Survey Wave 6", author: [{ family: "Inglehart", given: "Ronald" }], version: "20180912", publisher: "World Values Survey Association", DOI: "10.14281/18241.8", issued: { "date-parts": [[2014]] }, "container-title": "World Values Survey" });
  assert.equal(dataset.type, "dataset");
  assert.equal(dataset.version, "20180912");
  assert.equal(dataset["container-title"], undefined, "a dataset has no container: DataCite's series name is dropped");
  const news = cslToItemData({ type: "article-newspaper", title: "X", "container-title": "The Times", issued: { "date-parts": [[2023, 3, 3]] } });
  assert.equal(news.date, "2023-03-03");
  assert.equal(news.year, 2023);
  const talk = cslToItemData({ type: "speech", title: "Y", genre: "Poster presentation", "event-title": "APS", "event-place": "Chicago", issued: { "date-parts": [[2024, 5, 23], [2024, 5, 26]] } });
  assert.deepEqual([talk.genre, talk.event, talk["event-place"], talk.date], ["Poster presentation", "APS", "Chicago", "2024-05-23/2024-05-26"]);
  assert.equal(cslToItemData({ type: "article", genre: "Preprint", title: "Z" }).type, "preprint", "a Word citation's preprint comes back as a preprint");
  assert.equal(cslToItemData({ type: "article-journal", title: "W", issued: { "date-parts": [[2020, 1, 2]] } }).date, undefined, "journal articles keep a year only");
});

test("manuscripts, standards, laws, videos, podcasts and interviews cite as APA and GB/T want", () => {
  const cases = [
    [{ citekey: "lee2024", type: "manuscript", title: "Value change in adulthood", authors: ["Lee, Julie A."], year: 2024, genre: "Manuscript submitted for publication", publisher: "University of Western Australia" },
      "Lee, J. A. (2024). Value change in adulthood [Manuscript submitted for publication]. University of Western Australia.", /Value change in adulthood\[Z\]/],
    [{ citekey: "iso2015", type: "standard", title: "Quality management systems: Requirements", authors: ["International Organization for Standardization"], year: 2015, number: "ISO 9001:2015", url: "https://www.iso.org/standard/62085.html" },
      "International Organization for Standardization. (2015). Quality management systems: Requirements (ISO 9001:2015). https://www.iso.org/standard/62085.html", /ISO 9001:2015\[S\/OL\]/],
    [{ citekey: "aca2010", type: "legislation", title: "Patient Protection and Affordable Care Act", date: "2010", number: "111-148", "container-title": "U.S.C.", volume: "42", pages: "18001" },
      "Patient Protection and Affordable Care Act, Pub. L. No. 111-148, 42 U.S.C. 18001 (2010).", /Patient Protection and Affordable Care Act/],
    [{ citekey: "ted2019", type: "motion_picture", title: "The science of happiness", authors: ["TED"], date: "2019-03-05", genre: "Video", publisher: "YouTube", url: "https://youtube.com/x" },
      "TED. (2019, March 5). The science of happiness [Video]. YouTube. https://youtube.com/x", /The science of happiness\[Z\/OL\]/],
    [{ citekey: "vedantam2021", type: "broadcast", title: "Why we value what we value", authors: ["Vedantam, Shankar"], date: "2021-02-01", genre: "Audio podcast episode", "container-title": "Hidden Brain", number: "12", publisher: "NPR", url: "https://npr.org/x" },
      "Vedantam, S. (2021, February 1). Why we value what we value (Audio Podcast Episode No. 12). In Hidden Brain. NPR. https://npr.org/x", /\/\/Hidden Brain/],
    [{ citekey: "schwartz2018", type: "interview", title: "Interview with Shalom Schwartz", authors: ["Schwartz, Shalom H."], date: "2018", genre: "Interview transcript", archive: "Values Archive", url: "https://x.org" },
      "Schwartz, S. H. (2018). Interview with Shalom Schwartz [Interview transcript]. Values Archive. https://x.org", /\[Z\/OL\]/],
    [{ citekey: "doe2025", type: "thesis", title: "Values and well-being", authors: ["Doe, Jane"], year: 2025, genre: "Doctoral dissertation", publisher: "University X", archive: "ProQuest Dissertations & Theses Global", "archive-location": "12345678" },
      "Doe, J. (2025). Values and well-being [Doctoral dissertation, University X]. ProQuest Dissertations & Theses Global (12345678).", /Values and well-being\[D\]/]
  ];
  for (const [frontmatter, apa, gbt] of cases) {
    assert.equal(reference(APA, frontmatter).entry, apa, frontmatter.type);
    assert.match(reference(GBT, frontmatter).entry, gbt, frontmatter.type);
  }
});

test("identifiers and Extra are kept but never printed", () => {
  const article = { citekey: "schwartz2012", type: "article-journal", title: "An overview of the Schwartz theory of basic values", "short-title": "Basic values", authors: ["Schwartz, Shalom H."], year: 2012, "container-title": "Online Readings in Psychology and Culture", volume: "2", issue: "1", doi: "10.9707/2307-0919.1116", issn: "2307-0919", pmid: "123", pmcid: "PMC456", extra: "Original note" };
  const csl = literatureToCsl(article);
  assert.deepEqual([csl.ISSN, csl.PMID, csl.PMCID, csl["title-short"], csl.note], ["2307-0919", "123", "PMC456", "Basic values", "Original note"]);
  assert.equal(reference(APA, article).entry, "Schwartz, S. H. (2012). An overview of the Schwartz theory of basic values. Online Readings in Psychology and Culture, 2(1). https://doi.org/10.9707/2307-0919.1116");
  const back = cslToItemData({ ...csl, type: "article-journal" });
  assert.deepEqual([back.issn, back.pmid, back.pmcid, back["short-title"], back.extra], ["2307-0919", "123", "PMC456", "Basic values", "Original note"]);
});

test("imported CSL keeps the new types and their fields", () => {
  const video = cslToItemData({ type: "motion_picture", title: "V", genre: "Video", medium: "Online", publisher: "YouTube", issued: { "date-parts": [[2019, 3, 5]] } });
  assert.deepEqual([video.type, video.genre, video.medium, video.date, video.year], ["motion_picture", "Video", "Online", "2019-03-05", 2019]);
  assert.equal(cslToItemData({ type: "regulation", title: "R" }).type, "legislation");
  assert.equal(cslToItemData({ type: "standard", title: "S", number: "ISO 1" }).number, "ISO 1");
  const report = { citekey: "r", type: "report", title: "R", authors: ["Org"], year: 2021, number: "2021-03", publisher: "Org" };
  assert.equal(reference(APA, report).entry, "Org. (2021). R (No. 2021-03). Org.", "a report number is not a range");
  assert.equal(cslToItemData(literatureToCsl(report)).number, "2021-03", "and comes back as written");
  const thesis = cslToItemData({ type: "thesis", title: "T", archive: "ProQuest", archive_location: "123" });
  assert.deepEqual([thesis.archive, thesis["archive-location"]], ["ProQuest", "123"]);
  assert.equal(cslToItemData({ type: "article-journal", title: "A", medium: "Print" }).medium, undefined, "a journal article has no medium");
});

test("changing type drops the fields the new type doesn't have, like Zotero", () => {
  const chapter = { type: "chapter", title: "T", authors: ["A, B"], year: 2020, "container-title": "Book", pages: "1-10", editors: ["E, F"], publisher: "P" };
  assert.deepEqual(fieldsLostBy(chapter, "book"), ["container-title", "pages"]);
  assert.deepEqual(fieldsLostBy(chapter, "chapter"), []);
  assert.deepEqual(fieldsLostBy({ type: "article-journal", year: 2020, issue: "3" }, "article-newspaper"), ["issue"], "a date type keeps the year");
  assert.deepEqual(fieldsForType({ type: "article-newspaper", title: "N", date: "2023-03-03", volume: "4", collections: ["C"] }),
    { type: "article-newspaper", title: "N", date: "2023-03-03", year: 2023, collections: ["C"] });
});
