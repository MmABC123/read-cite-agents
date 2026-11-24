// Agent mode: the model works through the researcher's reference library the way a coding agent
// works through a repository. It gets the list of papers and tools to list, search, outline and
// read them, read the researcher's notes on a paper, read the AI search profiles, look up the
// library and its collections, and hand a paper to a reader (ask_paper); it decides itself what to
// look at, step by step, then answers. When the researcher names a collection, the model narrows
// to it with the tools (find_references takes a collection, search takes its citekeys). The plugin
// runs every tool, so the model never touches the disk.
//
// Working memory: the model keeps a plan, findings (each with its citation) and open questions
// with update_memory. Only the last RAW_STEPS steps' tool results are sent again in full; older
// ones are replaced by a stub, so the prompt stays bounded however much is read, and whatever the
// model needs later has to go into memory. The memory carries over to follow-up questions.
//
// A document is a reference: { id, kind: "paper", title, byline, path, body, source }, id its
// citekey, body its full text (page-marked Markdown), path its reference note; without a full
// text, body is "" and read_notes gives the abstract.
// Everything here is pure.

import { estimateTokens } from "../ai/usage.js";
import { QUOTE_RULE, quoteParam } from "../literature/paperChat.js";

export { estimateTokens };

// --- text --------------------------------------------------------------------------------------

const PAGE_MARKER = /<!-- page (\d+) -->/g;

// Page markers → [{ page, start }] (character offsets), in order; [] for text without markers.
export function pageStarts(body) {
  const starts = [];
  for (const match of String(body || "").matchAll(PAGE_MARKER)) starts.push({ page: Number(match[1]), start: match.index });
  return starts;
}

// The page an offset falls on (null without page markers).
export function pageAt(starts, offset) {
  let page = null;
  for (const start of starts) {
    if (start.start > offset) break;
    page = start.page;
  }
  return page;
}

// The 1-based line an offset falls on.
export function lineAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/gm;

// Markdown headings with their page (papers) and line: [{ level, heading, page, line }].
export function outline(body) {
  const text = String(body || "");
  const starts = pageStarts(text);
  return Array.from(text.matchAll(HEADING)).map((match) => ({
    level: match[1].length,
    heading: match[2].trim(),
    page: pageAt(starts, match.index),
    line: lineAt(text, match.index)
  }));
}

// Pages `from`–`to` (inclusive), page markers kept so they can be cited; null without markers.
export function readPages(body, from, to = from) {
  const text = String(body || "");
  const starts = pageStarts(text);
  if (starts.length === 0) return null;
  const first = starts.find((start) => start.page >= from);
  if (!first) return "";
  const after = starts.find((start) => start.page > to);
  return text.slice(first.start, after ? after.start : text.length).trim();
}

// Lines `from`–`to` (1-based, inclusive).
export function readLines(body, from, to) {
  return String(body || "").split("\n").slice(from - 1, to).join("\n");
}

// The section under the first heading containing `name` (any case), up to the next heading of the
// same or a higher level, starting with its page marker. A path ("Study 2 > Method") looks for each
// part inside the section before it. → { heading, page, text } or null.
export function readSection(body, name) {
  const text = String(body || "");
  const parts = String(name || "").split(">").map((part) => part.trim().toLowerCase()).filter(Boolean);
  if (parts.length === 0) return null;
  const headings = Array.from(text.matchAll(HEADING));
  // The headings inside the one at `index` (all of them for -1).
  const end = (index) => {
    if (index < 0) return headings.length;
    const next = headings.findIndex((match, i) => i > index && match[1].length <= headings[index][1].length);
    return next < 0 ? headings.length : next;
  };
  let index = -1;
  for (const part of parts) {
    const found = headings.findIndex((match, i) => i > index && i < end(index) && match[2].toLowerCase().includes(part));
    if (found < 0) return null;
    index = found;
  }
  const found = headings[index];
  const next = headings.slice(index + 1).find((match) => match[1].length <= found[1].length);
  const page = pageAt(pageStarts(text), found.index);
  const section = text.slice(found.index, next ? next.index : text.length).trim();
  return { heading: found[2].trim(), page, text: page !== null ? `<!-- page ${page} -->\n${section}` : section };
}

