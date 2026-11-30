import { KNOWLEDGE_WEB_RULE, parseStructuredOutput, runAiCli } from "../ai/cli.js";
import { usageMeter } from "../ai/usage.js";
import { authorDisplayName } from "../literature/entries.js";
import { ABSTRACT_HEADING, readSection } from "../literature/itemNote.js";
import { fulltextBody } from "../literature/paperChat.js";
import { MIN_QUOTE_CHARS, quoteWords } from "../literature/pdfSearch.js";
import { checkQuote, quoteIndex } from "../literature/quoteCheck.js";
import { hasProfile, profileForAgent, profileScreeningText } from "../literature/searchProfile.js";
import { throwIfAborted } from "../util.js";
import { citedIds, emptyMemory, splitCitation } from "./researchAgent.js";
import { searchDocuments } from "./textSearch.js";

// The Agent: a research question answered from the whole library by a fixed pipeline built to miss
// as little as it can, since a paper never found is never read, whatever words it uses.
//
//   1. screen   the main model reads every reference (title, abstract, collections, and the
//               AI search profile's questions it answers and what it mentions in passing) and picks
//               every paper that could bear on the question, by meaning; SCREEN_RUNS times at once,
//               taking all the papers any run picked. It also names the question's concepts, each
//               with the terms papers would use.
//   2. net      those terms are searched in every full text; papers with many hits that screening
//               left out are added (NET_LIMIT at most).
//   3. read     the fast model reads each candidate's full text whole
//               for the question, READ_CONCURRENCY at a time: how relevant it is (core, related or
//               none) and the passages that bear on it, each with its page and a quote. Quotes not
//               in the paper are dropped.
//   4. answer   the main model answers from those passages (core papers first) and the abstracts
//               of candidates without a full text, citing [citekey, p. N, "quote"].
//
// In a prototype on two questions (2026-11-24) this found all the core papers and about half the
// related ones, where the earlier step-by-step agent, which searched once and read four papers,
// found under half the core ones.

export const SCREEN_RUNS = 2;
export const NET_LIMIT = 10;
export const NET_MIN_HITS = 3;
export const READ_LIMIT = 40;
export const READ_CONCURRENCY = 6;
export const READ_CHARS = 300000;
export const ABSTRACT_CHARS = 1500;
const ABSTRACT_ONLY_LIMIT = 20;
const HISTORY_MESSAGES = 6;

export const SCREEN_SCHEMA = {
  type: "object",
  properties: {
    standalone: { type: "string" },
    concepts: {
      type: "array",
      items: { type: "object", properties: { name: { type: "string" }, terms: { type: "array", items: { type: "string" } } }, required: ["name", "terms"], additionalProperties: false }
    },
    papers: {
      type: "array",
      items: { type: "object", properties: { id: { type: "string" }, why: { type: "string" } }, required: ["id", "why"], additionalProperties: false }
    }
  },
  required: ["standalone", "concepts", "papers"],
  additionalProperties: false
};

export const READ_SCHEMA = {
  type: "object",
  properties: {
    relevance: { type: "string", enum: ["core", "related", "none"] },
    passages: {
      type: "array",
      items: {
        type: "object",
        properties: { page: { type: ["integer", "null"] }, quote: { type: "string" }, point: { type: "string" } },
        required: ["page", "quote", "point"],
        additionalProperties: false
      }
    }
  },
  required: ["relevance", "passages"],
  additionalProperties: false
};

// Every reference as the pipeline reads it.
export async function libraryDocuments(plugin) {
  const { app, references } = plugin;
  const documents = [];
  for (const entry of references.entries()) {
    const raw = entry.fulltext ? await app.vault.cachedRead(entry.fulltext) : "";
    const note = await app.vault.cachedRead(entry.file);
    const names = (entry.authors || []).map((name) => authorDisplayName(name));
    const properties = app.metadataCache.getFileCache(entry.file)?.frontmatter;
    documents.push({
      id: entry.citekey,
      kind: "paper",
      title: entry.title || "",
      byline: [names.length > 2 ? `${names[0]} et al.` : names.join(" & "), entry.year].filter(Boolean).join(" "),
      container: entry.container || "",
      path: entry.file.path,
      collections: entry.collections || [],
      raw,
      body: fulltextBody(raw),
      abstract: readSection(note, ABSTRACT_HEADING).trim(),
      profile: hasProfile(properties) ? profileForAgent(note) : ""
    });
  }
  return documents;
}

const oneLine = (text) => String(text || "").replace(/\s+/g, " ").trim();
const heading = (document) => [document.id, document.byline, document.title].filter(Boolean).join(" · ");

