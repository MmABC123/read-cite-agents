// Sample data: the papers, people, journals and DOIs here are made up (see tests/README.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { fillFromPage, identifyPage, pageClues, parsePage } from "../src/connector/pageReference.js";
import { ConnectorServer, newConnectorToken, tokenMatches } from "../src/connector/server.js";
import { BrowserConnector, isPdf } from "../src/connector/connector.js";

const ARTICLE_PAGE = {
  url: "https://journals.example.com/doi/full/10.5555/jip.2021.0042",
  title: "How daily routines shape value priorities over time | Journal of Imaginary Psychology",
  meta: [
    ["citation_title", "How Daily Routines Shape Value Priorities Over Time"],
    ["citation_author", "Doe, Jane"],
    ["citation_author", "Wei Zhang"],
    ["citation_journal_title", "Journal of Imaginary Psychology"],
    ["citation_publication_date", "2021/03/15"],
    ["citation_volume", "12"],
    ["citation_issue", "3"],
    ["citation_firstpage", "201"],
    ["citation_lastpage", "219"],
    ["citation_doi", "10.5555/jip.2021.0042"],
    ["citation_pdf_url", "/doi/pdf/10.5555/jip.2021.0042"],
    ["og:title", "How daily routines shape value priorities"]
  ],
  jsonld: [],
  coins: [],
  text: "Abstract. We followed 300 adults for two years... References: Smith, A. (2019). Something else entirely about memory. doi:10.5555/cited.2019.7"
};
const RECORD = { type: "article-journal", title: "How daily routines shape value priorities over time", authors: ["Doe, Jane", "Zhang, Wei"], year: 2021, "container-title": "Journal of Imaginary Psychology", volume: "12", issue: "3", pages: "201-219", doi: "10.5555/jip.2021.0042" };
const CITED = { type: "article-journal", title: "Something else entirely about memory", authors: ["Smith, Alan"], year: 2019, doi: "10.5555/cited.2019.7" };
const lookupFrom = (records) => async ({ value }) => {
  const data = records[value.toLowerCase()];
  return data ? { ok: true, data, abstract: "", source: "doi.org" } : { ok: false, error: "Not found" };
};
const noSearch = async () => ({ ok: true, results: [] });

test("a publisher page's metadata becomes a reference, with its identifiers and PDF link", () => {
  const parsed = parsePage(ARTICLE_PAGE);
  assert.equal(parsed.csl.type, "article-journal");
  assert.equal(parsed.csl.title, "How Daily Routines Shape Value Priorities Over Time");
  assert.deepEqual(parsed.csl.author, [{ family: "Doe", given: "Jane" }, { family: "Zhang", given: "Wei" }]);
  assert.deepEqual(parsed.csl.issued, { "date-parts": [[2021]] });
  assert.equal(parsed.csl.page, "201-219");
  assert.equal(parsed.pdfUrl, "https://journals.example.com/doi/pdf/10.5555/jip.2021.0042");
  assert.deepEqual(parsed.identifiers.map(({ value, from }) => `${value} (${from})`), [
    "10.5555/jip.2021.0042 (the page's metadata)",
    "10.5555/cited.2019.7 (the page's text)"
  ]);
  assert.ok(parsed.hasMetadata);
  const haystack = pageClues(ARTICLE_PAGE, parsed).pages[0].lines.map((line) => line.text).join(" ");
  assert.ok(!haystack.includes("Something else entirely"), "a page with metadata is checked against it, not its reference list");
});