// Text cut to about `maxTokens`, at a line break when there is one near the end.
export function capTokens(text, maxTokens) {
  const value = String(text || "");
  if (estimateTokens(value) <= maxTokens) return { text: value, cut: false };
  let keep = Math.floor(value.length * (maxTokens / estimateTokens(value)));
  const lineBreak = value.lastIndexOf("\n", keep);
  if (lineBreak > keep * 0.8) keep = lineBreak;
  return { text: value.slice(0, keep), cut: true };
}

// "3", "3-5", "3–5" → { from, to }, or null.
export function parseRange(value) {
  const match = String(value ?? "").trim().match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
  if (!match) return null;
  const from = Number(match[1]);
  const to = match[2] ? Number(match[2]) : from;
  return to >= from ? { from, to } : null;
}

// --- search --------------------------------------------------------------------------------------

// Keyword search lives in textSearch.js (also used by the MCP server).
export { searchDocuments } from "./textSearch.js";

// --- the agent -----------------------------------------------------------------------------------

export const AGENT_STEPS = 24;
export const AGENT_READ_TOKENS = 12000;
// Steps whose tool results are sent again in full; older results are only stubs.
export const RAW_STEPS = 2;
// Past this, the model is asked to consolidate its memory.
export const MEMORY_TOKENS = 12000;
// Documents listed in the prompt; past this the model pages through list_documents.
export const LISTED_DOCUMENTS = 150;