// A reference in the screening list: what it is, its abstract and what its profile says it answers.
export function catalogEntry(document) {
  const abstract = oneLine(document.abstract);
  const status = document.body ? "full text" : abstract ? "abstract only" : "metadata only";
  const card = profileScreeningText(document.profile);
  return [
    `- ${heading(document)}${document.container ? ` · ${document.container}` : ""} [${status}]${document.collections.length ? ` [collections: ${document.collections.join(", ")}]` : ""}`,
    abstract ? `  Abstract: ${abstract.length > ABSTRACT_CHARS ? `${abstract.slice(0, ABSTRACT_CHARS)}…` : abstract}` : "",
    card ? card.split("\n").map((line) => `  ${line}`).join("\n") : ""
  ].filter(Boolean).join("\n");
}

const conversation = (history) => history.length
  ? `## Conversation so far\n${history.slice(-HISTORY_MESSAGES).map((message) => `${message.role === "user" ? "Researcher" : "Assistant"}: ${message.content.length > 3000 ? `${message.content.slice(0, 3000)}…` : message.content}`).join("\n\n")}`
  : "";

// The library comes first, so a follow-up question in the same conversation can reuse the cached
// start of the prompt.
export function buildScreenPrompt({ documents, question, history = [] }) {
  const chinese = documents.some((document) => /\p{Script=Han}/u.test(document.title));
  return [
    `You screen a researcher's reference library (${documents.length} references, listed below) for their question. Recall matters more than precision: a paper left out here is never read.`,
    `## Library\n${documents.map(catalogEntry).join("\n")}`,
    conversation(history),
    `## Question\n${question}`,
    [
      "Return:",
      "standalone: the question restated so it stands alone (fill in what it refers to from the conversation), in its own language.",
      `concepts: the question's key concepts, each with 4 to 10 search terms as papers would write them: the usual term, synonyms, related constructs and theories, measures, and English terms for a question in another language${chinese ? ", plus Chinese terms, since some papers are Chinese" : ""}.`,
      "papers: EVERY paper that could hold anything on the question, judged by meaning, not shared words: it studies the topic under another name or a related construct, has a finding, test, section or discussion that bears on it (the Answers and In passing lines say what each paper speaks to), or is background the answer needs. When the question names a collection, author or period, include the papers that fit it. When in doubt, include it. why = a few words. For a question that needs no papers (a greeting, a general question), papers = []."
    ].join("\n")
  ].filter(Boolean).join("\n\n");
}

// The screening runs' papers, those picked by more runs first, and their concepts (each concept's
// terms from every run, once).
export function mergeScreens(screens, knownIds) {
  const known = new Set(knownIds);
  const votes = new Map();
  const why = new Map();
  for (const screen of screens) {
    for (const paper of screen?.papers || []) {
      const id = String(paper?.id || "").trim();
      if (!known.has(id)) continue;
      votes.set(id, (votes.get(id) || 0) + 1);
      if (!why.has(id) && paper.why) why.set(id, String(paper.why));
    }
  }
  const concepts = new Map();
  for (const screen of screens) {
    for (const concept of screen?.concepts || []) {
      const name = String(concept?.name || "").trim().toLowerCase();
      if (!name) continue;
      const terms = concepts.get(name) || new Set();
      for (const term of concept.terms || []) if (String(term).trim()) terms.add(String(term).trim());
      concepts.set(name, terms);
    }
  }
  const order = [...votes.keys()];
  const picked = order.sort((a, b) => votes.get(b) - votes.get(a) || order.indexOf(a) - order.indexOf(b));
  return {
    picked,
    why,
    concepts: [...concepts.entries()].map(([name, terms]) => ({ name, terms: [...terms] })).filter((concept) => concept.terms.length),
    standalone: screens.map((screen) => String(screen?.standalone || "").trim()).find(Boolean) || ""
  };
}

// Papers screening left out whose full texts have many hits on the concepts' terms, most hits first.
export function safetyNet(documents, concepts, picked, { limit = NET_LIMIT, minHits = NET_MIN_HITS } = {}) {
  const texts = documents.filter((document) => document.body).map((document) => ({ id: document.id, body: document.body }));
  const hits = new Map();
  for (const concept of concepts) {
    const found = searchDocuments(texts, "", { terms: concept.terms, limit: 1 });
    for (const [id, count] of Object.entries(found.perDocument)) hits.set(id, (hits.get(id) || 0) + count);
  }
  const chosen = new Set(picked);
  return [...hits.entries()].filter(([id, count]) => !chosen.has(id) && count >= minHits).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
}

