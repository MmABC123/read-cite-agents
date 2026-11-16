import { promises as fs } from "fs";
import * as path from "path";
import YAML from "yaml";
import { COLLECTIONS_PATH, REFERENCE_FULLTEXT_FOLDER, REFERENCE_ITEMS_FOLDER } from "../constants.js";
import { parseAnnotations } from "../literature/annotations.js";
import { authorDisplayName } from "../literature/entries.js";
import { ABSTRACT_HEADING, MY_NOTES_HEADING, readSection, splitFrontmatter } from "../literature/itemNote.js";
import { fulltextBody } from "../literature/paperChat.js";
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

// --- the tools --------------------------------------------------------------------------------

const CITE = "Cite what you take from a paper as [citekey, p. N, \"quote\"]: N from the \"<!-- page N -->\" marker above the passage, the quote 5 to 12 words copied exactly from it.";

export const TOOLS = [
  {
    name: "list_collections",
    description: "The researcher's collections in their Read Cite + Agents reference library (how they organized their papers), as a tree with the number of references in each.",
    inputSchema: { type: "object", properties: {} },
    run: async (library) => library.collectionTree()
  },
  {
    name: "find_references",
    description: "Search the reference library's metadata (the researcher's RCA library: Read Cite + Agents). All criteria are optional and combined: query (words in title, authors, journal, keywords, citekey), author, year_from, year_to, journal, type (article-journal, book, chapter, thesis, dataset…), keyword, collection (a name or path; subcollections included). Returns citekey, authors, year, title, journal, collections and whether a full text can be read.",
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
      return `${found.length} references${found.length > limit ? `, showing ${limit}` : ""}:\n${rows.join("\n") || "(none)"}`;
    }
  },
  {
    name: "get_reference",
    description: "One reference's metadata (authors, year, title, journal, volume, pages, DOI…), abstract, collections, and whether its full text can be read (and its number of pages).",
    inputSchema: { type: "object", properties: { citekey: { type: "string" } }, required: ["citekey"] },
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
        ["Full text", reference.hasFulltext ? `yes${starts.length ? `, ${starts[starts.length - 1].page} pages` : ""}, ~${estimateTokens(body)} tokens` : "no"]
      ].filter(([, value]) => value);
      const abstract = readSection(reference.note, ABSTRACT_HEADING).trim();
      return `${fields.map(([label, value]) => `${label}: ${value}`).join("\n")}\n\nAbstract:\n${abstract || "(none)"}`;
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
    name: "outline",
    description: "A paper's headings with the page each starts on, and its number of pages. Use it to choose what to read.",
    inputSchema: { type: "object", properties: { citekey: { type: "string" } }, required: ["citekey"] },
    run: async (library, args) => {
      const reference = await library.reference(args.citekey);
      const body = await library.fulltext(reference.citekey);
      if (!body) return noFulltext(reference);
      const starts = pageStarts(body);
      const headings = outline(body).map(({ level, heading, page }) => `${"  ".repeat(level - 1)}${heading}${page ? ` (p. ${page})` : ""}`);
      return `${reference.citekey}: ${starts.length ? `${starts[starts.length - 1].page} pages` : "no page numbers (converted from Word)"}\n${headings.join("\n") || "(no headings)"}`;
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
        if (!section) return `No heading in ${reference.citekey} contains “${args.section}”. Use outline to see its headings.`;
        text = section.text;
        where = `“${section.heading}”`;
      }
      const { text: shown, cut } = capTokens(text, READ_TOKENS);
      return `${reference.citekey} (${byline(reference)}), ${where}:\n${shown}${cut ? "\n[… cut here: read the following pages to continue]" : ""}`;
    }
  },
  {
    name: "get_annotations",
    description: "The researcher's own highlights, comments and notes on a paper (from their reading in Read Cite + Agents). These are the researcher's, not the paper's findings: present them as \"your highlight\" or \"your notes\", never as what the paper says.",
    inputSchema: { type: "object", properties: { citekey: { type: "string" } }, required: ["citekey"] },
    run: async (library, args) => {
      const reference = await library.reference(args.citekey);
      const annotations = parseAnnotations(reference.note).map((annotation) => `- ${annotation.page ? `[p. ${annotation.page}] ` : ""}Highlighted: "${annotation.quote}"${annotation.comment ? `\n  Their comment: ${annotation.comment}` : ""}`);
      const myNotes = readSection(reference.note, MY_NOTES_HEADING).replace(/%%[\s\S]*?%%/g, "").trim();
      return [
        `The researcher's own notes on ${reference.citekey} (not findings of the paper).`,
        annotations.length ? `Highlights and comments:\n${annotations.join("\n")}` : "No highlights.",
        myNotes ? `Their notes:\n${myNotes}` : "No notes."
      ].join("\n\n");
    }
  }
];

// The instructions given to Claude when it connects.
export const INSTRUCTIONS = `Read-only access to the researcher's reference library in Read Cite + Agents (RCA, an Obsidian plugin). When the researcher says RCA, Read Cite + Agents, my library, my references or my papers (我的文献库, 文献库, 我的文献, 我的论文), they mean this library: use these tools. It holds metadata, abstracts, collections, the papers' full texts converted from their PDFs (with page markers), and on request the researcher's own highlights and notes. Find papers with find_references or list_collections, locate passages with search_fulltext, then read them with outline and read_fulltext. Answer from what you read. ${CITE} Keep the researcher's own notes (get_annotations) apart from what the papers say.`;

export async function callTool(library, name, args = {}) {
  const tool = TOOLS.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`Unknown tool: ${name}`);
  return tool.run(library, args || {});
}