export const AGENT_TOOLS = [
  {
    name: "update_memory",
    description: "Your working memory, kept across steps (and follow-up questions). Set the plan (replaces it: sub-questions as tasks with a status), add findings (one claim each, with its citation in the answer's format, e.g. \"Values were stable over two years [bardi2009, p. 5]\"), remove findings by id, add open questions, resolve questions by id. Tool results older than your last two steps are no longer shown: record what you need first.",
    parameters: {
      plan: { type: "array", items: { type: "object", properties: { task: { type: "string" }, status: { type: "string", enum: ["todo", "doing", "done", "blocked"] } } }, description: "The whole plan; replaces the current one." },
      add_findings: { type: "array", items: { type: "string" } },
      remove_findings: { type: "array", items: { type: "string" }, description: "Finding ids, e.g. F3." },
      add_questions: { type: "array", items: { type: "string" } },
      resolve_questions: { type: "array", items: { type: "string" }, description: "Question ids, e.g. Q2." }
    },
    required: []
  },
  {
    name: "find_references",
    description: "Search the reference library's metadata: words (in title, authors, journal, keywords, citekey), author, year range, journal, type, keyword, collection (a name or path; subcollections included). Returns citekey, authors, year, title, journal, collections, whether it has a full text, and which papers in the library it cites and is cited by. To work on one collection, get its papers here and pass their citekeys to search (ids).",
    parameters: {
      query: { type: "string" },
      author: { type: "string" },
      year_from: { type: "integer" },
      year_to: { type: "integer" },
      journal: { type: "string" },
      type: { type: "string", description: "e.g. article-journal, book, chapter, thesis, dataset." },
      keyword: { type: "string" },
      collection: { type: "string" },
      limit: { type: "integer", description: "Default 30, at most 100." }
    },
    required: []
  },
  {
    name: "read_profiles",
    description: "AI search profiles: search cards of what papers study and how (kind, research question, study designs, samples and countries, N, measures, theory, concepts, moderators and mediators tested), the questions each paper gives evidence on, the relations it tests, its main findings, a map of its sections with pages, topics it touches only in passing, the method issues it handles, and other and broader names for its concepts (older profiles have only the first part). Without ids: one line per paper that has a profile, those matching the query words first (any word counts; all profiles when there is no query), to choose which papers fit a question about topics, methods, samples or measures. With ids: those papers' whole profiles, whose section map and pages show where to read. A profile's findings are pointers: to say what a paper found, read it (search, read or ask_paper); never cite a profile.",
    parameters: {
      query: { type: "string", description: "Words to match in the profiles, e.g. \"longitudinal China PVQ\"." },
      ids: { type: "array", items: { type: "string" }, description: "Citekeys whose whole profiles to return." }
    },
    required: []
  },
  {
    name: "list_collections",
    description: "The researcher's collections (how they organized the reference library), as a tree with the number of references in each.",
    parameters: {},
    required: []
  },
  {
    name: "ask_paper",
    description: "Hand one paper to a reader that reads it whole, with the researcher's highlights and notes, and answers your question with page citations. Slower than read but thorough: use it to dig into one paper, e.g. its method and results on a point, instead of reading it in many parts. Several ask_paper calls in one step run in parallel.",
    parameters: {
      id: { type: "string", description: "The paper's citekey." },
      question: { type: "string", description: "A specific question about this paper." }
    },
    required: ["id", "question"]
  },
  {
    name: "list_documents",
    description: "List the documents (id, title, kind), optionally filtered by words in their id, title or authors. Use it when the list below is incomplete.",
    parameters: {
      filter: { type: "string", description: "Optional words to match." },
      offset: { type: "integer", description: "Skip this many results (100 are returned at a time)." }
    },
    required: []
  },
  {
    name: "search",
    description: "Search the text of the documents by keywords. terms: other names for the same thing, searched at once (a paragraph needs any one of them): use it to cover a concept's synonyms, abbreviations and translations in one call. query: words that must all be in the same paragraph (\"quoted phrases\" stay together), or /regex/. Matching ignores case, hyphens and spacing and finds other forms of a word (enhancement finds enhancing). Returns the documents with most hits first, how many paragraphs each term found, the best paragraphs (document id, page or line, which terms matched), and other names your AI search profiles use for what you searched.",
    parameters: {
      terms: { type: "array", items: { type: "string" }, description: "Alternatives, e.g. [\"better-than-average\", \"above-average effect\", \"self-enhancement\", \"优于平均\"]." },
      query: { type: "string", description: "Words that must all occur, \"a phrase\", or /regex/." },
      ids: { type: "array", items: { type: "string" }, description: "Optional: search only these documents." },
      limit: { type: "integer", description: "Maximum paragraphs returned (default 20, at most 50)." }
    },
    required: []
  },
  {
    name: "outline",
    description: "A document's headings, with the page (papers) or line each starts on. Use it to decide what to read.",
    parameters: { id: { type: "string" } },
    required: ["id"]
  },
  {
    name: "read",
    description: "Read part of a document: pages (\"4\" or \"4-6\", papers), lines (\"120-180\"), or a section (a heading or part of one, e.g. \"Method\": the first heading that matches; for one inside another, give the path, e.g. \"Study 2 > Method\"). Long reads are cut; read in parts. With none of these, reads from the start.",
    parameters: {
      id: { type: "string" },
      pages: { type: "string" },
      lines: { type: "string" },
      section: { type: "string" }
    },
    required: ["id"]
  },
  {
    name: "read_notes",
    description: "A paper's abstract and the researcher's own highlights, comments and notes on it (papers only). These are the researcher's, not the paper's findings.",
    parameters: { id: { type: "string", description: "The paper's citekey." } },
    required: ["id"]
  }
];

// The response the model returns at each step.
export const AGENT_SCHEMA = {
  type: "object",
  properties: {
    type: { type: "string", enum: ["answer", "tool_calls"] },
    content: { type: "string" },
    calls: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string", enum: AGENT_TOOLS.map((tool) => tool.name) },
          arguments: { type: "object" }
        },
        required: ["name", "arguments"],
        additionalProperties: false
      }
    }
  },
  required: ["type"],
  additionalProperties: false
};

export function listingLine(document) {
  return `- ${document.id}: ${[document.byline, document.title].filter(Boolean).join(" · ")} (${document.source}${document.profile ? ", profile" : ""}${document.pages ? `, ${document.pages} pages` : ""}, ~${document.tokens} tokens)`;
}

