// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cnkiResolverToItemData,
  cslToItemData,
  isValidIsbn,
  lookupIdentifier,
  parseIdentifiers,
  soleIdentifier,
  personName,
  rankSearchResults,
  rebuildInvertedIndex,
  searchWorks,
  toIsbn13, patiently } from "../src/literature/lookup.js";
import { citekeyBase } from "../src/literature/citekeys.js";

test("identifiers are found in messy pasted text", () => {
  const found = parseIdentifiers("see https://doi.org/10.1146/annurev-psych-020821-125100. and doi:10.1037/0022-3514.84.1.97; ISBN 978-1-4625-2876-9, also 1462528767 and 1234567890");
  assert.deepEqual(found, [
    { kind: "doi", value: "10.1146/annurev-psych-020821-125100" },
    { kind: "doi", value: "10.1037/0022-3514.84.1.97" },
    { kind: "isbn", value: "9781462528769" }
  ], "ISBN-10 1462528767 is the same book; 1234567890 fails its checksum");
  assert.ok(isValidIsbn("9781462528769") && isValidIsbn("080442957X") && !isValidIsbn("046502656X"));
  assert.equal(toIsbn13("1462528767"), "9781462528769");
  assert.deepEqual(parseIdentifiers("nothing here 2022"), []);
});

test("CSL-JSON becomes flat reference fields", () => {
  const data = cslToItemData({
    type: "journal-article",
    title: ["Personal <i>values</i> across cultures"],
    author: [{ given: "Lilach", family: "Sagiv" }, { given: "Shalom H.", family: "Schwartz" }, { literal: "The Values Group" }],
    "container-title": ["Annual Review of Psychology"],
    "published-print": { "date-parts": [[2022, 1, 4]] },
    volume: "73", page: "517-546", DOI: "10.1146/x", URL: "http://dx.doi.org/10.1146/x", publisher: "Annual Reviews"
  });
  assert.deepEqual(data, {
    type: "article-journal",
    title: "Personal values across cultures",
    authors: ["Sagiv, Lilach", "Schwartz, Shalom H.", "The Values Group"],
    year: 2022,
    "container-title": "Annual Review of Psychology",
    volume: "73",
    pages: "517-546",
    doi: "10.1146/x"
  });
  assert.equal(cslToItemData({ type: "book", title: "Self-Determination Theory", subtitle: ["Basic Psychological Needs"] }).title, "Self-Determination Theory: Basic Psychological Needs");
  assert.equal(cslToItemData({ type: "posted-content", title: "Preprint" }).type, "preprint");
});

test("a journal article's year is its issue's, not the year it was first online", async () => {
  const dates = (year, month) => ({ "date-parts": [[year, month]] });
  const online = { title: "X", issued: dates(2015, 10), "published-online": dates(2015, 10) };
  const print = { ...online, type: "journal-article", "published-print": dates(2017, 4), volume: "85", issue: "2" };
  assert.equal(cslToItemData(print).year, 2017);
  assert.equal(cslToItemData({ ...online, type: "journal-article", "journal-issue": { issue: "3", "published-online": dates(2016, 3) } }).year, 2016, "a journal without a print edition");
  assert.equal(cslToItemData({ ...online, type: "journal-article" }).year, 2015, "not in an issue yet");
  const news = cslToItemData({ ...print, type: "article-newspaper" });
  assert.deepEqual([news.year, news.date], [2015, "2015-10"], "types with a date keep it");

  const lookup = (json) => lookupIdentifier({ kind: "doi", value: "10.5555/x" }, { request: fakeRequest({ "https://doi.org/10.5555/x": [200, json] }).request });
  const found = await lookup(print);
  assert.deepEqual([found.data.year, found.firstYear], [2017, 2015]);
  assert.ok(!("firstYear" in await lookup({ ...online, type: "journal-article" })), "only when it differs");
});

test("CNKI resolver pages, OpenAlex abstracts and names", () => {
  const html = "<tr><td><label>题名：</label>“慢行”通勤更轻松吗?</td></tr><tr><td><label>作者：</label>林晓雨;李明;张华;</td></tr><tr><td><label>来源：</label></td></tr><tr><td><label>出版年:</label></td></tr><tr><td><label>注册时间：</label>2023-05-10 10:00:00</td></tr>";
  assert.deepEqual(cnkiResolverToItemData(html, "10.5555/j.cnki.example.202304012"), {
    type: "article-journal", title: "“慢行”通勤更轻松吗?", authors: ["林晓雨", "李明", "张华"], year: 2023, doi: "10.5555/j.cnki.example.202304012", language: "zh"
  });
  assert.equal(rebuildInvertedIndex({ Values: [0], play: [1], role: [3], a: [2] }), "Values play a role");
  assert.equal(personName("Richard M. Ryan"), "Ryan, Richard M.");
  assert.equal(personName("林晓雨"), "林晓雨");
  assert.equal(personName("Ryan, Richard"), "Ryan, Richard");
  assert.equal(citekeyBase({ title: "“慢行”通勤更轻松吗?", year: 2023 }), "manxing2023", "Chinese titles give a short key");
});

