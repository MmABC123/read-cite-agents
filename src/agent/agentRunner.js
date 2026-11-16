import { KNOWLEDGE_WEB_RULE, parseStructuredOutput, runAiCli } from "../ai/cli.js";
import { usageMeter } from "../ai/usage.js";
import { DEFAULT_SETTINGS } from "../constants.js";
import { parseAnnotations } from "../literature/annotations.js";
import { authorDisplayName } from "../literature/entries.js";
import { ABSTRACT_HEADING, MY_NOTES_HEADING, readSection } from "../literature/itemNote.js";
import { CITES_KEY, linkedCitekeys } from "../literature/citationLinks.js";
import { profileForAgent, profileLine, profileNames, hasProfile } from "../literature/searchProfile.js";
import { synonymHints } from "./textSearch.js";
import { buildPaperPrompt, fulltextBody } from "../literature/paperChat.js";
import { throwIfAborted } from "../util.js";
import { AGENT_READ_TOKENS, AGENT_SCHEMA, AGENT_STEPS, askPaperQuestion, buildAgentPrompt, capTokens, citedIds, describeCall, emptyMemory, estimateTokens, filterReferences, listingLine, outline, pageStarts, parseRange, qualifyPageCitations, readLines, readPages, readSection as readPaperSection, renderCollectionTree, searchDocuments, searchLabel, updateMemory } from "./researchAgent.js";

// The documents Agent mode works through (agent/researchAgent.js): every reference, as a paper.
// The agent narrows to a collection itself, with the tools.
export async function agentDocuments(plugin) {
  const { app, references } = plugin;
  const paperDocument = async (entry) => {
    const raw = entry.fulltext ? await app.vault.cachedRead(entry.fulltext) : "";
    const body = fulltextBody(raw);
    const note = await app.vault.cachedRead(entry.file);
    const abstract = readSection(note, ABSTRACT_HEADING).trim();
    const starts = pageStarts(body);
    const names = entry.authors.map((name) => authorDisplayName(name));
    const properties = app.metadataCache.getFileCache(entry.file)?.frontmatter;
    const byline = [names.length > 2 ? `${names[0]} et al.` : names.join(" & "), entry.year].filter(Boolean).join(" ");
    return {
      id: entry.citekey,
      kind: "paper",
      title: entry.title,
      byline,
      path: entry.file.path,
      cites: linkedCitekeys(properties?.[CITES_KEY]),
      profile: hasProfile(properties) ? profileForAgent(note) : "",
      profileLine: hasProfile(properties) ? profileLine(entry.citekey, byline, properties) : "",
      fulltextPath: entry.fulltext ? entry.fulltext.path : null,
      body,
      raw,
      note,
      abstract,
      source: body ? "full text" : abstract ? "abstract only: read_notes" : "metadata only",
      pages: starts.length ? starts[starts.length - 1].page : 0,
      tokens: estimateTokens(body || abstract),
      hasPdf: Boolean(entry.pdf)
    };
  };
  const documents = [];
  for (const entry of references.entries()) documents.push(await paperDocument(entry));
  // Who cites whom inside the library, both ways.
  const papers = new Map(documents.map((document) => [document.id, document]));
  for (const document of papers.values()) {
    document.cites = (document.cites || []).filter((id) => papers.has(id) && id !== document.id);
    document.citedBy = [];
  }
  for (const document of papers.values()) for (const id of document.cites) papers.get(id).citedBy.push(document.id);
  return documents;
}

// "cites: a, b · cited by: c" for a paper ("" when neither).
function citationLine(document) {
  return [document.cites?.length ? `cites: ${document.cites.join(", ")}` : "", document.citedBy?.length ? `cited by: ${document.citedBy.join(", ")}` : ""].filter(Boolean).join(" · ");
}