// One step's prompt. transcript: the
// work so far, [{ role: "assistant", content, calls } | { role: "tool", name, arguments, result }].
// `final`: no more tools, answer now.
// How to search, in the prompt: the terms to plan, broad then narrow, and not concluding too early.
export function searchRule(documents) {
  const chinese = documents.filter((document) => /\p{Script=Han}/u.test(`${document.title} ${document.id}`)).length;
  return [
    "How to search: before the first search, write in your plan the question's key concepts, each with 3 to 6 search terms: the usual term, synonyms and related constructs, abbreviations, the names of common measures, and the English terms for a question asked in another language" + (chinese ? `, plus Chinese terms (${chinese} documents are in Chinese)` : "") + ".",
    "Search broad first: one search with all of a concept's terms as terms, over all documents; the documents with most hits are the candidates. Then narrow: search inside them (ids) and read the best passages.",
    "Each search result tells you how many paragraphs each term found: drop terms that find nothing; a term that finds far more than the others may mean something else in this field (self-enhancement is also a Schwartz value): check its hits, or pair it with another word in a query. Try the other names the result suggests from the AI search profiles when they fit.",
    "Don't conclude that the documents don't discuss something until several different terms have found nothing; then say which terms you searched. The terms you have searched are listed below; don't repeat them.",
    "Before saying a paper doesn't state, define or specify something (what kind of stability, which measure, how a variable was coded), search that paper (ids) for the names of the possible answers, not only its own wording (for a kind of stability: rank-order, mean-level, ipsative, test-retest), and read where papers define their terms: the introduction, the method and the table notes. A term the paper uses in its results is often defined earlier. If it still isn't there, say which terms you searched in it."
  ].join(" ");
}

export function buildAgentPrompt({ documents, history = [], question, transcript = [], memory = emptyMemory(), readBudgetLeft, final = false, web = false, webRule = "", searched = [] }) {
  const profiles = documents.filter((document) => document.profile).length;
  const listed = documents.slice(0, LISTED_DOCUMENTS);
  const rules = [
    `You are a research assistant answering the researcher's question from the papers in their reference library (${documents.length} papers). Work like a coding agent in a repository: look things up, read what matters, then answer. Reply in the language of the question.`,
    "Start by setting a plan with update_memory (the sub-questions to answer), unless the question is simple. Then use the tools: find_references and list_collections to see what the library holds, search to find where a topic is discussed, outline to see a document's structure, read for the relevant pages, lines or section, ask_paper to have one paper read whole for a specific question, read_notes for the researcher's highlights and notes. When the researcher names a collection (or an author, a period…), narrow to it: find_references with collection lists its papers, whose citekeys search takes as ids. Request several tools at once when they are independent. Don't read whole documents when a section or ask_paper will do, and don't read the same part twice. For a question that needs no documents (a greeting, a general question), just answer.",
    `Keep your working memory up to date with update_memory as you go: findings (one claim each, with its citation as in the answer), open questions, and the plan's progress. Tool results are shown in full only for your last ${RAW_STEPS} steps; older ones are gone, so record what you need before moving on.${estimateTokens(renderMemory(memory)) > MEMORY_TOKENS ? " Your memory is getting long: merge or remove findings you no longer need." : ""}`,
    searchRule(documents),
    documents.some((document) => document.cites?.length) ? "find_references and read_profiles show which papers in the library each paper cites and is cited by: follow these links to trace where an idea comes from, who built on a study, or how papers relate." : "",
    profiles ? `${profiles} papers have an AI search profile, a search card of what they study and how, the questions they answer and what they mention in passing: read_profiles helps choose the papers (and pages) to read, for a question about a topic as well as about a method, sample or measure. Profiles are pointers, not sources, and papers without one can still be relevant: answer from reading the papers.` : "",
    `What you read is limited: about ${readBudgetLeft} more tokens of reading are left for this question. Each tool result says how much is left.`,
    `Answer only from what the tools returned. After each claim, cite its source in square brackets: a paper as [citekey, p. N, \"quote\"] (N from the \"<!-- page N -->\" marker above the passage; a paper without page markers as [citekey, \"quote\"]); several as [citekey, p. 4, \"quote\"; other citekey, p. 9, \"quote\"]. ${QUOTE_RULE} ask_paper's answers come with such quotes: keep them. Leave the quote out only when you don't have the passage's own words. If you did not find something, say so and where you looked. Keep each source's claims attributed to it, and label general background as not from the documents.`,
    web ? `${webRule} Search the web yourself (it is not one of the tools listed below); put what you found, with its links, in content.` : "",
    final
      ? "You have no more tool steps. Answer now with type=answer, from your working memory and the latest results, and say what you could not check."
      : "Return type=tool_calls with calls (and, optionally, one line on what you are doing in content), or type=answer with the full answer in content."
  ].filter(Boolean);
  const tools = AGENT_TOOLS.map(({ name, description, parameters, required }) => ({ name, description, parameters, required }));
  const parts = [
    rules.join("\n"),
    `## Documents\n${listed.map(listingLine).join("\n")}${documents.length > listed.length ? `\n- … ${documents.length - listed.length} more: use list_documents.` : ""}`,
    final ? "" : `## Tools (request them in calls)\n${JSON.stringify(tools, null, 2)}`,
    history.length ? `## Conversation so far\n${history.map((message) => `${message.role === "user" ? "Researcher" : "You"}: ${message.content}`).join("\n\n")}` : "",
    `## Question\n${question}`,
    `## Your working memory\n${renderMemory(memory) || "(empty)"}`,
    searched.length ? `## Searched so far\n${searched.map((line) => `- ${line}`).join("\n")}` : "",
    transcript.length ? `## Your work so far\n${renderTranscript(transcript)}` : "",
    // Last, where Claude decides: without it, it often calls "search" itself, which the CLI refuses.
    `Now reply with your JSON answer (the StructuredOutput tool, the only tool you can call).${final ? "" : " To use the tools listed above, put them in its calls; don't call them directly."}`
  ];
  return parts.filter(Boolean).join("\n\n");
}

