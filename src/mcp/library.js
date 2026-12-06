import { promises as fs } from "fs";
import * as path from "path";
import YAML from "yaml";
import { COLLECTIONS_PATH, REFERENCE_FULLTEXT_FOLDER, REFERENCE_ITEMS_FOLDER } from "../constants.js";
import { parseAnnotations } from "../literature/annotations.js";
import { authorDisplayName } from "../literature/entries.js";
import { ABSTRACT_HEADING, MY_NOTES_HEADING, readSection, splitFrontmatter } from "../literature/itemNote.js";
import { fulltextBody } from "../literature/paperChat.js";
import { profileForAgent } from "../literature/searchProfile.js";
import { citedSentences, matchCitation } from "./inTextCitations.js";
import {
  capTokens, estimateTokens, filterReferences, inCollection, outline, pageStarts, parseRange, readPages,
  readSection as readPaperSection, renderCollectionTree, searchDocuments
} from "../agent/researchAgent.js";

// The reference library as the MCP server (server.js) sees it: read straight from the vault's
// files, read-only, so it works whether Obsidian is open or not.
//
// Every tool returns text for the model. Citations use the plugin's form, [citekey, p. N, "quote"].

export const READ_TOKENS = 12000;

const list = (value) => (Array.isArray(value) ? value : value ? [value] : []).map(String);

// A reference note's frontmatter → the fields the tools use.
export function referenceFromNote(notePath, markdown) {
  const { frontmatter } = splitFrontmatter(markdown);
  let data = {};
  try {
    data = YAML.parse(frontmatter.replace(/^---\n|\n---\n?$/g, "")) || {};
  } catch {
    return null;
  }
  if (!data.citekey) return null;
  return {
    citekey: String(data.citekey),
    title: String(data.title || ""),
    authors: list(data.authors),
    editors: list(data.editors),
    year: Number(data.year) || null,
    container: String(data["container-title"] || ""),
    type: String(data.type || ""),
    volume: String(data.volume || ""),
    issue: String(data.issue || ""),
    pages: String(data.pages || ""),
    publisher: String(data.publisher || ""),
    doi: String(data.doi || ""),
    url: String(data.url || ""),
    keywords: list(data.keywords),
    collections: list(data.collections),
    pdf: String(data.pdf || "").replace(/^\[\[|\]\]$/g, "").split("|")[0],
    notePath,
    note: markdown
  };
}

export class VaultLibrary {
  // vault: the vault's folder on disk.
  constructor(vault) {
    this.vault = vault;
  }

  abs(vaultPath) {
    return path.join(this.vault, ...vaultPath.split("/"));
  }

  // Read fresh on every call: the library may change while Claude works.
  async references() {
    const folder = this.abs(REFERENCE_ITEMS_FOLDER);
    let names = [];
    try {
      names = (await fs.readdir(folder)).filter((name) => name.endsWith(".md"));
    } catch {
      throw new Error(`No reference library at ${folder}. Check the vault folder in the extension's settings.`);
    }
    const references = [];
    for (const name of names) {
      const notePath = `${REFERENCE_ITEMS_FOLDER}/${name}`;
      const reference = referenceFromNote(notePath, await fs.readFile(this.abs(notePath), "utf8"));
      if (reference) references.push(reference);
    }
    const fulltexts = new Set(await fs.readdir(this.abs(REFERENCE_FULLTEXT_FOLDER)).catch(() => []));
    for (const reference of references) reference.hasFulltext = fulltexts.has(`${reference.citekey}.md`);
    return references;
  }

  async reference(citekey) {
    const reference = (await this.references()).find((candidate) => candidate.citekey === String(citekey || "").trim());
    if (!reference) throw new Error(`No reference with citekey "${citekey}". Use find_references to look it up.`);
    return reference;
  }

  // The full text's page-marked body, or "" without one.
  async fulltext(citekey) {
    try {
      return fulltextBody(await fs.readFile(this.abs(`${REFERENCE_FULLTEXT_FOLDER}/${citekey}.md`), "utf8"));
    } catch {
      return "";
    }
  }

  async collectionTree() {
    let collections = [];
    try {
      collections = JSON.parse(await fs.readFile(this.abs(COLLECTIONS_PATH), "utf8")).collections || [];
    } catch { /* no collections yet */ }
    const references = await this.references();
    const count = (collectionPath) => references.filter((reference) => reference.collections.some((membership) => membership === collectionPath || membership.startsWith(`${collectionPath}/`))).length;
    return renderCollectionTree(collections, count);
  }
}