test("JSON-LD, COinS and arXiv addresses are read too", () => {
  const ld = parsePage({ url: "https://example.org/a", title: "", meta: [], coins: [], text: "", jsonld: [JSON.stringify({ "@context": "https://schema.org", "@graph": [{ "@type": "WebPage" }, { "@type": "ScholarlyArticle", headline: "A study of examples", author: [{ "@type": "Person", name: "Ann Lee" }], datePublished: "2020-05-01", sameAs: "https://doi.org/10.5555/ex.2020.1" }] })] });
  assert.equal(ld.csl.title, "A study of examples");
  assert.deepEqual(ld.csl.author, [{ family: "Lee", given: "Ann" }]);
  assert.equal(ld.identifiers[0].value, "10.5555/ex.2020.1");
  const coins = parsePage({ url: "https://example.org/b", title: "", meta: [], jsonld: [], text: "", coins: ["ctx_ver=Z39.88-2004&rft.atitle=Coins+title&rft.jtitle=Example+Journal&rft.au=Kim%2C+Bo&rft.date=2018&rft_id=info%3Adoi%2F10.5555%2Fcoins.1"] });
  assert.equal(coins.csl.title, "Coins title");
  assert.equal(coins.csl.type, "article-journal");
  assert.equal(coins.identifiers[0].value, "10.5555/coins.1");
  const arxiv = parsePage({ url: "https://arxiv.org/abs/2101.01234v2", title: "", meta: [["citation_title", "An arXiv paper"], ["citation_author", "Lee, Ann"]], jsonld: [], coins: [], text: "" });
  assert.equal(arxiv.identifiers[0].value, "10.48550/arXiv.2101.01234");
  const chinese = parsePage({ url: "https://example.cn/c", title: "", meta: [["citation_title", "日常作息与价值观"], ["citation_author", "林 晓雨"], ["citation_journal_title", "示例学报"]], jsonld: [], coins: [], text: "" });
  assert.deepEqual(chinese.csl.author, [{ literal: "林晓雨" }]);
});

