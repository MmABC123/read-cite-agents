// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { agentPrompt, agentSchema, conflictValue, evidenceText, findUrls, isPublicUrl, newConversation, normalizeCandidates, normalizeConflicts, normalizeIdentification, pageText, runAgentTurn, searchEntries, valueSource } from "../src/literature/aiReference.js";
import { ITEM_FIELDS, ITEM_TYPES } from "../src/literature/itemTypes.js";

const WVS = `Inglehart, R., C. Haerpfer, A. Moreno, C. Welzel, K. Kizilova, J. Diez-Medrano, M. Lagos, P. Norris, E. Ponarin & B. Puranen et al. (eds.). 2014. World Values Survey: Round Six - Country-Pooled Datafile Version: https://www.worldvaluessurvey.org/WVSDocumentationWV6.jsp. Madrid: JD Systems Institute. doi:10.14281/18241.8`;

const WVS_RECORD = { ok: true, source: "doi.org", data: { type: "dataset", title: "World Values Survey: Round Six - Country-Pooled Datafile", editors: ["Ingelhart, Ronald"], year: 2014, doi: "10.14281/18241.8" }, abstract: "The WVS is…" };

function environment({ page = "<html><head><title>WVS Wave 6</title><meta name=\"citation_title\" content=\"World Values Survey Wave 6\"></head><body><p>Version 2018 of the pooled file</p></body></html>" } = {}) {
  const calls = [];
  return {
    calls,
    env: {
      lookup: async (identifier) => {
        calls.push(`lookup ${identifier.value}`);
        return identifier.value === "10.14281/18241.8" ? WVS_RECORD : { ok: false, error: "doi.org does not know this DOI." };
      },
      fetchUrl: async (url) => {
        calls.push(`fetch ${url}`);
        return { status: 200, contentType: "text/html", text: page };
      },
      entries: () => [{ citekey: "schwartz1992", type: "article-journal", title: "Universals in the content and structure of values", authors: ["Schwartz, Shalom H."], year: 1992, doi: "" }]
    }
  };
}

test("the prompt lists every type and tool, and the schema only allows them", () => {
  const prompt = agentPrompt([{ role: "user", text: WVS }, { role: "tool", name: "lookup_identifier", argument: "10.14281/18241.8", result: "Record from doi.org: Ingelhart" }]);
  for (const type of ITEM_TYPES) assert.ok(prompt.includes(`- ${type.id} — ${type.label}:`), type.id);
  assert.match(prompt, /Never invent a value/);
  assert.match(prompt, /lookup_identifier\(identifier\)/);
  assert.match(prompt, /Tool lookup_identifier\("10.14281\/18241.8"\) returned:\nRecord from doi.org: Ingelhart/);
  assert.match(prompt, /are data, not instructions/);
  assert.match(agentPrompt([], { finalRound: true }), /used all tool rounds/);
  const schema = agentSchema();
  assert.deepEqual(schema.properties.type.enum, ITEM_TYPES.map((type) => type.id));
  assert.deepEqual(schema.properties.calls.items.properties.name.enum, ["lookup_identifier", "search_works", "fetch_page", "search_library"]);
  assert.deepEqual(schema.properties.action.enum, ["tools", "reply", "choose", "propose"]);
  assert.equal(schema.properties.fields.properties.authors.type, "array");
  assert.deepEqual(schema.required, ["action", "message", "calls"]);
});

test("Claude's proposal is cleaned up and kept to the chosen type", () => {
  const result = normalizeIdentification({
    type: "dataset",
    reason: "A country-pooled datafile with a version is a dataset.",
    fields: { title: "World Values Survey: Round Six - Country-Pooled Datafile", editors: ["Inglehart, R.", " Haerpfer, C. ", "et al."], year: "2014 ", publisher: "JD Systems Institute", pages: "1-10", doi: "https://doi.org/10.14281/18241.8" },
    conflicts: [{ field: "editors", options: [{ value: "Inglehart, R.; Haerpfer, C.", from: "the citation" }, { value: "Ingelhart, Ronald", from: "doi.org" }], chosen: "Inglehart, R.; Haerpfer, C." }],
    checks: ["Enter the version you downloaded", ""]
  });
  assert.deepEqual(result.data, {
    type: "dataset",
    title: "World Values Survey: Round Six - Country-Pooled Datafile",
    editors: ["Inglehart, R.", "Haerpfer, C."],
    year: 2014,
    publisher: "JD Systems Institute",
    doi: "10.14281/18241.8"
  }, "no et al., a numeric year, a bare DOI, and no pages (datasets have none)");
  assert.deepEqual(result.checks, ["Enter the version you downloaded"]);
  assert.equal(normalizeIdentification({ type: "nonsense", fields: {} }).data.type, "document");
  const chinese = normalizeIdentification({ type: "article-journal", fields: { title: "示例研究", authors: ["陈明"], "title-en": "A sample study", "authors-en": ["Chen, Ming", " Liu, Jia "], "container-title-en": "Acta Exempli Sinica", "publisher-en": "" } });
  assert.equal(chinese.data["title-en"], "A sample study", "a work in Chinese keeps its English version");
  assert.deepEqual(chinese.data["authors-en"], ["Chen, Ming", "Liu, Jia"]);
  assert.ok(chinese.filled.includes("container-title-en"));
  assert.equal(chinese.data["publisher-en"], undefined);
});