// The steps so far: the last RAW_STEPS steps' tool results in full, older ones as stubs.
export function renderTranscript(transcript) {
  const lastStep = Math.max(0, ...transcript.map((entry) => entry.step || 0));
  return transcript.map((entry) => {
    if (entry.role !== "tool") return `You${entry.content ? `: ${entry.content}` : ""}${entry.calls?.length ? ` [called ${entry.calls.map((call) => call.name).join(", ")}]` : ""}`;
    const result = typeof entry.result === "string" ? entry.result : JSON.stringify(entry.result, null, 2);
    const shown = (entry.step || 0) > lastStep - RAW_STEPS || entry.name === "update_memory";
    return `Tool ${entry.name} ${JSON.stringify(entry.arguments)} →\n${shown ? result : `[result no longer shown: ~${estimateTokens(result)} tokens, read at step ${entry.step}; see your working memory]`}`;
  }).join("\n\n");
}

// A search's terms or query, as shown in the steps and the searched list.
export function searchLabel(args = {}) {
  const terms = Array.isArray(args.terms) ? args.terms.filter(Boolean) : [];
  return terms.length ? terms.map((term) => `“${term}”`).join(" / ") : `“${args.query || ""}”`;
}

// A short line for the steps list: what a call did.
export function describeCall(call) {
  const args = call.arguments || {};
  switch (call.name) {
    case "update_memory": return "Updated working memory";
    case "find_references": return `Looked up references${[args.query, args.author, args.collection, args.keyword].filter(Boolean).length ? ` “${[args.query, args.author, args.collection, args.keyword].filter(Boolean).join(" · ")}”` : ""}`;
    case "list_collections": return "Listed collections";
    case "ask_paper": return `Asked ${args.id}: “${args.question}”`;
    case "list_documents": return `Listed documents${args.filter ? ` matching “${args.filter}”` : ""}`;
    case "search": return `Searched ${searchLabel(args)}${args.ids?.length ? ` in ${args.ids.join(", ")}` : ""}`;
    case "outline": return `Outline of ${args.id}`;
    case "read": return `Read ${args.id}${args.pages ? `, pp. ${args.pages}` : args.lines ? `, lines ${args.lines}` : args.section ? `, “${args.section}”` : ""}`;
    case "read_notes": return `Notes on ${args.id}`;
    case "read_profiles": return args.ids?.length ? `Read the profiles of ${args.ids.join(", ")}` : `Looked through AI search profiles${args.query ? ` for “${args.query}”` : ""}`;
    default: return call.name;
  }
}