test("the page's DOI is verified against the page; a DOI it only cites is not taken", async () => {
  const result = await identifyPage(ARTICLE_PAGE, { lookup: lookupFrom({ "10.5555/jip.2021.0042": RECORD, "10.5555/cited.2019.7": CITED }), search: noSearch });
  assert.equal(result.status, "verified");
  assert.equal(result.data.doi, "10.5555/jip.2021.0042");
  assert.match(result.how, /DOI from the page's metadata/);
  const wrong = await identifyPage({ ...ARTICLE_PAGE, meta: ARTICLE_PAGE.meta.map(([name, value]) => [name, name === "citation_doi" ? "10.5555/cited.2019.7" : value]) }, { lookup: lookupFrom({ "10.5555/cited.2019.7": CITED }), search: noSearch });
  assert.equal(wrong.status, "page", "a DOI whose record doesn't match the page is not the page's work");
  assert.match(wrong.notes.join(" "), /10\.5555\/cited\.2019\.7 .* is another work/);
  assert.equal(wrong.data.title, "How Daily Routines Shape Value Priorities Over Time", "the page's own details remain, to check");
});

test("without a DOI the title is searched; with nothing to confirm, the page's details are a draft", async () => {
  const noDoi = { ...ARTICLE_PAGE, url: "https://journals.example.com/article/42", text: "", meta: ARTICLE_PAGE.meta.filter(([name]) => name !== "citation_doi") };
  const queries = [];
  const found = await identifyPage(noDoi, {
    lookup: lookupFrom({ "10.5555/jip.2021.0042": RECORD }),
    search: async (query) => {
      queries.push(query);
      return { ok: true, results: [{ doi: "10.5555/jip.2021.0042", title: RECORD.title }] };
    }
  });
  assert.equal(queries[0], "How Daily Routines Shape Value Priorities Over Time Doe 2021");
  assert.equal(found.status, "verified");
  assert.equal(found.how, "found by its title");
  const blank = await identifyPage({ url: "https://example.org/blog", title: "A blog", meta: [], jsonld: [], coins: [], text: "Nothing scholarly here." }, { lookup: lookupFrom({}), search: noSearch });
  assert.equal(blank.status, "unidentified");
});

// A request to the connector server, and what it answered.
async function ask(server, { method = "GET", url = "/connector/ping", headers = {}, body = null }) {
  const request = new EventEmitter();
  Object.assign(request, { method, url, headers: { host: "127.0.0.1:23122", ...headers }, destroy() {} });
  const response = { status: 0, headers: {}, body: "", writeHead(status, headers) { this.status = status; this.headers = headers; }, end(text) { this.body = text; } };
  const done = server.handle(request, response);
  if (body !== null) {
    request.emit("data", Buffer.from(body));
    request.emit("end");
  }
  await done;
  return { status: response.status, headers: response.headers, json: response.body ? JSON.parse(response.body) : null };
}

test("the connector server answers only the paired extension", async () => {
  const token = newConnectorToken();
  assert.ok(token.length >= 30);
  assert.ok(tokenMatches(token, token));
  assert.ok(!tokenMatches("", ""), "no code, no access");
  assert.ok(!tokenMatches(`${token}x`, token));
  const plugin = {
    settings: { connectorToken: token },
    manifest: { version: "9.9.9" },
    collectionsReady: Promise.resolve(),
    collections: { children: (parent) => (parent ? [] : [{ id: "c1", name: "Values" }]), pathOf: () => "Values" }
  };
  const server = new ConnectorServer(plugin);
  const extension = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
  const ping = await ask(server, { headers: { origin: extension } });
  assert.deepEqual(ping.json, { ok: true, app: "Read Cite + Agents", version: "9.9.9", paired: false });
  assert.equal(ping.headers["Access-Control-Allow-Origin"], extension);
  assert.equal((await ask(server, { url: "/connector/collections", headers: { origin: extension } })).status, 401);
  const listed = await ask(server, { url: "/connector/collections", headers: { origin: extension, "x-rca-token": token } });
  assert.deepEqual(listed.json, { collections: ["Values"] });
  assert.equal((await ask(server, { url: "/connector/collections", headers: { origin: "https://evil.example", "x-rca-token": token } })).status, 403, "web pages are refused even with the code");
  assert.equal((await ask(server, { headers: { host: "evil.example:23122" } })).status, 421, "DNS rebinding is refused");
  const notJson = await ask(server, { method: "POST", url: "/connector/identify", headers: { "x-rca-token": token, "content-type": "text/plain" }, body: "{}" });
  assert.equal(notJson.status, 415);
  const noPage = await ask(server, { method: "POST", url: "/connector/identify", headers: { "x-rca-token": token, "content-type": "application/json" }, body: "{}" });
  assert.equal(noPage.status, 400);
});

test("only real PDFs are kept", () => {
  assert.ok(isPdf(new TextEncoder().encode("%PDF-1.7\n...")));
  assert.ok(!isPdf(new TextEncoder().encode("<!doctype html><title>Sign in</title>")));
  assert.ok(!isPdf(null));
});

test("fields the registry record lacks are filled from the page, and named", async () => {
  const { data, filled } = fillFromPage({ type: "chapter", title: "A chapter", authors: ["Doe, Jane"], "container-title": "A handbook", pages: "23-42" }, { year: 2012, editors: ["Lee, Ann"], pages: "1-99", "container-title": "Other" });
  assert.equal(data.year, 2012);
  assert.deepEqual(data.editors, ["Lee, Ann"]);
  assert.equal(data.pages, "23-42", "the record's own values stay");
  assert.equal(data["container-title"], "A handbook");
  assert.deepEqual(filled, ["year", "editors"]);
  const chapterPage = { ...ARTICLE_PAGE, meta: [...ARTICLE_PAGE.meta.filter(([name]) => name !== "citation_journal_title"), ["citation_book_title", "Handbook of examples"], ["citation_editor", "Lee, Ann"]] };
  const noYear = { ...RECORD, type: "chapter", year: undefined, "container-title": "Handbook of examples" };
  const result = await identifyPage(chapterPage, { lookup: lookupFrom({ "10.5555/jip.2021.0042": noYear }), search: noSearch });
  assert.equal(result.status, "verified");
  assert.equal(result.data.year, 2021);
  assert.deepEqual(result.data.editors, ["Lee, Ann"]);
  assert.deepEqual(result.filled, ["year", "editors"]);
});

test("the PDF search tries the extension's download, then the link, then an open-access copy, and keeps one that fits", async () => {
  const connector = new BrowserConnector({ settings: {}, references: { entries: () => [] } });
  const page = { url: "https://example.org/paper" };
  const tried = [];
  connector.identify = async () => ({ status: "verified", data: RECORD, pdfUrl: "https://example.org/paper.pdf", openAccessPdf: "https://repo.example.org/paper.pdf" });
  connector.pdfBytes = async (from, url) => {
    tried.push(from.data ? "extension" : url);
    if (url === "https://example.org/paper.pdf") return { bytes: null, note: "Needs sign-in." };
    return { bytes: new TextEncoder().encode(`%PDF-${url || "extension"}`), note: "" };
  };
  connector.checkPdf = async (data, bytes) => ({ ok: new TextDecoder().decode(bytes).includes("repo"), note: "" });
  const found = await connector.findPdf(page, null);
  assert.deepEqual(tried, ["https://example.org/paper.pdf", "https://repo.example.org/paper.pdf"]);
  assert.equal(found.status, "ok");
  assert.equal(found.source, "an open-access copy");
  assert.ok(connector.checkedPdf(page), "kept for saving");

  tried.length = 0;
  const other = await connector.findPdf(page, { data: "eA==" });
  assert.deepEqual(tried, ["extension", "https://repo.example.org/paper.pdf"], "the extension's download replaces the link");
  assert.equal(other.status, "ok");
  connector.checkPdf = async () => ({ ok: false, note: "Another work." });
  assert.equal((await connector.findPdf(page, { data: "eA==" })).status, "other-work");
  assert.equal(connector.checkedPdf(page), null, "a PDF that doesn't fit isn't kept");
  connector.identify = async () => ({ status: "verified", data: RECORD, pdfUrl: "", openAccessPdf: "" });
  assert.equal((await connector.findPdf(page, null)).status, "none");
});

// ScienceDirect's metadata names the title, journal and DOI but no authors; they are in the text.
test("a page whose metadata names no authors is checked against its text for them", async () => {
  const noAuthors = {
    url: "https://www.example-direct.com/science/article/abs/pii/S0000000000000042",
    title: "How daily routines shape value priorities over time - ScienceDirect",
    meta: [
      ["citation_title", "How daily routines shape value priorities over time"],
      ["citation_journal_title", "Journal of Imaginary Psychology"],
      ["citation_publication_date", "2021/03/15"],
      ["citation_volume", "12"],
      ["citation_doi", "10.5555/jip.2021.0042"]
    ],
    jsonld: [],
    coins: [],
    text: "Research article How daily routines shape value priorities over time Jane Doe a, Wei Zhang b Show more Highlights We followed 300 adults…"
  };
  const record = { ...RECORD, authors: ["Döe, Jane", "Zhang, Wei"] };
  const result = await identifyPage(noAuthors, { lookup: lookupFrom({ "10.5555/jip.2021.0042": record }), search: noSearch });
  assert.equal(result.status, "verified", "the authors shown in the page's text confirm the record");

  const hidden = await identifyPage({ ...noAuthors, url: `${noAuthors.url}?b`, text: "Research article. Highlights only." }, { lookup: lookupFrom({ "10.5555/jip.2021.0042": record }), search: noSearch });
  assert.equal(hidden.status, "page");
  assert.match(hidden.notes.join(" "), /has this title, but none of its authors/, "not called another work when the title matches");
});

test("a reference saved or opened from the browser gets its title as text, in sentence case", async () => {
  const created = [];
  const connector = new BrowserConnector({
    settings: {},
    titleKeepSet: () => new Set(),
    references: { entries: () => [], createItem: async (data) => (created.push(data), { basename: "doe2021how" }) }
  });
  connector.identify = async () => ({ status: "verified", data: { ...RECORD, title: "How Daily Routines Shape Value Priorities Over Time" } });
  connector.pdfBytes = async () => ({ bytes: null, note: "" });
  await connector.save({ page: { url: "https://example.org/paper" } });
  assert.equal(created[0].title, "How daily routines shape value priorities over time");
});

// The popup hides its parts with the hidden attribute, which any class that sets display would undo.
test("hidden parts of the browser popup stay hidden, such as Save the PDF too before a PDF is found", () => {
  const css = readFileSync("integrations/browser/extension/popup.css", "utf8");
  assert.match(css, /^\[hidden\] \{ display: none !important; \}$/m);
});
