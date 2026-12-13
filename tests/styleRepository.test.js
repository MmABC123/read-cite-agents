// Sample data: the journals and styles here are made up (see tests/README.md), apart from the
// repository's general styles the plugin suggests by name. Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import addinFiles from "rca:word-addin";
import { builtInStyles } from "../src/word/styles.js";
import { builtInLocales, checkStyle, loadCiteHelpers, loadCiteproc } from "../src/word/styleCheck.js";
import {
  SUGGESTED_STYLES, describeFormat, downloadStyle, parseStyleList, repositoryName, searchStyles, suggestedStyles
} from "../src/word/styleRepository.js";

const builtIns = builtInStyles(addinFiles);

const LIST = parseStyleList([
  { title: "Journal of Made-Up Studies", name: "journal-of-made-up-studies", dependent: 1, categories: { format: "author-date", fields: ["psychology"] } },
  { title: "Chicago Manual of Style 18th edition (author-date)", name: "chicago-author-date", dependent: 0, categories: { format: "author-date", fields: ["generic-base"] } },
  { title: "Chicago Manual of Style 18th edition (notes and bibliography)", name: "chicago-notes-bibliography", dependent: 0, categories: { format: "note", fields: ["generic-base"] } },
  { title: "Sample University - Chicago (author-date)", name: "sample-university-chicago", dependent: 0, categories: { format: "author-date", fields: [] } },
  { title: "China National Standard GB/T 7714-2015 (numeric, 中文)", name: "china-national-standard-gb-t-7714-2015-numeric", dependent: 0, categories: { format: "numeric", fields: ["generic-base"] } },
  { title: "China National Standard GB/T 7714-2015 (author-date, 中文)", name: "china-national-standard-gb-t-7714-2015-author-date", dependent: 0, categories: { format: "author-date", fields: ["generic-base"] } },
  { title: "Example Letters", titleShort: "Ex Lett", name: "example-letters", dependent: 1, categories: { format: "numeric", fields: ["physics"] } },
  { title: "Broken entry", name: "Not A Name" },
  { name: "no-title" },
  null
]);

test("parseStyleList keeps the repository's entries that have a name and a title", () => {
  assert.equal(LIST.length, 7);
  assert.deepEqual(LIST[0], { name: "journal-of-made-up-studies", title: "Journal of Made-Up Studies", short: "", dependent: true, format: "author-date", fields: ["psychology"] });
  assert.deepEqual(parseStyleList({ not: "a list" }), []);
});

test("searchStyles matches every word, the general style first, footnote styles last", () => {
  const names = (query) => searchStyles(LIST, query).map((style) => style.name);
  assert.deepEqual(names("chicago author-date"), ["chicago-author-date", "sample-university-chicago"]);
  assert.deepEqual(names("Chicago").slice(0, 2), ["chicago-author-date", "sample-university-chicago"]);
  assert.equal(names("Chicago").at(-1), "chicago-notes-bibliography", "the footnote style is listed, after the others");
  assert.deepEqual(names("journal of made-up studies"), ["journal-of-made-up-studies"]);
  assert.deepEqual(names("Ex Lett"), ["example-letters"], "the short title matches");
  assert.deepEqual(names("国标 顺序编码"), ["china-national-standard-gb-t-7714-2015-numeric"], "Chinese words for the standard and its numeric form");
  assert.deepEqual(names("GB/T 7714 著者-出版年"), ["china-national-standard-gb-t-7714-2015-author-date"]);
  assert.deepEqual(names("   "), []);
  assert.deepEqual(names("nothing like this"), []);
  assert.equal(searchStyles(LIST, "c", { limit: 2 }).length, 2);
});

test("the suggested styles are the repository's general ones, in order", () => {
  assert.ok(SUGGESTED_STYLES.includes("chicago-author-date"));
  assert.deepEqual(suggestedStyles(LIST).map((style) => style.name), ["chicago-author-date", "china-national-standard-gb-t-7714-2015-numeric"]);
  assert.equal(repositoryName("http://www.zotero.org/styles/apa"), "apa");
  assert.equal(repositoryName("https://www.zotero.org/styles/chicago-author-date"), "chicago-author-date");
  assert.equal(repositoryName("urn:rca:style:mine"), "");
  assert.equal(describeFormat("numeric"), "Numbered");
  assert.match(describeFormat("note"), /not supported/);
});

// A made-up general style, as the repository would send it.
const GENERAL = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" default-locale="en-US">
  <info>
    <title>Made-Up General Style</title>
    <id>http://www.zotero.org/styles/made-up-general</id>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
  <citation>
    <layout prefix="(" suffix=")" delimiter="; ">
      <names variable="author"><name form="short" and="symbol"/></names>
      <date variable="issued" prefix=" "><date-part name="year"/></date>
    </layout>
  </citation>
  <bibliography>
    <sort><key variable="author"/></sort>
    <layout suffix=".">
      <names variable="author"><name name-as-sort-order="all"/></names>
      <date variable="issued" prefix=" (" suffix=")"><date-part name="year"/></date>
      <text variable="title" prefix=". "/>
    </layout>
  </bibliography>