function fakeRequest(routes) {
  const calls = [];
  const request = async ({ url }) => {
    calls.push(url);
    const route = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
    if (!route) return { status: 404, json: null, text: "" };
    const [status, body] = route[1];
    return typeof body === "string" ? { status, json: null, text: body } : { status, json: body, text: JSON.stringify(body) };
  };
  return { request, calls };
}

test("DOI lookup uses doi.org and fills a missing abstract from OpenAlex", async () => {
  const { request, calls } = fakeRequest({
    "https://doi.org/10.1037/x": [200, { type: "article-journal", title: "Autonomy", author: [{ family: "Chirkov", given: "Valery" }], issued: { "date-parts": [[2003]] }, DOI: "10.1037/x" }],
    "https://api.openalex.org/works/https://doi.org/10.1037/x": [200, { abstract_inverted_index: { Autonomy: [0], matters: [1] } }]
  });
  const result = await lookupIdentifier({ kind: "doi", value: "10.1037/x" }, { request, email: "me@example.com" });
  assert.equal(result.ok, true);
  assert.equal(result.data.authors[0], "Chirkov, Valery");
  assert.equal(result.abstract, "Autonomy matters");
  assert.equal(result.abstractSource, "OpenAlex");
  assert.match(calls[1], /mailto=me%40example\.com/);

  const missing = await lookupIdentifier({ kind: "doi", value: "10.9999/none" }, { request });
  assert.deepEqual(missing, { ok: false, error: "doi.org does not know this DOI." });

  const cnki = fakeRequest({ "https://doi.org/10.5555/": [200, "<label>题名：</label>标题<label>作者：</label>林晓雨;"] });
  const chinese = await lookupIdentifier({ kind: "doi", value: "10.5555/j.cnki.x.202304099" }, { request: cnki.request });
  assert.equal(chinese.source, "CNKI");
  assert.match(chinese.note, /only title and authors/);
});

test("ISBN lookup reads Open Library, then falls back to Google Books", async () => {
  const openLibrary = fakeRequest({
    "https://openlibrary.org/isbn/9781462528769.json": [200, { title: "Self-Determination Theory", subtitle: "Basic Needs", publish_date: "Feb 14, 2017", publishers: ["The Guilford Press"], authors: [{ key: "/authors/OL1A" }, { key: "/authors/OL2A" }], languages: [{ key: "/languages/eng" }], description: { value: "An overview." } }],
    "https://openlibrary.org/authors/OL1A.json": [200, { name: "Richard M. Ryan" }],
    "https://openlibrary.org/authors/OL2A.json": [200, { name: "Edward L. Deci" }]
  });
  const book = await lookupIdentifier({ kind: "isbn", value: "9781462528769" }, { request: openLibrary.request });
  assert.deepEqual(book.data, {
    type: "book", title: "Self-Determination Theory: Basic Needs", authors: ["Ryan, Richard M.", "Deci, Edward L."],
    year: 2017, publisher: "The Guilford Press", isbn: "9781462528769", language: "en"
  });
  assert.equal(book.abstract, "An overview.");

  const google = fakeRequest({
    "https://www.googleapis.com/books/v1/volumes?q=isbn:9787000000000": [200, { items: [{ volumeInfo: { title: "心理学", authors: ["张三"], publishedDate: "2019-05", publisher: "人民出版社", language: "zh" } }] }]
  });
  const fallback = await lookupIdentifier({ kind: "isbn", value: "9787000000000" }, { request: google.request });
  assert.equal(fallback.source, "Google Books");
  assert.deepEqual(fallback.data.authors, ["张三"]);

  const quota = fakeRequest({ "https://www.googleapis.com/": [429, { error: { code: 429 } }] });
  const failed = await lookupIdentifier({ kind: "isbn", value: "9787000000000" }, { request: quota.request });
  assert.match(failed.error, /daily quota/);
});