function byline(reference) {
  const names = reference.authors.map((name) => authorDisplayName(name));
  return [names.length > 2 ? `${names[0]} et al.` : names.join(" & "), reference.year].filter(Boolean).join(" ");
}

function noFulltext(reference) {
  return `${reference.citekey} has no full text (its PDF hasn't been converted to Markdown in Read Cite + Agents). get_reference gives its metadata and abstract.`;
}

// --- checking a passage's citations ------------------------------------------------------------

const STOPWORDS = new Set("a an the and or but nor of in on at to for from by with without into onto over under than then that this these those which who whom whose what when where while as is are was were be been being have has had do does did can could may might must shall should will would not no also more most less very such so thus however therefore although though because since if its it their they them his her he she we our us you your one two may also each other others both either neither between among across within about per via upon much many some any all".split(" "));

// A claim's words to look for in the paper it cites: its content words, plus any search terms given.
export function claimTerms(claim, extra = []) {
  const words = String(claim || "").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
  const kept = words.filter((word) => (/\p{Script=Han}/u.test(word) ? word.length >= 2 : word.length >= 3 && !STOPWORDS.has(word)));
  return [...new Set([...kept, ...extra.map((term) => String(term).trim()).filter(Boolean)])];
}

// The in-text citations a paragraph of a paper makes ("(Deci & Ryan, 2000)"): when the passage that
// backs a claim cites another work for it, the claim may come second-hand.
export function citationsIn(paragraph) {
  return [...new Set((String(paragraph).match(/\((?:[^()]*?\p{Lu}[\p{L}'’-]+[^()]*?,?\s(?:19|20)\d{2}[a-z]?[^()]*)\)|\p{Lu}[\p{L}'’-]+(?:\s+et al\.|\s+(?:and|&)\s+\p{Lu}[\p{L}'’-]+)?\s+\((?:19|20)\d{2}[a-z]?\)/gu) || []).map((cite) => cite.trim()))];
}

// What a paper's AI search profile says about its kind, studies and findings, for judging whether a
// claim says more than the paper's design allows. "" without a profile.
function designNote(note) {
  const profile = profileForAgent(note);
  if (!profile) return "";
  const section = (title) => (profile.split(`### ${title}\n`)[1] || "").split(/\n### /)[0].trim();
  const kind = profile.match(/^\*\*Kind:\*\*\s*(.+)$/m)?.[1] || "";
  const studies = section("Studies").split("\n").filter((line) => line.startsWith("- ")).join("\n");
  const findings = section("Main findings");
  return [kind && `Kind: ${kind}`, studies && `Studies:\n${studies}`, findings && `Main findings (from its AI search profile; check them in the text):\n${findings}`].filter(Boolean).join("\n");
}

const EVIDENCE_PARAGRAPHS = 4;
const EVIDENCE_CHARS = 1400;
export const CHECK_TOKENS = 24000;

export const CHECK_RULES = [
  "How to judge each cited sentence against each paper it cites:",
  "- Judge from the researcher's copies of the papers in this library: the passages above and what you read with these tools. Don't search the web or go by memory unless the researcher asked you to; if they did, keep what came from the web apart and say where it came from. A cited paper that is not in the library is Cannot check: tell the researcher it isn't in their library rather than looking it up elsewhere.",
  "- Read the passages above. When they don't settle it, read around them (read_fulltext with the pages) and search the paper with other words (search_fulltext with citekeys) before concluding. A sentence with no citation of its own may rest on the citation in the next sentence: judge it with that source when it does.",
  "- Give one verdict per sentence and source: Accurate (the paper says this, as strongly and as widely); Overclaimed (the paper says less: causal wording for correlational or cross-sectional data, a general claim from one sample or study, a stronger verb than the paper uses (shows vs suggests), a conditional or partial finding stated without its condition); Out of context (the words are there but the context changes them: a hypothesis or prediction that was not supported, someone else's view the paper disputes, a speculation or future direction, another construct or population; or the paper only cites another work for it, a second-hand citation: name the original it cites); Not found (searched with other words and read the likely sections); Contradicted; Cannot check (not in the library, or no full text).",
  "- For each verdict quote the paper as [citekey, p. N, \"quote\"] (5 to 12 words copied exactly) and, unless it is Accurate, suggest a corrected sentence that says what the paper supports.",
  "- List the citations that could not be checked and what would let them be checked: add the reference to Read Cite + Agents, pick the right one among several, or convert its PDF to Markdown there.",
  "Reply in the language the researcher used."
].join("\n");

async function checkCitations(library, args) {
  const passage = String(args.text || "").trim();
  if (!passage) throw new Error("Give the passage to check as text.");
  const extra = Array.isArray(args.terms) ? args.terms : [];
  const references = await library.references();
  const sentences = citedSentences(passage);
  const cited = sentences.filter((sentence) => sentence.citations.length);
  if (!cited.length) return `No in-text citations found (such as "(Rivera & Okafor, 2019)" or "Lindqvist et al. (2016)"). Paste the passage with its citations.\n\n${CHECK_RULES}`;

  // Each distinct citation, matched once.
  const matches = new Map();
  for (const citation of cited.flatMap((sentence) => sentence.citations)) {
    const key = `${citation.names.join("|").toLowerCase()}|${citation.etAl}|${citation.year}`;
    if (!matches.has(key)) matches.set(key, { citation, match: matchCitation(citation, references) });
    citation.key = key;
  }
  const label = (reference) => `${reference.citekey} (${byline(reference)} · ${reference.title})`;
  const status = ({ citation, match }) => {
    const cite = `(${citation.text})`;
    if (match.status === "found") return `- ${cite} → ${label(match.reference)}${match.reference.hasFulltext ? "" : ": NO FULL TEXT (only its abstract can be checked; convert its PDF to Markdown in Read Cite + Agents)"}`;
    if (match.status === "ambiguous") return `- ${cite} → SEVERAL in the library, which one? ${match.references.map(label).join("; ")}`;
    if (match.status === "mismatch") return `- ${cite} → no exact match: same first author and year but other authors: ${match.references.map(label).join("; ")}`;
    return `- ${cite} → NOT IN THE LIBRARY${match.near.length ? `; same first author a year off: ${match.near.map(label).join("; ")}` : ""}`;
  };

  const blocks = [];
  sentences.forEach((sentence, index) => {
    if (!sentence.citations.length) return;
    const before = sentences[index - 1];
    const lines = [`## Sentence ${index + 1}: ${sentence.text}`];
    if (before && !before.citations.length) lines.push(`(The sentence before it has no citation: "${before.text}")`);
    for (const citation of sentence.citations) {
      const { match } = matches.get(citation.key);
      if (match.status !== "found") {
        lines.push(`### (${citation.text}): cannot check here, see the citations above`);
        continue;
      }
      const reference = match.reference;
      lines.push(`### ${label(reference)}${citation.locator ? `, cited at ${citation.locator}` : ""}`);
      const design = designNote(reference.note);
      if (design) lines.push(design);
      if (!reference.hasFulltext) {
        lines.push(`No full text. Abstract:\n${readSection(reference.note, ABSTRACT_HEADING).trim() || "(none)"}`);
        continue;
      }
      lines.push(`The passages that share most words with the sentence (${reference.citekey}'s full text):`);
      lines.push(`@@evidence:${reference.citekey}:${index}`);
    }
    blocks.push({ index, sentence, lines });
  });

  // Search each cited paper for each sentence citing it.
  const bodies = new Map();
  for (const block of blocks) {
    for (let at = 0; at < block.lines.length; at += 1) {
      const marker = block.lines[at].match(/^@@evidence:(.+):(\d+)$/);
      if (!marker) continue;
      const citekey = marker[1];
      if (!bodies.has(citekey)) bodies.set(citekey, await library.fulltext(citekey));
      const found = searchDocuments([{ id: citekey, body: bodies.get(citekey) }], "", { terms: claimTerms(block.sentence.claim, extra), limit: EVIDENCE_PARAGRAPHS, whole: true });
      block.lines[at] = found.hits.length
        ? found.hits.map((hit) => {
          const text = hit.text.length > EVIDENCE_CHARS ? `${hit.text.slice(0, EVIDENCE_CHARS)}…` : hit.text;
          const cites = citationsIn(hit.text);
          return `- [${citekey}${hit.page ? `, p. ${hit.page}` : ""}] ${text}${cites.length ? `\n  (This paragraph cites: ${cites.slice(0, 8).join("; ")})` : ""}`;
        }).join("\n")
        : "(no paragraph shares its words: search with other words before concluding)";
    }
  }

  const uncited = sentences.filter((sentence) => !sentence.citations.length).length;
  const head = [
    `${sentences.length} sentences, ${cited.length} with citations${uncited ? `, ${uncited} without` : ""}; ${matches.size} distinct citations.`,
    `## Citations in the library\n${[...matches.values()].map(status).join("\n")}`
  ].join("\n\n");
  const { text, cut } = capTokens(`${head}\n\n${blocks.map((block) => block.lines.join("\n")).join("\n\n")}`, CHECK_TOKENS);
  return `${text}${cut ? "\n[… cut here: check the rest of the passage in a second call]" : ""}\n\n${CHECK_RULES}`;
}

// --- the tools --------------------------------------------------------------------------------

const CITE = "Cite what you take from a paper as [citekey, p. N, \"quote\"]: N from the \"<!-- page N -->\" marker above the passage, the quote 5 to 12 words copied exactly from it.";

export const TOOLS = [
  {
    name: "find_references",
    description: "Search the reference library's metadata (the researcher's RCA library: Read Cite + Agents). All criteria are optional and combined: query (words in title, authors, journal, keywords, citekey), author, year_from, year_to, journal, type (article-journal, book, chapter, thesis, dataset…), keyword, collection (a name or path; subcollections included). Returns citekey, authors, year, title, journal, collections and whether a full text can be read. Without any criteria: the researcher's collections as a tree with the number of references in each, then the references.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" }, author: { type: "string" }, year_from: { type: "integer" }, year_to: { type: "integer" },
        journal: { type: "string" }, type: { type: "string" }, keyword: { type: "string" }, collection: { type: "string" },
        limit: { type: "integer", description: "Default 30, at most 200." }
      }
    },
    run: async (library, args) => {
      const found = filterReferences(await library.references(), args);
      const limit = Math.min(Number(args.limit) || 30, 200);
      const rows = found.slice(0, limit).map((reference) => `- ${reference.citekey}: ${byline(reference)} · ${reference.title}${reference.container ? ` · ${reference.container}` : ""}${reference.collections.length ? ` · collections: ${reference.collections.join(", ")}` : ""}${reference.hasFulltext ? "" : " · no full text"}`);
      const criteria = ["query", "author", "year_from", "year_to", "journal", "type", "keyword", "collection"].some((key) => args[key] !== undefined && String(args[key]).trim() !== "");
      const tree = criteria ? "" : await library.collectionTree();
      return `${tree ? `Collections:\n${tree}\n\n` : ""}${found.length} references${found.length > limit ? `, showing ${limit}` : ""}:\n${rows.join("\n") || "(none)"}`;
    }
  },
  {
    name: "get_reference",
    description: "Everything about one reference: its metadata (authors, year, title, journal, volume, pages, DOI…), abstract and collections; whether its full text can be read, with its headings and the page each starts on (to choose what to read_fulltext); and its AI search profile when it has one (design, samples, measures, questions it answers, main findings, a map of its sections; a pointer for choosing what to read, not a source to cite). include_notes: also the researcher's own highlights, comments and notes on it, which are theirs, not the paper's findings: present them as \"your highlight\" or \"your notes\", never as what the paper says.",
    inputSchema: {
      type: "object",
      properties: { citekey: { type: "string" }, include_notes: { type: "boolean", description: "Also the researcher's own highlights and notes." } },
      required: ["citekey"]
    },
    run: async (library, args) => {
      const reference = await library.reference(args.citekey);
      const body = reference.hasFulltext ? await library.fulltext(reference.citekey) : "";
      const starts = pageStarts(body);
      const fields = [
        ["Citekey", reference.citekey], ["Type", reference.type], ["Title", reference.title],
        ["Authors", reference.authors.join("; ")], ["Editors", reference.editors.join("; ")], ["Year", reference.year],
        ["Published in", reference.container], ["Volume", reference.volume], ["Issue", reference.issue], ["Pages", reference.pages],
        ["Publisher", reference.publisher], ["DOI", reference.doi], ["URL", reference.url], ["Keywords", reference.keywords.join("; ")],
        ["Collections", reference.collections.join("; ")], ["PDF", reference.pdf],
        ["Full text", reference.hasFulltext ? `yes${starts.length ? `, ${starts[starts.length - 1].page} pages` : ""}, ~${estimateTokens(body)} tokens` : "no (its PDF hasn't been converted to Markdown in Read Cite + Agents)"]
      ].filter(([, value]) => value);
      const abstract = readSection(reference.note, ABSTRACT_HEADING).trim();
      const headings = body ? outline(body).map(({ level, heading, page }) => `${"  ".repeat(level - 1)}${heading}${page ? ` (p. ${page})` : ""}`) : [];
      const profile = profileForAgent(reference.note);
      const parts = [
        fields.map(([label, value]) => `${label}: ${value}`).join("\n"),
        `Abstract:\n${abstract || "(none)"}`,
        body ? `Headings:\n${headings.join("\n") || "(none)"}` : "",
        profile ? `AI search profile (a pointer for choosing what to read; check its findings in the text before citing them):\n${profile}` : ""
      ];
      if (args.include_notes) {
        const annotations = parseAnnotations(reference.note).map((annotation) => `- ${annotation.page ? `[p. ${annotation.page}] ` : ""}Highlighted: "${annotation.quote}"${annotation.comment ? `\n  Their comment: ${annotation.comment}` : ""}`);
        const myNotes = readSection(reference.note, MY_NOTES_HEADING).replace(/%%[\s\S]*?%%/g, "").trim();
        parts.push([
          `The researcher's own notes on ${reference.citekey} (theirs, not findings of the paper):`,
          annotations.length ? `Highlights and comments:\n${annotations.join("\n")}` : "No highlights.",
          myNotes ? `Their notes:\n${myNotes}` : "No notes."
        ].join("\n"));
      }
      return parts.filter(Boolean).join("\n\n");
    }
  },
  {
    name: "search_fulltext",
    description: `Search the papers' full texts by keywords. terms: other names for the same thing, searched at once (a paragraph needs any one of them), to cover synonyms, abbreviations and translations in one call. query: words that must all occur in the same paragraph ("quoted phrases" stay together), or /regex/. Matching ignores case, hyphens and spacing and finds other forms of a word. Optionally only some papers (citekeys) or one collection. Returns the papers with most hits, then the best paragraphs with citekey and page. ${CITE}`,
    inputSchema: {
      type: "object",
      properties: {
        terms: { type: "array", items: { type: "string" }, description: "Alternatives, any of which may occur." },
        query: { type: "string", description: "Words that must all occur, \"a phrase\", or /regex/." },
        citekeys: { type: "array", items: { type: "string" } },
        collection: { type: "string" },
        limit: { type: "integer", description: "Default 20, at most 50." }
      },
      required: []
    },
    run: async (library, args) => {
      let references = (await library.references()).filter((reference) => reference.hasFulltext);
      if (Array.isArray(args.citekeys) && args.citekeys.length) references = references.filter((reference) => args.citekeys.includes(reference.citekey));
      if (args.collection) references = references.filter((reference) => reference.collections.some((membership) => inCollection(membership, args.collection)));
      const documents = [];
      for (const reference of references) documents.push({ id: reference.citekey, body: await library.fulltext(reference.citekey) });
      const found = searchDocuments(documents, args.query, { limit: Math.min(Number(args.limit) || 20, 50), terms: args.terms });
      const hits = found.hits.map((hit) => `- [${hit.id}${hit.page ? `, p. ${hit.page}` : ""}]${hit.matched ? ` (${hit.matched.join(", ")})` : ""} ${hit.snippet}`);
      const papers = found.documents.slice(0, 15).map((paper) => `${paper.id} ${paper.paragraphs}`).join(", ");
      const terms = Array.isArray(args.terms) && args.terms.length > 1 ? `\nParagraphs per term: ${Object.entries(found.perTerm).map(([term, count]) => `${term} ${count}`).join(", ")}` : "";
      return `${found.total} matching paragraphs in ${found.documents.length} of ${documents.length} papers${found.total > hits.length ? `, showing the best ${hits.length}` : ""}.${papers ? `\nPapers with most hits: ${papers}` : ""}${terms}\n${hits.join("\n") || "(none)"}`;
    }
  },
  {
    name: "read_fulltext",
    description: `Read part of a paper's full text (converted from its PDF, with "<!-- page N -->" markers): pages ("4" or "4-6") or a section (a heading or part of one, e.g. "Method": the first that matches; for one inside another, give the path, e.g. "Study 2 > Method"). Without either, from the start. Long reads are cut at about ${READ_TOKENS} tokens: read on with the following pages. ${CITE}`,
    inputSchema: {
      type: "object",
      properties: { citekey: { type: "string" }, pages: { type: "string" }, section: { type: "string" } },
      required: ["citekey"]
    },
    run: async (library, args) => {
      const reference = await library.reference(args.citekey);
      const body = await library.fulltext(reference.citekey);
      if (!body) return noFulltext(reference);
      let text = body;
      let where = "from the start";
      const pages = parseRange(args.pages);
      if (pages) {
        text = readPages(body, pages.from, pages.to) ?? body;
        where = `pp. ${pages.from}–${pages.to}`;
        if (!text) return `${reference.citekey} has no page ${pages.from}.`;
      } else if (args.section) {
        const section = readPaperSection(body, args.section);
        if (!section) return `No heading in ${reference.citekey} contains “${args.section}”. get_reference lists its headings.`;
        text = section.text;
        where = `“${section.heading}”`;
      }
      const { text: shown, cut } = capTokens(text, READ_TOKENS);
      return `${reference.citekey} (${byline(reference)}), ${where}:\n${shown}${cut ? "\n[… cut here: read the following pages to continue]" : ""}`;
    }
  },
  {
    name: "check_citations",
    description: "Check a passage the researcher wrote against the papers it cites (核查/核实引用). Give the passage with its in-text citations as text, e.g. \"… (Rivera & Okafor, 2019).\" or \"Lindqvist et al. (2016) found …\". It finds each citation in the reference library, says which are missing, ambiguous or have no full text, and for each cited sentence returns the cited paper's passages that share most words with it (with pages, the citations those passages make, and the paper's design and findings from its AI search profile), then the rules for judging whether each sentence is accurate, overclaimed or out of context. terms: optional search words to add (e.g. English terms for a passage written in Chinese).",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The passage, with its in-text citations." },
        terms: { type: "array", items: { type: "string" }, description: "Extra words to look for in the cited papers." }
      },
      required: ["text"]
    },
    run: checkCitations
  }
];

// The instructions given to Claude when it connects.
export const INSTRUCTIONS = `Read-only access to the researcher's reference library in Read Cite + Agents (RCA, an Obsidian plugin). When the researcher says RCA, Read Cite + Agents, my library, my references or my papers (我的文献库, 文献库, 我的文献, 我的论文), they mean this library: use these tools. It holds metadata, abstracts, collections, the papers' full texts converted from their PDFs (with page markers), and on request the researcher's own highlights and notes. Find papers with find_references, locate passages with search_fulltext, see a paper's headings and profile with get_reference, then read with read_fulltext. Answer from what you read. ${CITE} Keep the researcher's own notes (get_reference with include_notes) apart from what the papers say. When the researcher asks to check or verify a passage's citations (核查, 核实, 检查引用), call check_citations with the passage first and follow the rules it returns.`;

// Prompts the host offers the researcher (a slash command in Claude Code, a menu entry in Claude Desktop).
export const PROMPTS = [
  {
    name: "verify-citations",
    title: "Check citations",
    description: "Check a passage you wrote against the papers it cites in your Read Cite + Agents library: missing references, accuracy, overclaiming and quoting out of context.",
    arguments: [{ name: "text", description: "The passage, with its in-text citations.", required: true }],
    message: (args) => `Check the citations in this passage against my Read Cite + Agents library. Call check_citations with it, read further where its passages don't settle a sentence, and follow the rules it returns. Then give, sentence by sentence, each citation's verdict with the evidence, a corrected sentence where one is needed, and the citations that could not be checked.\n\n${args.text}`
  }
];

export function getPrompt(name, args = {}) {
  const prompt = PROMPTS.find((candidate) => candidate.name === name);
  if (!prompt) throw new Error(`Unknown prompt: ${name}`);
  for (const argument of prompt.arguments) if (argument.required && !String(args?.[argument.name] || "").trim()) throw new Error(`The prompt needs ${argument.name}.`);
  return { description: prompt.description, messages: [{ role: "user", content: { type: "text", text: prompt.message(args || {}) } }] };
}

export async function callTool(library, name, args = {}) {
  const tool = TOOLS.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`Unknown tool: ${name}`);
  return tool.run(library, args || {});
}
