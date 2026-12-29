// Helpers for reading the reference library, shared by the Agent (recall.js), the MCP server
// (mcp/library.js) and the assistant view: page-marked text (pages, outline, sections, token caps),
// the library's collections, the working memory the Agent reports, and citations in answers
// ([citekey, p. N, "quote"]) turned into links or into a research note.
//
// A document is a reference: { id, kind: "paper", title, byline, path, body }, id its citekey, body
// its full text (page-marked Markdown), path its reference note.
// Everything here is pure.

import { estimateTokens } from "../ai/usage.js";
import { quoteParam } from "../literature/paperChat.js";
import { localMinute } from "../format.js";
import { replyQuoteNote } from "../ai/replyQuote.js";

export { estimateTokens };

// "sagiv2022 · Sagiv & Schwartz 2022 · Personal values across cultures"
export const documentHeading = (document) => [document.id, document.byline, document.title].filter(Boolean).join(" · ");

// The full text as a prompt holds it, cut past `maxChars`.
export function paperText(document, maxChars) {
  return document.body.length > maxChars ? `${document.body.slice(0, maxChars)}\n\n[… the rest of the paper was cut for length …]` : document.body;
}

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

// --- working memory -----------------------------------------------------------------------------

export function emptyMemory() {
  return { plan: [], findings: [], questions: [], next: { finding: 1, question: 1 } };
}

const PLAN_MARK = { todo: "[ ]", doing: "[~]", done: "[x]", blocked: "[!]" };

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

// --- citations in answers ------------------------------------------------------------------------

export const CITE_LINK = "obsidian://rca-cite";

// "citekey, p. 4, \"quote\"; other" → [whole, id, "p." | "pp.", first, last, quote] per cite (null for a
// part that isn't a citation). Semicolons inside a quote don't split it.
export function splitCitation(inner) {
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
// `replyTo`: the part of an earlier answer the question followed up (ai/replyQuote.js), or null.
export function renderResearchNote({ question, replyTo = null, answer, memory, steps = [], sources = [], date = new Date() }) {
  const stamp = localMinute(date);
  const link = (text) => linkCitationsForNote(text, sources);
  const lines = [
    "---",
    `date: "${stamp}"`,
    "---",
    `# ${question.split("\n")[0].slice(0, 120)}`,
    "",
    ...(replyTo?.text ? [replyQuoteNote(replyTo), ""] : []),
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