export function buildReadPrompt({ document, question }) {
  const body = document.body.length > READ_CHARS ? `${document.body.slice(0, READ_CHARS)}\n\n[… the rest of the paper was cut for length …]` : document.body;
  return [
    "You read one paper from a researcher's library for their question, and pull out every passage that bears on it.",
    "Count a passage when it addresses the question's ideas in ANY wording: other terms, related constructs, measures, findings, tests, theory or discussion. Read the whole paper: introduction, method, results, discussion, notes, appendix.",
    "relevance: core = the paper studies or argues the question's topic directly, with its own data, analysis or main argument; related = it bears on the question in a section, a test, a substantial discussion or cited evidence that an answer should mention; none = nothing, or only a passing word that adds nothing to an answer.",
    "passages: for each, page = the number in the nearest \"<!-- page N -->\" marker above it (null if none); quote = 5 to 12 consecutive words copied exactly from it, in its own language, with no ellipsis and no brackets, semicolons or double quotes inside; point = one sentence on what it says about the question, specific (who, what, which direction). The most informative first: at most 10 for a core paper, 5 for a related one, none when relevance is none.",
    `## Question\n${question}`,
    `## Paper: ${heading(document)}\n\n${body}`
  ].join("\n\n");
}

// The reader's passages whose quotes are in the paper, at the page the quote is on.
// The longest run of the quote's words that is in the paper word for word (letters and digits
// compared, as the quote check does), as the quote wrote it; "" when no run is at least half the
// quote and MIN_QUOTE_CHARS long. Han characters count as words.
export function verbatimRun(index, quote) {
  const tokens = [...String(quote || "").matchAll(/\p{Script=Han}|[^\s\p{Script=Han}]+/gu)]
    .map((match) => ({ start: match.index, end: match.index + match[0].length, letters: match[0].normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") }))
    .filter((token) => token.letters);
  const whole = tokens.reduce((sum, token) => sum + token.letters.length, 0);
  const minimum = Math.max(Math.min(MIN_QUOTE_CHARS, whole), Math.ceil(whole / 2));
  for (let size = tokens.length; size > 0; size -= 1) {
    for (let start = 0; start + size <= tokens.length; start += 1) {
      const run = tokens.slice(start, start + size);
      const needle = run.map((token) => token.letters).join("");
      if (needle.length >= minimum && index.letters.includes(needle)) {
        return quote.slice(run[0].start, run.at(-1).end).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
      }
    }
  }
  return "";
}

export function checkedPassages(document, passages) {
  const index = quoteIndex(document.raw || document.body);
  const kept = [];
  for (const passage of passages || []) {
    // Double quotes, semicolons and brackets would break the citation; the check reads letters only.
    const quote = oneLine(passage?.quote).replace(/["“”]/g, "'").replace(/[;[\]]/g, ",");
    const point = oneLine(passage?.point);
    if (!quote || !point) continue;
    const page = Number.isInteger(passage.page) ? passage.page : null;
    const check = checkQuote(index, quote, page, page);
    if (!check || check.status === "missing") continue;
    // The check lets a changed word pass; the citation keeps only the paper's own words.
    const exact = verbatimRun(index, quote);
    if (!exact) continue;
    kept.push({ page: check.status === "moved" ? check.page : page, quote: exact, point });
  }
  return kept;
}

// After the answer: each quote in it must be the paper's own words. The model sometimes rewords one
// it was given; that one is replaced by the closest passage read from the same paper (those were
// checked against it), or, with none close enough, the citation keeps its page and loses the quote.
// `read` is [{ document, passages }]. → { answer, corrected, dropped }.
export const QUOTE_MATCH_SHARE = 0.6;
export function repairQuotes(answer, read) {
  const papers = new Map(read.map((paper) => [paper.document.id, paper]));
  const indexes = new Map();
  const letters = (quote) => quoteWords(quote).join("").toLowerCase();
  const verbatim = (paper, quote) => {
    if (!indexes.has(paper.document.id)) indexes.set(paper.document.id, quoteIndex(paper.document.raw || paper.document.body || ""));
    const needle = letters(quote);
    return Boolean(needle) && indexes.get(paper.document.id).letters.includes(needle);
  };
  const closest = (passages, quote, page) => {
    const words = new Set(quoteWords(quote).map((word) => word.toLowerCase()));
    let best = null;
    for (const passage of passages) {
      const theirs = new Set(quoteWords(passage.quote).map((word) => word.toLowerCase()));
      const share = [...words].filter((word) => theirs.has(word)).length / (words.size || 1);
      const score = share + (passage.page === page ? 0.01 : 0);
      if (share >= QUOTE_MATCH_SHARE && (!best || score > best.score)) best = { passage, score };
    }
    return best?.passage || null;
  };
  let corrected = 0;
  let dropped = 0;
  const text = String(answer || "").replace(/\[([^[\]]+)\](?![(\]])/g, (match, inner) => {
    const parts = splitCitation(inner);
    if (!parts.length || parts.some((cite) => !cite) || !parts.some(([, id, , , , quote]) => quote && papers.has(id.trim()))) return match;
    const rebuilt = parts.map(([, rawId, pages, first, last, quote]) => {
      const id = rawId.trim();
      const where = first ? `, ${pages} ${first}${last ? `–${last}` : ""}` : "";
      const paper = papers.get(id);
      if (!quote || !paper || verbatim(paper, quote)) return `${id}${where}${quote ? `, "${quote}"` : ""}`;
      const passage = closest(paper.passages, quote, Number(first) || null);
      if (passage) {
        corrected += 1;
        return citation(id, passage).slice(1, -1);
      }
      const part = verbatimRun(indexes.get(id), quote);
      if (part) {
        corrected += 1;
        return `${id}${where}, "${part}"`;
      }
      dropped += 1;
      return `${id}${where}`;
    });
    return `[${rebuilt.join("; ")}]`;
  });
  return { answer: text, corrected, dropped };
}

// A citation the answer can copy: [citekey, p. N, "quote"].
export function citation(id, passage) {
  return `[${id}${passage.page ? `, p. ${passage.page}` : ""}, "${passage.quote}"]`;
}

export function buildAnswerPrompt({ question, history = [], read, abstracts, web = false, left = 0 }) {
  const evidence = (relevance) => read.filter((paper) => paper.relevance === relevance).map((paper) =>
    `### ${heading(paper.document)} (${relevance})\n${paper.passages.map((passage) => `- ${citation(paper.document.id, passage)} ${passage.point}`).join("\n")}`);
  const core = evidence("core");
  const related = evidence("related");
  return [
    "Answer the researcher's question from the evidence below, which was read out of the papers in their library. Reply in the language of the question.",
    "Cover every paper that bears on the question, grouped by theme rather than paper by paper: the core papers carry the answer, the related ones add to it where they fit. Point out where papers agree, disagree or leave gaps.",
    "After each claim cite its source by copying the citation given with the passage, exactly: [citekey, p. N, \"quote\"]; several as [citekey, p. 4, \"quote\"; other, p. 9, \"quote\"]. Cite an abstract-only paper with its citekey in square brackets, as given with it ([citekey], never the bare citekey), and say the claim is from its abstract. Never cite anything that is not below, and keep each claim with the paper it comes from. Label general background as not from the library.",
    `Say what the library does not cover.${left ? ` ${left} more candidate papers were not read (the reading limit): say so.` : ""} For a question that needs no papers (a greeting, a general question), just answer it.`,
    web ? KNOWLEDGE_WEB_RULE : "",
    conversation(history),
    `## Question\n${question}`,
    `## Core papers\n${core.join("\n\n") || "(none)"}`,
    related.length ? `## Related papers\n${related.join("\n\n")}` : "",
    abstracts.length ? `## Candidates with only an abstract (not read in full)\n${abstracts.map((document) => `### ${heading(document)} (cite as [${document.id}])\n${oneLine(document.abstract)}`).join("\n\n")}` : ""
  ].filter(Boolean).join("\n\n");
}

async function pool(items, size, work) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index], index);
    }
  }));
  return results;
}