</style>`;

const dependent = (name, parent, locale = "") => `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0"${locale ? ` default-locale="${locale}"` : ""}>
  <info>
    <title>${name}</title>
    <id>http://www.zotero.org/styles/${name}</id>
    <link href="http://www.zotero.org/styles/${parent}" rel="independent-parent"/>
    <updated>2026-01-01T00:00:00+00:00</updated>
  </info>
</style>`;

const LOCALE_DE = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<locale xmlns=\"http://purl.org/net/xbiblio/csl\" version=\"1.0\" xml:lang=\"de-DE\"><terms/></locale>";

function fakeRepository(pages) {
  const asked = [];
  const get = async (url) => {
    asked.push(url);
    if (!(url in pages)) throw new Error(`${url} answered 404`);
    return pages[url];
  };
  return { get, asked };
}

test("downloadStyle brings the parent the style names, unless it is at hand", async () => {
  const repository = fakeRepository({
    "https://www.zotero.org/styles/journal-of-made-up-studies": dependent("journal-of-made-up-studies", "made-up-general"),
    "https://www.zotero.org/styles/made-up-general": GENERAL,
    "https://www.zotero.org/styles/apa-journal": dependent("apa-journal", "apa")
  });
  const withParent = await downloadStyle("journal-of-made-up-studies", { get: repository.get, builtIns, files: [] });
  assert.deepEqual(withParent.files.map((file) => file.name), ["journal-of-made-up-studies.csl", "made-up-general.csl"]);
  assert.deepEqual(withParent.parent, { title: "Made-Up General Style", builtIn: false });
  assert.equal(withParent.locale, "");

  const inFolder = await downloadStyle("journal-of-made-up-studies", { get: repository.get, builtIns, files: [{ path: "ReadCiteAgents/Styles/made-up-general.csl", text: GENERAL }] });
  assert.deepEqual(inFolder.files.map((file) => file.name), ["journal-of-made-up-studies.csl"], "the parent is in the folder already");

  const onApa = await downloadStyle("apa-journal", { get: repository.get, builtIns, files: [] });
  assert.deepEqual(onApa.files.map((file) => file.name), ["apa-journal.csl"]);
  assert.deepEqual(onApa.parent, { title: "APA Style 7th edition", builtIn: true }, "APA is built in");

  await assert.rejects(downloadStyle("../etc", { get: repository.get }), /isn't a style name/);
  await assert.rejects(downloadStyle("missing", { get: repository.get }), /404/);
});

test("downloadStyle brings a language the add-in lacks, and goes on without it", async () => {
  const LOCALE = "https://raw.githubusercontent.com/citation-style-language/locales/master/locales-de-DE.xml";
  const pages = {
    "https://www.zotero.org/styles/made-up-german": dependent("made-up-german", "made-up-general", "de-DE"),
    "https://www.zotero.org/styles/made-up-general": GENERAL,
    [LOCALE]: LOCALE_DE
  };
  const found = await downloadStyle("made-up-german", { get: fakeRepository(pages).get, builtIns });
  assert.deepEqual(found.files.map((file) => file.name), ["made-up-german.csl", "made-up-general.csl", "locales-de-DE.xml"]);
  assert.equal(found.locale, "de-DE");

  const had = await downloadStyle("made-up-german", { get: fakeRepository(pages).get, builtIns, files: [{ path: "ReadCiteAgents/Styles/locales-de-DE.xml", text: LOCALE_DE }] });
  assert.equal(had.locale, "", "the folder has it already");

  delete pages[LOCALE];
  const without = await downloadStyle("made-up-german", { get: fakeRepository(pages).get, builtIns });
  assert.deepEqual(without.files.map((file) => file.name), ["made-up-german.csl", "made-up-general.csl"]);
});

test("a downloaded journal style passes the check with the parent that comes with it", async () => {
  const { get } = fakeRepository({
    "https://www.zotero.org/styles/journal-of-made-up-studies": dependent("journal-of-made-up-studies", "made-up-general"),
    "https://www.zotero.org/styles/made-up-general": GENERAL
  });
  const { files } = await downloadStyle("journal-of-made-up-studies", { get, builtIns });
  const [own, ...extra] = files.map((file) => ({ path: `ReadCiteAgents/Styles/${file.name}`, text: file.text }));
  const result = checkStyle(own.text, { CSL: loadCiteproc(addinFiles), cite: loadCiteHelpers(addinFiles), builtIns, locales: builtInLocales(addinFiles), files: extra, path: own.path });
  assert.equal(result.ok, true, result.problems.join("; "));
  assert.equal(result.preview.citation, "(Rivera, Okafor, & Lindqvist 2021; Chen & Liu 2022)");
  const alone = checkStyle(own.text, { CSL: loadCiteproc(addinFiles), builtIns, locales: builtInLocales(addinFiles), files: [], path: own.path });
  assert.match(alone.problems.join(), /add that style's \.csl file too/, "without its parent it can't be used");
});