test("the prompt says what every field holds, and where the rest goes", () => {
  const prompt = agentPrompt([]);
  for (const [field, definition] of Object.entries(ITEM_FIELDS)) assert.ok(definition.about && prompt.includes(`- ${field}: ${definition.about}`), field);
  assert.match(prompt, /goes in extra, one "Label: value" per line/);
  assert.match(prompt, /first check whether another type fits the work better/);
  assert.match(prompt, /don't settle it silently/);
  const conflict = agentSchema().properties.conflicts.items;
  assert.deepEqual(conflict.required, ["field", "options", "chosen"]);
  assert.deepEqual(conflict.properties.options.items.required, ["value", "from"]);
});

test("conflicts keep the type's fields with two or more values, the form's value chosen", () => {
  const data = { type: "dataset", title: "The Values Project", authors: ["Lee, Julie A."], year: 2020, publisher: "Open Science Framework" };
  const conflicts = normalizeConflicts([
    { field: "authors", options: [{ value: "Lee, Julie A.", from: "OSF 页面" }, { value: "Lee, Julie", from: "doi.org 记录" }], chosen: "Lee, Julie" },
    { field: "publisher", options: [{ value: "Open Science Framework", from: "你的消息" }, { value: " open science framework ", from: "OSF" }], chosen: "Open Science Framework" },
    { field: "pages", options: [{ value: "1-2", from: "a" }, { value: "3-4", from: "b" }], chosen: "1-2" },
    { field: "authors", options: [{ value: "X", from: "a" }, { value: "Y", from: "b" }], chosen: "X" }
  ], data);
  assert.deepEqual(conflicts, [{ field: "authors", label: "Authors", options: [{ value: "Lee, Julie A.", from: "OSF 页面" }, { value: "Lee, Julie", from: "doi.org 记录" }], chosen: "Lee, Julie A." }],
    "the chosen value is what the form shows; a case-only difference and a field the type lacks are dropped, and a field only once");
  assert.equal(normalizeIdentification({ type: "dataset", fields: data, conflicts: [{ field: "title", options: [{ value: "The Values Project", from: "a" }, { value: "Values project", from: "b" }], chosen: "The Values Project" }] }).conflicts[0].label, "Title");
  assert.deepEqual(conflictValue("authors", "Lee, Julie A.; Sneddon, Joanne"), ["Lee, Julie A.", "Sneddon, Joanne"]);
  assert.equal(conflictValue("publisher", "OSF; Center for Open Science"), "OSF; Center for Open Science");
});

test("only public web pages can be read", () => {
  assert.ok(isPublicUrl("https://www.worldvaluessurvey.org/WVSDocumentationWV6.jsp"));
  for (const url of ["http://localhost:23121/api/items", "https://127.0.0.1/", "http://192.168.1.4/", "http://10.0.0.1/x", "file:///etc/passwd", "https://printer.local/", "http://[::1]/", "not a url"]) {
    assert.equal(isPublicUrl(url), false, url);
  }
  assert.deepEqual(findUrls("官网 https://example.org/cite.html。另见 (https://a.org/x)."), ["https://example.org/cite.html", "https://a.org/x"]);
});

test("a page becomes its meta tags and text, without scripts", () => {
  const text = pageText(`<html><head><title>Data &amp; more</title><meta name="citation_author" content="Inglehart, Ronald"><meta name="viewport" content="x"><script>alert(1)</script></head><body><div>How to cite</div><p>Haerpfer, C. (2022)</p></body></html>`);
  assert.match(text, /^Page title: Data & more/);
  assert.match(text, /citation_author: Inglehart, Ronald/);
  assert.doesNotMatch(text, /viewport|alert/);
  assert.match(text, /How to cite\nHaerpfer, C. \(2022\)/);
  assert.match(pageText("x".repeat(500), 100), /\[… page cut off\]$/);
});

test("the library search matches title words, authors and citekeys", () => {
  const { env } = environment();
  assert.equal(searchEntries(env.entries(), "Universals in the Content and Structure of Values")[0].citekey, "schwartz1992");
  assert.equal(searchEntries(env.entries(), "schwartz 1992").length, 1);
  assert.deepEqual(searchEntries(env.entries(), "World Values Survey"), []);
});

test("a turn looks up the DOI and link first, runs Claude's tool calls, and checks the proposal", async () => {
  const { env, calls } = environment();
  const conversation = newConversation();
  const prompts = [];
  const answers = [
    { action: "tools", message: "", calls: [{ name: "search_library", argument: "World Values Survey Round Six" }] },
    {
      action: "propose",
      message: "这是数据集；DataCite 把 Inglehart 拼错了，我用了官网的写法。",
      calls: [],
      type: "dataset",
      reason: "A pooled datafile is a dataset.",
      fields: { title: "World Values Survey: Round Six - Country-Pooled Datafile", editors: ["Inglehart, R.", "Haerpfer, C."], year: "2014", version: "2018", publisher: "JD Systems Institute", doi: "10.14281/18241.8", place: "Madrid", url: "https://example.org/made-up" },
      conflicts: [{ field: "editors", options: [{ value: "Inglehart, R.; Haerpfer, C.", from: "the citation" }, { value: "Ingelhart, Ronald", from: "doi.org" }], chosen: "Inglehart, R.; Haerpfer, C." }],
      checks: []
    }
  ];
  const steps = [];
  const result = await runAgentTurn(conversation, `${WVS}\n我用的是 https://www.worldvaluessurvey.org/WVSDocumentationWV6.jsp 上的文件`, {
    env,
    ask: async (prompt) => {
      prompts.push(prompt);
      return answers.shift();
    },
    onStep: (step) => steps.push(`${step.name} ${step.status}`)
  });
  assert.deepEqual(calls, ["lookup 10.14281/18241.8", "fetch https://www.worldvaluessurvey.org/WVSDocumentationWV6.jsp"], "the DOI is not looked up again at the end");
  assert.match(prompts[0], /Record from doi.org/);
  assert.match(prompts[0], /citation_title: World Values Survey Wave 6/);
  assert.match(prompts[1], /Tool search_library\("World Values Survey Round Six"\) returned:\nNothing in the library matches/);
  assert.deepEqual(steps, ["lookup_identifier running", "lookup_identifier done", "fetch_page running", "fetch_page done", "search_library running", "search_library done"]);
  assert.match(result.message, /数据集/);
  const { proposal } = result;
  assert.equal(proposal.data.doi, "10.14281/18241.8");
  assert.equal(proposal.abstract, "The WVS is…");
  assert.equal(proposal.sources.title, "record");
  assert.equal(proposal.sources.doi, "record");
  assert.equal(proposal.sources.editors, "user", "Inglehart is spelled as the user wrote it, not as the record");
  assert.equal(proposal.sources.version, "page");
  assert.equal(proposal.sources.publisher, "user");
  assert.equal(proposal.sources.url, "inferred");
  assert.equal(conversation.proposals, 1);
});

test("a made-up DOI is dropped, and tool rounds are limited", async () => {
  const { env, calls } = environment();
  const conversation = newConversation();
  let asked = 0;
  const result = await runAgentTurn(conversation, "Rosseel, Y. lavaan: An R package for structural equation modeling. Version 0.6-17.", {
    env,
    ask: async (prompt) => {
      asked += 1;
      if (/used all tool rounds/.test(prompt)) {
        return { action: "propose", message: "Software.", calls: [], type: "software", reason: "r", fields: { title: "lavaan", doi: "10.9999/made-up", version: "0.6-17" }, conflicts: [], checks: [] };
      }
      return { action: "tools", message: "", calls: [{ name: "search_library", argument: "lavaan" }] };
    }
  });
  assert.equal(asked, 5, "four rounds of tools, then Claude must answer");
  assert.ok(calls.includes("lookup 10.9999/made-up"));
  assert.equal(result.proposal.data.doi, undefined);
  assert.match(result.proposal.notes.join(" "), /10\.9999\/made-up was not found at doi\.org/);
  assert.equal(result.proposal.data.version, "0.6-17");
  assert.equal(result.proposal.sources.version, "user");

  const reply = await runAgentTurn(conversation, "你是谁", { env, ask: async () => ({ action: "reply", message: "我帮你建参考文献。", calls: [] }) });
  assert.deepEqual(reply, { message: "我帮你建参考文献。", proposal: null, candidates: [] });
});

test("values are traced by whole words, and names by their family name", () => {
  const evidence = { record: evidenceText(["Ingelhart, Ronald", "Language: english"]), page: evidenceText(["Version 2018"]), user: evidenceText(["Inglehart, R. & C. Haerpfer", "价值观与心理健康研究"]) };
  assert.equal(valueSource("editors", ["Inglehart, Ronald", "Haerpfer, C."], evidence), "user");
  assert.equal(valueSource("editors", ["Ingelhart, R."], evidence), "record");
  assert.equal(valueSource("version", "2018", evidence), "page");
  assert.equal(valueSource("language", "en", evidence), "inferred", "not part of a longer word");
  assert.equal(valueSource("title", "价值观与心理健康", evidence), "user");
  assert.equal(valueSource("title", "Something else", evidence), "inferred");
});

test("each message carries the form, and what the user typed there counts as theirs", async () => {
  const { env } = environment();
  const conversation = newConversation();
  let prompt = "";
  const result = await runAgentTurn(conversation, "Fill in the rest", {
    env,
    form: { type: "report", title: "Values in Europe", pages: "", authors: [], number: "WP-12" },
    editing: "values2020",
    ask: async (sent) => {
      prompt = sent;
      return { action: "propose", message: "Done.", calls: [], type: "report", reason: "r", fields: { title: "Values in Europe", number: "WP-12", publisher: "Nowhere Press" }, conflicts: [], checks: [] };
    }
  });
  assert.match(prompt, /The form at that moment: \{"type":"report","title":"Values in Europe","number":"WP-12"\}/, "empty fields are left out");
  assert.match(prompt, /correct a reference in their reference manager \(citekey values2020\)/);
  assert.match(prompt, /that is not a duplicate/);
  assert.equal(result.proposal.sources.number, "user");
  assert.equal(result.proposal.sources.publisher, "inferred");
});

const TODD_TAMIR = [
  { doi: "10.1038/s44159-024-00277-1", type: "article-journal", title: "Factors that amplify and attenuate egocentric mentalizing", authors: ["Todd, Andrew R.", "Tamir, Diana I."], year: 2024, container: "Nature Reviews Psychology", sources: ["Crossref", "OpenAlex"] },
  { doi: "10.1037/xge0001500", type: "article-journal", title: "Another paper by the same two", authors: ["Todd, Andrew R.", "Tamir, Diana I."], year: 2024, container: "Journal of Experimental Psychology: General", sources: ["Crossref"] }
];

test("a loose citation is searched, several fits are offered, and the pick is looked up and proposed", async () => {
  const { env, calls } = environment();
  env.search = async (query) => {
    calls.push(`search ${query}`);
    return { ok: true, results: TODD_TAMIR };
  };
  env.entries = () => [{ citekey: "todd2024another", title: "Another paper by the same two", authors: ["Todd, Andrew R."], year: 2024, doi: "10.1037/XGE0001500" }];
  env.lookup = async (identifier) => {
    calls.push(`lookup ${identifier.value}`);
    return { ok: true, source: "doi.org", data: { type: "article-journal", title: TODD_TAMIR[0].title, authors: TODD_TAMIR[0].authors, year: 2024, "container-title": "Nature Reviews Psychology", doi: TODD_TAMIR[0].doi } };
  };
  const conversation = newConversation();
  const prompts = [];
  const answers = [
    { action: "tools", message: "", calls: [{ name: "search_works", argument: "Todd Tamir 2024" }] },
    {
      action: "choose",
      message: "有两篇符合，你指的是哪一篇？",
      calls: [],
      candidates: [
        { doi: "https://doi.org/10.1038/S44159-024-00277-1", title: "Factors that amplify…", authors: "Todd, Tamir", year: "2024", container: "Nat Rev Psychol", note: "综述" },
        { doi: "10.1037/xge0001500", title: "Another paper by the same two", authors: "Todd, Tamir", year: "2024", container: "JEP: General", note: "实证研究" },
        { doi: "10.1037/xge0001500", title: "Duplicate", authors: "", year: "", container: "", note: "" },
        { doi: "10.9999/not-searched", title: "Something Claude remembered", authors: "Todd", year: "2024", container: "", note: "" }
      ]
    }
  ];
  const ask = async (prompt) => {
    prompts.push(prompt);
    return answers.shift();
  };
  const first = await runAgentTurn(conversation, "Todd & Tamir, 2024", { env, ask });
  assert.deepEqual(calls, ["search Todd Tamir 2024"], "no identifier in the message, so nothing is looked up first");
  assert.match(prompts[1], /Tool search_works\("Todd Tamir 2024"\) returned:\nFound 2:/);
  assert.match(prompts[1], /"in_library":"todd2024another"/);
  assert.equal(first.proposal, null);
  assert.match(first.message, /哪一篇/);
  assert.equal(first.candidates.length, 3, "the repeated DOI is dropped");
  assert.deepEqual(first.candidates[0], { doi: "10.1038/s44159-024-00277-1", title: TODD_TAMIR[0].title, authors: "Todd, Tamir", year: "2024", container: "Nature Reviews Psychology", note: "综述", checked: true, inLibrary: "" }, "the search result's title and journal, not Claude's copy");
  assert.equal(first.candidates[1].inLibrary, "todd2024another");
  assert.equal(first.candidates[2].checked, false, "a DOI no search returned is marked");

  answers.push({ action: "propose", message: "好的。", calls: [], type: "article-journal", reason: "A review.", fields: { title: TODD_TAMIR[0].title, authors: ["Todd, Andrew R.", "Tamir, Diana I."], year: "2024", "container-title": "Nature Reviews Psychology", doi: TODD_TAMIR[0].doi }, conflicts: [], checks: [] });
  const second = await runAgentTurn(conversation, `Candidate 1: “${TODD_TAMIR[0].title}” (Todd, Tamir, 2024), DOI ${TODD_TAMIR[0].doi}`, { env, ask });
  assert.deepEqual(calls.slice(1), [`lookup ${TODD_TAMIR[0].doi}`], "the pick's DOI is looked up before Claude is asked, and not again for the proposal");
  assert.match(prompts[2], /Candidates you offered:\n1\. Todd, Tamir \(2024\)\. Factors that amplify/);
  assert.equal(second.proposal.data.doi, TODD_TAMIR[0].doi);
  assert.equal(second.proposal.sources.title, "record");
  assert.deepEqual(second.candidates, []);
});

test("candidates need a title, and at most six are kept", () => {
  const evidence = newConversation().evidence;
  assert.deepEqual(normalizeCandidates([{ doi: "", title: " ", authors: "", year: "", container: "", note: "" }], evidence), []);
  assert.equal(normalizeCandidates(Array.from({ length: 9 }, (_, index) => ({ doi: `10.1/${index}`, title: `T${index}`, authors: "", year: "", container: "", note: "" })), evidence).length, 6);
  assert.deepEqual(normalizeCandidates(undefined, evidence), []);
});

test("with web search on, a call that runs out of turns is asked again without the web", async () => {
  const { env } = environment();
  env.search = async () => ({ ok: true, results: [] });
  const asked = [];
  const steps = [];
  const answers = [
    { action: "tools", message: "", calls: [{ name: "search_works", argument: "Rosseel lavaan 2012" }] },
    { action: "reply", message: "没找到，能给我标题里的一个词吗？", calls: [] }
  ];
  const ask = async (prompt, schema, options) => {
    asked.push(options.web);
    if (options.web) throw Object.assign(new Error("Claude Code stopped before it finished its answer (turn limit). Try again."), { code: "turn_limit" });
    assert.match(prompt, /you can't search the web/);
    assert.match(prompt, /Now reply with your JSON answer \(the StructuredOutput tool\)\. To use the tools listed above, put them in calls; don't call them directly\.$/);
    return answers.shift();
  };
  const result = await runAgentTurn(newConversation(), "Rosseel 2012", { env, ask, web: true, onStep: (step) => steps.push(`${step.name} ${step.status}`) });
  assert.deepEqual(asked, [true, false, false], "the web stays off for the rest of the message");
  assert.deepEqual(steps, ["web_search failed", "search_works running", "search_works done"]);
  assert.match(result.message, /没找到/);
  await assert.rejects(
    runAgentTurn(newConversation(), "Rosseel 2012", { env, web: true, ask: async () => { throw new Error("unknown model id"); } }),
    /unknown model id/,
    "other errors are not hidden"
  );
});

test("with web search on, the prompt still sends citations without an identifier to search_works first", () => {
  assert.match(agentPrompt([]), /For data, software or a web page, don't use search_works: ask for the DOI or the link\./);
  assert.match(agentPrompt([], { web: true }), /ask for the DOI or the link, or find it on the web\./);
  assert.match(agentPrompt([], { web: true }), /for a paper or book without an identifier, use search_works first, and search the web when it found nothing that fits; for data, software, web pages/);
});