const structured = (response) => response.structured_output || parseStructuredOutput(response.result);

// A research question → { answer, steps, cited, memorySources, memory, usage }, as the assistant
// view shows it. The memory holds the pipeline's stages as its plan and each read paper's points as
// findings, so Stop keeps what was read. onStep(steps, memory) follows the work; `signal` stops it.
// `run` is the AI call (runAiCli; tests pass a fake).
export async function askLibrary(plugin, question, history = [], { web = false, onStep = null, onUsage = null, signal = null, run = runAiCli } = {}) {
  const documents = await libraryDocuments(plugin);
  if (documents.length === 0) throw new Error("There are no references yet.");
  const byId = new Map(documents.map((document) => [document.id, document]));
  const { settings } = plugin;
  const cwd = plugin.app.vault.adapter.basePath;
  const usage = usageMeter();
  const steps = [];
  const memory = emptyMemory();
  memory.plan = ["Screen the library", "Search the full texts", "Read the candidates", "Answer"].map((task) => ({ task, status: "todo" }));
  const stage = (index, status) => {
    memory.plan[index].status = status;
  };
  const step = (text, detail = "") => {
    steps.push({ text, detail });
    onUsage?.(usage.total());
    onStep?.(steps, memory);
  };

  // 1. Screen.
  stage(0, "doing");
  step(`Screening ${documents.length} references`);
  const screenPrompt = buildScreenPrompt({ documents, question, history });
  const screens = await Promise.all(Array.from({ length: SCREEN_RUNS }, async () => {
    const response = await run(screenPrompt, settings, SCREEN_SCHEMA, cwd, { signal, usage, maxTurns: 3 });
    return structured(response);
  }));
  const screen = mergeScreens(screens, documents.map((document) => document.id));
  const standalone = screen.standalone || question;
  stage(0, "done");
  step(`Screened ${documents.length} references`, `${screen.picked.length} picked`);

  // 2. Search the full texts for what screening missed.
  stage(1, "doing");
  const net = safetyNet(documents, screen.concepts, screen.picked);
  stage(1, "done");
  if (screen.concepts.length) step(`Searched the full texts for ${screen.concepts.map((concept) => concept.name).join(", ")}`, net.length ? `${net.length} more found` : "nothing more");

  // 3. Read the candidates with a full text; those without one go to the answer as abstracts.
  const candidates = [...screen.picked, ...net].map((id) => byId.get(id));
  const withText = candidates.filter((document) => document.body);
  const toRead = withText.slice(0, READ_LIMIT);
  const abstracts = candidates.filter((document) => !document.body && document.abstract).slice(0, ABSTRACT_ONLY_LIMIT);
  const read = [];
  if (toRead.length) {
    stage(2, "doing");
    step(`Reading ${toRead.length} paper${toRead.length === 1 ? "" : "s"}`, withText.length > toRead.length ? `${withText.length - toRead.length} more not read` : "");
    await pool(toRead, READ_CONCURRENCY, async (document) => {
      throwIfAborted(signal);
      let result = { relevance: "none", passages: [] };
      try {
        const response = await run(buildReadPrompt({ document, question: standalone }), settings, READ_SCHEMA, cwd, { signal, usage, role: "fast", maxTurns: 3 });
        result = structured(response) || result;
      } catch (error) {
        if (error?.name === "AbortError") throw error;
        step(`Could not read ${document.id}`, error.message);
        return;
      }
      const passages = checkedPassages(document, result.passages);
      const relevance = passages.length && ["core", "related"].includes(result.relevance) ? result.relevance : "none";
      read.push({ document, relevance, passages });
      if (relevance !== "none") {
        for (const passage of passages) memory.findings.push({ id: `F${memory.next.finding++}`, text: `${citation(document.id, passage)} ${passage.point}` });
      }
      step(`Read ${document.id}`, relevance === "none" ? "not relevant" : `${relevance}, ${passages.length} passage${passages.length === 1 ? "" : "s"}`);
    });
    stage(2, "done");
  } else {
    stage(2, "done");
  }

  // 4. Answer.
  stage(3, "doing");
  const relevant = read.filter((paper) => paper.relevance !== "none");
  step("Writing the answer", `${relevant.filter((paper) => paper.relevance === "core").length} core, ${relevant.filter((paper) => paper.relevance === "related").length} related${abstracts.length ? `, ${abstracts.length} abstracts` : ""}`);
  const order = (paper) => (paper.relevance === "core" ? 0 : 1);
  const answerPrompt = buildAnswerPrompt({ question, history, read: [...relevant].sort((a, b) => order(a) - order(b)), abstracts, web, left: withText.length - toRead.length });
  const response = await run(answerPrompt, settings, null, cwd, { signal, usage, web });
  const repaired = repairQuotes(String(response.result || "").trim(), read);
  const answer = repaired.answer || "The AI stopped without an answer.";
  if (repaired.corrected || repaired.dropped) step("Checked the quotes", [repaired.corrected ? `${repaired.corrected} reworded quote${repaired.corrected === 1 ? "" : "s"} replaced by the paper's words` : "", repaired.dropped ? `${repaired.dropped} not in the paper, left out` : ""].filter(Boolean).join("; "));
  stage(3, "done");
  onUsage?.(usage.total());

  const ids = documents.map((document) => document.id);
  const source = (id) => {
    const document = byId.get(id);
    return { id, kind: document.kind, title: document.title, byline: document.byline, path: document.path };
  };
  const cited = citedIds(answer, ids).map(source);
  const memorySources = citedIds(memory.findings.map((finding) => finding.text).join("\n"), ids).filter((id) => !cited.some((entry) => entry.id === id)).map(source);
  return { answer, steps, cited, memorySources, memory, usage: usage.total() };
}