test("a loose citation is searched at Crossref and OpenAlex, merged by DOI and filtered to what fits", async () => {
  const urls = [];
  const request = async ({ url }) => {
    urls.push(url);
    if (url.startsWith("https://api.crossref.org/")) {
      return { status: 200, json: { message: { items: [
        { DOI: "10.1038/S44159-024-00277-1", type: "journal-article", title: ["Factors that amplify and attenuate egocentric mentalizing"], author: [{ family: "Todd", given: "Andrew R." }, { family: "Tamir", given: "Diana I." }], issued: { "date-parts": [[2023, 12]] }, "published-print": { "date-parts": [[2024, 3]] }, "container-title": ["Nature Reviews Psychology"] },
        { DOI: "10.5152/4904", type: "book-chapter", title: ["DNA Replikasyonu ve Tamir Mekanizmaları"], issued: { "date-parts": [[2024]] } },
        { DOI: "10.4324/9781003551577", type: "monograph", title: ["Female Education in the Age of Enlightenment"], author: [{ family: "Todd", given: "J." }, { family: "Todd", given: "D." }], issued: { "date-parts": [[2024]] } },
        { DOI: "10.7554/elife.89543.3.sa0", type: "peer-review", title: ["eLife assessment: Todd Tamir"], issued: { "date-parts": [[2024]] } }
      ] } } };
    }
    return { status: 200, json: { results: [
      { doi: "https://doi.org/10.1038/s44159-024-00277-1", type: "review", title: "Factors that amplify and attenuate egocentric mentalizing", authorships: [{ author: { display_name: "Andrew R. Todd" } }, { author: { display_name: "Diana Tamir" } }], publication_year: 2024 },
      { doi: null, type: "article", title: "Factors that amplify and attenuate egocentric mentalizing", authorships: [{ author: { display_name: "Diana Tamir" } }, { author: { display_name: "A. Todd" } }], publication_year: 2024 },
      { doi: "https://doi.org/10.1037/xge0001400", type: "article", title: "Mentalizing in conversation", authorships: [{ author: { display_name: "Diana I. Tamir" } }, { author: { display_name: "Andrew R. Todd" } }], publication_year: 2023, primary_location: { source: { display_name: "JEP: General" } } }
    ] } };
  };
  const found = await searchWorks("Todd & Tamir, 2024", { request, email: "me@example.org" });
  assert.ok(found.ok);
  assert.match(urls[0], /query\.bibliographic=Todd%20Tamir&filter=from-pub-date:2023,until-pub-date:2025&.*mailto=me%40example\.org/);
  assert.match(urls[1], /query\.author=Todd%20Tamir&filter=from-pub-date:2023,until-pub-date:2025/);
  assert.match(urls[2], /search=Todd%20Tamir&filter=publication_year:2023-2025/);
  assert.deepEqual(found.results.map((result) => result.doi), ["10.1038/s44159-024-00277-1", "10.1037/xge0001400"], "one per DOI (the copy without one joins it), the exact year first; Tamir alone, two Todds and peer reviews are left out");
  assert.deepEqual(found.results[0].sources, ["Crossref", "OpenAlex"]);
  assert.equal(found.results[0].year, 2024, "the issue's year, not the online-first one");
  assert.deepEqual(found.results[1].authors, ["Tamir, Diana I.", "Todd, Andrew R."]);
  assert.equal(found.results[1].container, "JEP: General");
  assert.equal((await searchWorks("2024", { request })).ok, false);
  assert.equal((await searchWorks("Todd", { request: async () => { throw new Error("offline"); } })).ok, false);
});

test("search results are ranked by the query words they contain, Chinese names too", () => {
  const results = [
    { title: "价值观的代际变迁", authors: ["王伟", "李娜"], year: 2020, sources: ["OpenAlex"] },
    { title: "Something else", authors: ["张三"], year: 2020, sources: ["Crossref"] }
  ];
  assert.deepEqual(rankSearchResults(results, "王伟 李娜", 2020).map((result) => result.title), ["价值观的代际变迁"]);
  assert.deepEqual(rankSearchResults(results, "", 2020), []);
});

test("text that is only a DOI or ISBN is looked up without the AI; anything more goes to the AI", () => {
  assert.deepEqual(soleIdentifier("10.1037/0022-3514.84.1.97"), { kind: "doi", value: "10.1037/0022-3514.84.1.97" });
  assert.equal(soleIdentifier("https://doi.org/10.1037/0022-3514.84.1.97")?.kind, "doi");
  assert.equal(soleIdentifier("doi: 10.1037/0022-3514.84.1.97")?.kind, "doi");
  assert.equal(soleIdentifier("https://onlinelibrary.wiley.com/doi/10.1002/ejsp.2049")?.kind, "doi");
  assert.equal(soleIdentifier("ISBN 978-1-4625-2876-9")?.kind, "isbn");
  assert.equal(soleIdentifier("Todd & Tamir, 2024"), null);
  assert.equal(soleIdentifier("the 2021 meta-analysis, 10.1037/0022-3514.84.1.97"), null);
  assert.equal(soleIdentifier("10.1037/0022-3514.84.1.97 and 10.1146/annurev-psych-020821-125100"), null);
  assert.equal(soleIdentifier("https://example.org/paper"), null);
});

test("doi.org and Crossref are asked again when they get too many requests, others are not", async () => {
  const waits = [];
  const wait = async (ms) => { waits.push(ms); };
  const answers = (...statuses) => async () => ({ status: statuses.length > 1 ? statuses.shift() : statuses[0] });
  assert.equal((await patiently("https://doi.org/10.5555/x", answers(429, 200), wait)).status, 200);
  assert.equal(waits.length, 1);
  assert.equal((await patiently("https://api.crossref.org/works?x", answers(429), wait)).status, 429);
  assert.equal(waits.length, 3);
  assert.equal((await patiently("https://www.googleapis.com/books/v1/volumes?q=x", answers(429, 200), wait)).status, 429);
  assert.equal(waits.length, 3);
});