// --- working memory -----------------------------------------------------------------------------

export function emptyMemory() {
  return { plan: [], findings: [], questions: [], next: { finding: 1, question: 1 } };
}

const STATUSES = new Set(["todo", "doing", "done", "blocked"]);
const strings = (value) => (Array.isArray(value) ? value : value ? [value] : []).map((item) => String(item).trim()).filter(Boolean);

// update_memory's arguments applied to `memory` → { memory (a new object), summary }.
export function updateMemory(memory, args = {}) {
  const next = {
    plan: memory.plan.map((task) => ({ ...task })),
    findings: memory.findings.map((finding) => ({ ...finding })),
    questions: memory.questions.map((question) => ({ ...question })),
    next: { ...memory.next }
  };
  const changes = [];
  if (Array.isArray(args.plan)) {
    next.plan = args.plan
      .map((task) => ({ task: String(task?.task ?? task ?? "").trim(), status: STATUSES.has(task?.status) ? task.status : "todo" }))
      .filter((task) => task.task);
    changes.push(`plan: ${next.plan.filter((task) => task.status === "done").length}/${next.plan.length} done`);
  }
  const removed = new Set(strings(args.remove_findings).map((id) => id.toUpperCase()));
  if (removed.size) {
    next.findings = next.findings.filter((finding) => !removed.has(finding.id));
    changes.push(`−${removed.size} findings`);
  }
  const findings = strings(args.add_findings);
  for (const text of findings) next.findings.push({ id: `F${next.next.finding++}`, text });
  if (findings.length) changes.push(`+${findings.length} findings`);
  const resolved = new Set(strings(args.resolve_questions).map((id) => id.toUpperCase()));
  if (resolved.size) {
    next.questions = next.questions.filter((question) => !resolved.has(question.id));
    changes.push(`${resolved.size} questions resolved`);
  }
  const questions = strings(args.add_questions);
  for (const text of questions) next.questions.push({ id: `Q${next.next.question++}`, text });
  if (questions.length) changes.push(`+${questions.length} questions`);
  return { memory: next, summary: changes.join(", ") || "no change" };
}

const PLAN_MARK = { todo: "[ ]", doing: "[~]", done: "[x]", blocked: "[!]" };

// The memory as text, for the prompt and the research notes.
export function renderMemory(memory) {
  const parts = [];
  if (memory.plan.length) parts.push(`Plan:\n${memory.plan.map((task) => `- ${PLAN_MARK[task.status]} ${task.task}`).join("\n")}`);
  if (memory.findings.length) parts.push(`Findings:\n${memory.findings.map((finding) => `- ${finding.id}: ${finding.text}`).join("\n")}`);
  if (memory.questions.length) parts.push(`Open questions:\n${memory.questions.map((question) => `- ${question.id}: ${question.text}`).join("\n")}`);
  return parts.join("\n\n");
}

// --- the reference library -----------------------------------------------------------------------

// Does a membership path ("Values/Measurement") fall under `wanted`, a path or a name (any case)?
// A name matches any collection of that name, and its subcollections.
export function inCollection(membership, wanted) {
  const path = String(membership).toLowerCase();
  const target = String(wanted || "").trim().toLowerCase().replace(/\/+$/, "");
  if (!target) return true;
  return path === target || path.startsWith(`${target}/`) || path.split("/").includes(target);
}