// The tools the AI can call. Each returns { result, detail, free? } (`free`: not counted against
// the reading budget). `ctx` is the run's state: plugin, documents, documentOf, memory, budget,
// usage, signal, vaultPath.
const byId = (ctx, id) => ctx.documents.find((document) => document.id === id);
const noFulltext = (document) => ({ result: `${document.id} has no full text; read_notes gives its abstract.`, detail: "no full text" });

const TOOLS = {
  update_memory(ctx, args) {
    const updated = updateMemory(ctx.memory, args);
    ctx.memory = updated.memory;
    return { result: `Memory updated (${updated.summary}).`, detail: updated.summary, free: true };
  },

  find_references(ctx, args) {
    const found = filterReferences(ctx.plugin.references.entries(), args);
    const limit = Math.min(Number(args.limit) || 30, 100);
    const rows = found.slice(0, limit).map((entry) => ({
      citekey: entry.citekey,
      authors: entry.authors.length > 3 ? `${entry.authors.slice(0, 3).join("; ")} et al.` : entry.authors.join("; "),
      year: entry.year,
      title: entry.title,
      journal: entry.container || undefined,
      type: entry.type,
      collections: entry.collections,
      full_text: Boolean(entry.fulltext),
      ...(byId(ctx, entry.citekey)?.cites?.length ? { cites: byId(ctx, entry.citekey).cites } : {}),
      ...(byId(ctx, entry.citekey)?.citedBy?.length ? { cited_by: byId(ctx, entry.citekey).citedBy } : {})
    }));
    return { result: { total: found.length, references: rows }, detail: `${found.length} references` };
  },

  read_profiles(ctx, args) {
    const withProfiles = ctx.documents.filter((document) => document.profile);
    if (withProfiles.length === 0) return { result: "No paper has a profile yet: use find_references and search.", detail: "no profiles", free: true };
    if (Array.isArray(args.ids) && args.ids.length) {
      const profiles = args.ids.map((id) => ctx.documentOf(id)).map((document) => {
        const links = citationLine(document);
        return document.profile ? `## ${document.id}: ${document.title}\n${document.profile}${links ? `\n\nIn this library, ${links}` : ""}` : `## ${document.id}\n(no profile: use read or ask_paper)${links ? `\nIn this library, ${links}` : ""}`;
      });
      const { text, cut } = capTokens(profiles.join("\n\n"), AGENT_READ_TOKENS);
      return { result: `${text}${cut ? "\n[… cut: ask for fewer profiles at once]" : ""}`, detail: `${args.ids.length} profiles` };
    }
    const words = String(args.query || "").toLowerCase().split(/[\s,;]+/).filter((word) => word.length > 1);
    const scored = withProfiles.map((document) => {
      const haystack = `${document.profileLine}\n${document.profile}\n${document.title}`.toLowerCase();
      return { document, score: words.filter((word) => haystack.includes(word)).length };
    });
    const matching = words.length ? scored.filter((item) => item.score > 0).sort((a, b) => b.score - a.score) : scored;
    const lines = matching.map(({ document, score }) => `${document.profileLine}${citationLine(document) ? ` · ${citationLine(document)}` : ""}${words.length ? ` [${score}/${words.length} words]` : ""}`);
    const { text, cut } = capTokens(lines.join("\n"), AGENT_READ_TOKENS);
    // The papers profiles can't show, so the model doesn't take the profiles for the whole library.
    const papers = ctx.documents.filter((document) => document.kind === "paper");
    const unprofiled = papers.filter((document) => !document.profile);
    const withText = unprofiled.filter((document) => document.body).length;
    const coverage = unprofiled.length ? `\n${unprofiled.length} of ${papers.length} papers have no profile (${withText} with a full text, ${unprofiled.length - withText} without): find those with find_references and search.` : "";
    return {
      result: `${matching.length} of ${withProfiles.length} profiles${words.length ? " match" : ""}:\n${text || "(none)"}${cut ? "\n[… cut: narrow the query]" : ""}${coverage}\nCards say what papers study, not what they found: read the papers to answer. read_profiles with ids gives whole profiles.`,
      detail: `${matching.length} profiles`
    };
  },

  list_collections(ctx) {
    const { plugin } = ctx;
    const entries = plugin.references.entries();
    const count = (collectionPath) => entries.filter((entry) => entry.collections.some((membership) => membership === collectionPath || membership.startsWith(`${collectionPath}/`))).length;
    return { result: renderCollectionTree(plugin.collections.collections, count), detail: `${plugin.collections.collections.length} collections` };
  },

  async ask_paper(ctx, args) {
    const document = ctx.documentOf(args.id);
    if (!document.body && !document.abstract) return { result: `${document.id} has neither a full text nor an abstract to read.`, detail: "nothing to read" };
    const entry = ctx.plugin.references.entryByCitekey(document.id);
    const { prompt } = buildPaperPrompt({
      entry,
      fulltext: document.raw,
      abstract: document.abstract,
      annotations: parseAnnotations(document.note),
      myNotes: readSection(document.note, MY_NOTES_HEADING).replace(/%%[\s\S]*?%%/g, "").trim(),
      question: askPaperQuestion(String(args.question || ""))
    });
    const response = await runAiCli(prompt, ctx.plugin.settings, null, ctx.vaultPath, { signal: ctx.signal, usage: ctx.usage, role: "agent" });
    const reply = qualifyPageCitations(response.result || "(no answer)", document.id);
    return { result: `${document.id} (read whole${document.body ? "" : ", abstract only"}):\n${reply}`, detail: document.body ? "read whole" : "abstract only" };
  },

  list_documents(ctx, args) {
    const words = String(args.filter || "").toLowerCase().split(/\s+/).filter(Boolean);
    const matching = ctx.documents.filter((document) => words.every((word) => `${document.id} ${document.title} ${document.byline}`.toLowerCase().includes(word)));
    const offset = Math.max(0, Number(args.offset) || 0);
    const page = matching.slice(offset, offset + 100);
    return { result: `${matching.length} matching${matching.length > offset + 100 ? `, showing ${offset + 1}–${offset + page.length}` : ""}:\n${page.map(listingLine).join("\n")}`, detail: `${matching.length} documents` };
  },

  search(ctx, args) {
    const scope = Array.isArray(args.ids) && args.ids.length ? args.ids.map((id) => ctx.documentOf(id)) : ctx.documents;
    const terms = Array.isArray(args.terms) ? args.terms.filter(Boolean) : [];
    if (!terms.length && !String(args.query || "").trim()) throw new Error("Give terms (alternatives) or a query.");
    const found = searchDocuments(scope.filter((document) => document.body), args.query, { limit: Math.min(Number(args.limit) || 20, 50), terms });
    const searched = terms.length ? terms : String(args.query).match(/"[^"]+"|\S+/g) || [];
    const hints = String(args.query || "").startsWith("/") ? [] : synonymHints(ctx.documents.filter((document) => document.profile).map((document) => profileNames(document.profile)), searched.map((term) => term.replace(/"/g, "")));
    ctx.searched.push(`${searchLabel(args)}${args.ids?.length ? ` in ${args.ids.length} documents` : ""}: ${found.total} paragraphs in ${found.documents.length} documents${terms.length > 1 ? ` (${Object.entries(found.perTerm).map(([term, count]) => `${term} ${count}`).join(", ")})` : ""}`);
    const result = {
      total: found.total,
      documents: found.documents.slice(0, 30),
      ...(terms.length > 1 ? { per_term: found.perTerm } : {}),
      hits: found.hits,
      ...(hints.length ? { other_names_from_profiles: hints } : {})
    };
    return { result, detail: `${found.total} ${found.total === 1 ? "hit" : "hits"} in ${found.documents.length} documents` };
  },

  outline(ctx, args) {
    const document = ctx.documentOf(args.id);
    if (!document.body) return noFulltext(document);
    const headings = outline(document.body).map(({ level, heading, page, line }) => `${"  ".repeat(level - 1)}${heading} (${page ? `p. ${page}` : `line ${line}`})`);
    return { result: `${document.id}: ${document.pages ? `${document.pages} pages` : `${document.body.split("\n").length} lines`}\n${headings.join("\n") || "(no headings)"}`, detail: `${headings.length} headings` };
  },

  read(ctx, args) {
    const document = ctx.documentOf(args.id);
    if (!document.body) return noFulltext(document);
    let text = document.body;
    let where = "from the start";
    const pages = parseRange(args.pages);
    const lines = parseRange(args.lines);
    if (pages && document.pages) {
      text = readPages(document.body, pages.from, pages.to);
      where = `pp. ${pages.from}–${pages.to}`;
      if (!text) return { result: `${document.id} has no page ${pages.from} (it has ${document.pages}).`, detail: "no such page" };
    } else if (lines) {
      text = readLines(document.body, lines.from, lines.to);
      where = `lines ${lines.from}–${lines.to}`;
    } else if (args.section) {
      const section = readPaperSection(document.body, args.section);
      if (!section) return { result: `No heading in ${document.id} contains “${args.section}”. Use outline to see its headings.`, detail: "no such section" };
      text = section.text;
      where = `“${section.heading}”`;
    }
    const { text: shown, cut } = capTokens(text, Math.max(500, Math.min(AGENT_READ_TOKENS, ctx.budget)));
    return {
      result: `${document.id}, ${where}:\n${shown}${cut ? "\n[… cut here: read the following part to continue]" : ""}`,
      detail: `~${estimateTokens(shown)} tokens${cut ? ", cut" : ""}`
    };
  },

  read_notes(ctx, args) {
    const document = ctx.documentOf(args.id);
    const annotations = parseAnnotations(document.note).map((annotation) => `- ${annotation.page ? `[p. ${annotation.page}] ` : ""}Highlighted: "${annotation.quote}"${annotation.comment ? ` · Their comment: ${annotation.comment}` : ""}`);
    const myNotes = readSection(document.note, MY_NOTES_HEADING).replace(/%%[\s\S]*?%%/g, "").trim();
    const { text } = capTokens([
      `Abstract: ${document.abstract || "(none)"}`,
      annotations.length ? `The researcher's highlights and comments:\n${annotations.join("\n")}` : "No highlights.",
      myNotes ? `The researcher's notes:\n${myNotes}` : "No notes."
    ].join("\n\n"), 4000);
    return { result: text, detail: `${annotations.length} highlights${myNotes ? ", notes" : ""}` };
  }
};

// Up to three calls of a step at a time (ask_paper is a whole AI call); results keep call order.
async function runCalls(ctx, calls) {
  const outcomes = new Array(calls.length);
  let next = 0;
  const worker = async () => {
    while (next < calls.length) {
      const index = next++;
      try {
        const tool = TOOLS[calls[index].name];
        if (!tool) throw new Error(`Unknown tool: ${calls[index].name}`);
        outcomes[index] = await tool(ctx, calls[index].arguments || {});
      } catch (error) {
        if (error?.name === "AbortError") throw error;
        outcomes[index] = { result: `Error: ${error.message || error}`, detail: "failed" };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, calls.length) }, worker));
  return outcomes;
}

// Agent mode: the model gets the documents and tools to list, search, outline and read
// them, look up the reference library, hand a paper to a reader, and keep a working memory; it
// works step by step until it answers (agent/researchAgent.js). The plugin runs every tool.
// `memory` is the working memory of the conversation so far. What the
// tools return counts against the reading budget. onStep(steps, memory) follows the work.
// → { answer, steps: [{ text, detail, plan }], cited: [{ id, kind, title, byline, path }], memory }.
// `signal` (the Stop button) stops it between and during AI calls, with an AbortError; what it
// found so far is in the memory onStep last reported.
export async function askAgent(plugin, question, history, { web = false, onStep = null, onUsage = null, memory: startMemory = null, signal = null } = {}) {
  const documents = await agentDocuments(plugin);
  if (documents.length === 0) throw new Error("There are no references yet.");
  const byId = new Map(documents.map((document) => [document.id, document]));
  const usage = usageMeter();
  const ctx = {
    plugin,
    documents,
    usage,
    signal,
    vaultPath: plugin.app.vault.adapter.basePath,
    budget: plugin.settings.agentReadBudget || DEFAULT_SETTINGS.agentReadBudget,
    memory: startMemory || emptyMemory(),
    searched: [],
    documentOf: (id) => {
      const document = byId.get(String(id || ""));
      if (!document) throw new Error(`Unknown document id "${id}". Use an id from the list (or list_documents).`);
      return document;
    }
  };
  const steps = [];
  const transcript = [];
  let answer = "The AI stopped without an answer.";
  for (let step = 0; step < AGENT_STEPS; step += 1) {
    const final = step === AGENT_STEPS - 1 || ctx.budget <= 0;
    const prompt = buildAgentPrompt({ documents, history: history.slice(-16), question, transcript, memory: ctx.memory, readBudgetLeft: Math.max(0, ctx.budget), final, web, webRule: KNOWLEDGE_WEB_RULE, searched: ctx.searched });
    throwIfAborted(signal);
    // maxTurns 3: Claude now and then calls a listed tool directly, which the CLI refuses; the
    // spare turns let it answer with the JSON after all instead of failing the step.
    const response = await runAiCli(prompt, plugin.settings, AGENT_SCHEMA, ctx.vaultPath, { web, signal, usage, role: "agent", maxTurns: 3 });
    onUsage?.(usage.total());
    const structured = response.structured_output || parseStructuredOutput(response.result);
    if (!structured || !structured.type) throw new Error("The AI returned an invalid step.");
    const calls = structured.type === "tool_calls" ? (structured.calls || []) : [];
    if (structured.type === "answer" || calls.length === 0 || final) {
      answer = structured.content || answer;
      break;
    }
    transcript.push({ role: "assistant", step, content: structured.content || "", calls });
    if (structured.content) {
      steps.push({ text: structured.content, detail: "", plan: true });
      onStep?.(steps, ctx.memory);
    }
    // update_memory first, so the step's other results are read against the new plan.
    const ordered = [...calls.filter((call) => call.name === "update_memory"), ...calls.filter((call) => call.name !== "update_memory")];
    const outcomes = await runCalls(ctx, ordered);
    ordered.forEach((call, index) => {
      const outcome = outcomes[index];
      const resultText = typeof outcome.result === "string" ? outcome.result : JSON.stringify(outcome.result);
      if (!outcome.free) ctx.budget -= estimateTokens(resultText);
      transcript.push({ role: "tool", step, name: call.name, arguments: call.arguments || {}, result: outcome.free ? resultText : `${resultText}\n(reading budget left: ~${Math.max(0, ctx.budget)} tokens)` });
      steps.push({ text: describeCall(call), detail: outcome.detail });
    });
    onStep?.(steps, ctx.memory);
  }
  // The sources cited in the answer (listed under it) and in the working memory's findings (so
  // their citations link too).
  const ids = documents.map((document) => document.id);
  const source = (id) => {
    const document = byId.get(id);
    return { id, kind: document.kind, title: document.title, byline: document.byline, path: document.path };
  };
  const cited = citedIds(answer, ids).map(source);
  const memorySources = citedIds(ctx.memory.findings.map((finding) => finding.text).join("\n"), ids).filter((id) => !cited.some((entry) => entry.id === id)).map(source);
  return { answer, steps, cited, memorySources, memory: ctx.memory, usage: usage.total() };
}