// References matching find_references' criteria. entries: [{ citekey, title, authors, year,
// container, type, keywords, collections }].
export function filterReferences(entries, criteria = {}) {
  const words = String(criteria.query || "").toLowerCase().split(/\s+/).filter(Boolean);
  const has = (value, wanted) => !wanted || String(value || "").toLowerCase().includes(String(wanted).toLowerCase());
  return entries.filter((entry) => {
    const haystack = [entry.citekey, entry.title, entry.authors.join(" "), entry.container, (entry.keywords || []).join(" ")].join(" ").toLowerCase();
    return words.every((word) => haystack.includes(word))
      && has(entry.authors.join("; "), criteria.author)
      && has(entry.container, criteria.journal)
      && (!criteria.type || entry.type === criteria.type)
      && (!criteria.keyword || (entry.keywords || []).some((keyword) => has(keyword, criteria.keyword)))
      && (!criteria.collection || entry.collections.some((membership) => inCollection(membership, criteria.collection)))
      && (!criteria.year_from || (entry.year && entry.year >= Number(criteria.year_from)))
      && (!criteria.year_to || (entry.year && entry.year <= Number(criteria.year_to)));
  });
}

// The collection tree as indented lines. collections: [{ id, name, parent, order }];
// count(path) → references in it (with subcollections).
export function renderCollectionTree(collections, count) {
  const lines = [];
  const walk = (parentId, depth, prefix) => {
    const children = collections
      .filter((collection) => (collection.parent || null) === parentId)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
    for (const collection of children) {
      const path = prefix ? `${prefix}/${collection.name}` : collection.name;
      lines.push(`${"  ".repeat(depth)}${collection.name} (${count(path)})`);
      walk(collection.id, depth + 1, path);
    }
  };
  walk(null, 0, "");
  return lines.join("\n") || "(no collections)";
}

// ask_paper's answer cites "[p. 4, \"quote\"]"; the agent needs "[citekey, p. 4, \"quote\"]".
export function qualifyPageCitations(text, citekey) {
  return String(text || "").replace(/\[(pp?\.\s*[^[\]]+)\](?!\()/g, (match, inner) =>
    `[${inner.split(/\s*;\s*/).map((part) => `${citekey}, ${/^pp?\./.test(part) ? part : `p. ${part}`}`).join("; ")}]`);
}

// The question ask_paper hands to the single-paper reader (as "Ask this paper" would get it).
export function askPaperQuestion(question) {
  return `A research assistant working on a larger question asks about this paper:\n\n${question}\n\nAnswer from the paper, with a page citation after each claim. Be specific (methods, samples, numbers) and brief. If the paper doesn't address it, say so in one line.`;
}

// --- citations in answers ------------------------------------------------------------------------

export const CITE_LINK = "obsidian://rca-cite";

// "citekey, p. 4, \"quote\"; other" → [whole, id, "p." | "pp.", first, last, quote] per cite (null for a
// part that isn't a citation). Semicolons inside a quote don't split it.
function splitCitation(inner) {
  return (inner.match(/(?:"[^"]*"|“[^”]*”|[^;])+/g) || []).map((raw) => {
    const part = raw.trim();
    const quoted = part.match(/,\s*(?:"([^"]*)"|“([^”]*)”)$/);
    const head = quoted ? part.slice(0, quoted.index) : part;
    const cite = head.match(/^(.+?)(?:,\s*(pp?\.)\s*(\d+)(?:\s*[-–]\s*(\d+))?)?$/);
    if (!cite || /["“”]/.test(cite[1])) return null;
    const quote = quoted ? (quoted[1] ?? quoted[2]).trim() : "";
    return [...cite, quote];
  });
}

// "[sagiv2022, p. 12, \"quote\"]", "[sagiv2022, pp. 3–4; Lecture notes]", "[sagiv2022]" → links
// (opening the paper at the page, or the note, and finding the quote there). The quote isn't shown.
// Only known ids are linked; any other bracket is left alone.
export function linkCitations(markdown, ids) {
  const known = new Set(ids);
  return String(markdown || "").replace(/\[([^[\]]+)\](?![(\]])/g, (match, inner, offset, whole) => {
    if (whole[offset - 1] === "[") return match;
    const parts = splitCitation(inner);
    if (parts.some((cite) => !cite || !known.has(cite[1].trim()))) return match;
    const links = parts.map(([, id, , first, last, quote]) => {
      const key = id.trim();
      const label = first ? `${key}, ${last ? `pp. ${first}–${last}` : `p. ${first}`}` : key;
      return `[${label}](${CITE_LINK}?id=${encodeURIComponent(key)}${first ? `&page=${first}` : ""}${quoteParam(quote)})`;
    });
    return `(${links.join("; ")})`;
  });
}

// The ids an answer cites, in order of first citation.
export function citedIds(markdown, ids) {
  const known = new Set(ids);
  const found = [];
  for (const [, inner] of String(markdown || "").matchAll(/\[([^[\]]+)\]/g)) {
    for (const cite of splitCitation(inner)) {
      const id = cite?.[1].trim();
      if (id && known.has(id) && !found.includes(id)) found.push(id);
    }
  }
  return found;
}

// --- research notes ------------------------------------------------------------------------------

// Citations for a saved note: a paper's open its PDF at the page (obsidian://rca-pdf, which
// the plugin handles), a note's link to the note. sources: [{ id, kind, path }].
export function linkCitationsForNote(markdown, sources) {
  const byId = new Map(sources.map((source) => [source.id, source]));
  return String(markdown || "").replace(/\[([^[\]]+)\](?![(\]])/g, (match, inner, offset, whole) => {
    if (whole[offset - 1] === "[") return match;
    const parts = splitCitation(inner);
    if (parts.some((cite) => !cite || !byId.has(cite[1].trim()))) return match;
    return `(${parts.map(([, id, , first, last, quote]) => {
      const source = byId.get(id.trim());
      const label = first ? `${source.id}, ${last ? `pp. ${first}–${last}` : `p. ${first}`}` : source.id;
      return source.kind === "paper"
        ? `[${label}](obsidian://rca-pdf?key=${encodeURIComponent(source.id)}${first ? `&page=${first}` : ""}${quoteParam(quote)})`
        : `[[${source.path.replace(/\.md$/, "")}|${label}]]`;
    }).join("; ")})`;
  });
}

// A question, its answer and the agent's working memory → a note for ReadCiteAgents/Chats.
export function renderResearchNote({ question, answer, memory, steps = [], sources = [], date = new Date() }) {
  const stamp = date.toISOString().slice(0, 16).replace("T", " ");
  const link = (text) => linkCitationsForNote(text, sources);
  const lines = [
    "---",
    `date: "${stamp}"`,
    "---",
    `# ${question.split("\n")[0].slice(0, 120)}`,
    "",
    question.includes("\n") ? `${question}\n` : "",
    "## Answer",
    "",
    link(answer),
    ""
  ];
  if (memory.plan.length) lines.push("## Plan", "", ...memory.plan.map((task) => `- ${PLAN_MARK[task.status]} ${task.task}`), "");
  if (memory.findings.length) lines.push("## Findings", "", ...memory.findings.map((finding) => `- ${link(finding.text)}`), "");
  if (memory.questions.length) lines.push("## Open questions", "", ...memory.questions.map((question) => `- ${question.text}`), "");
  if (sources.length) {
    lines.push("## Sources", "", ...sources.map((source) => source.kind === "paper"
      ? `- [[${source.path.replace(/\.md$/, "")}|${source.id}]] ${[source.byline, source.title].filter(Boolean).join(" · ")}`
      : `- [[${source.path.replace(/\.md$/, "")}]]`), "");
  }
  if (steps.length) lines.push("## Research steps", "", ...steps.map((step) => `- ${step.text}${step.detail ? ` · ${step.detail}` : ""}`), "");
  return `${lines.filter((line, index) => line !== "" || lines[index - 1] !== "").join("\n").trim()}\n`;
}
