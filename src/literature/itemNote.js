import { formatCreatorsShort } from "./entries.js";

// The Markdown layout of a reference note:
//
//   ---frontmatter---          metadata, collections, pdf link (Read Cite + Agents-managed)
//   # Title                    ┐ header block, regenerated from the metadata
//   Authors · Year · Journal   ┘
//   ## Abstract                abstract (editable from the library)
//   ## Annotations             highlights with a comment ┐ written by the Read Cite + Agents PDF reader
//   ## Highlights              plain highlights         ┘ (see annotations.js)
//   ## My notes                yours: never rewritten by Read Cite + Agents

export const ABSTRACT_HEADING = "Abstract";
export const ANNOTATIONS_HEADING = "Annotations";
export const HIGHLIGHTS_HEADING = "Highlights";
export const MY_NOTES_HEADING = "My notes";
export const EMPTY_ABSTRACT = "_(No abstract)_";
const MY_NOTES_PLACEHOLDER = "%% Write your notes here. Read Cite + Agents never changes this section. %%";

// Index of the "## <heading>" line, or -1.
export function headingIndex(lines, heading) {
  return lines.findIndex((line) => line.trim() === `## ${heading}`);
}

// Order in which Read Cite + Agents writes frontmatter keys; unknown keys keep their place after these.
export const FRONTMATTER_ORDER = [
  "citekey", "title", "short-title", "aliases", "type", "authors", "editors", "year", "container-title", "volume", "issue",
  "pages", "edition", "genre", "number", "publisher", "place", "doi", "isbn", "issn", "pmid", "pmcid", "url", "accessed",
  "medium", "archive", "archive-location", "language", "extra",
  "collections", "keywords", "evidence", "annotation-count", "pdf", "attachments", "date-added"
];

// Frontmatter in the style Read Cite + Agents writes: JSON-quoted scalars, block lists, empty values omitted.
export function yamlFrontmatter(data) {
  const keys = [...FRONTMATTER_ORDER.filter((key) => key in data), ...Object.keys(data).filter((key) => !FRONTMATTER_ORDER.includes(key))];
  const lines = ["---"];
  for (const key of keys) {
    const value = data[key];
    if (value === null || value === undefined || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      lines.push(`${key}:`, ...value.map((entry) => `  - ${JSON.stringify(String(entry))}`));
    } else if (typeof value === "number" || typeof value === "boolean") {
      lines.push(`${key}: ${value}`);
    } else {
      lines.push(`${key}: ${JSON.stringify(String(value))}`);
    }
  }
  lines.push("---");
  return lines.join("\n");
}

export function itemByline(data) {
  const location = [
    data.volume || "",
    data.issue ? `(${data.issue})` : "",
    data.pages ? `${data.volume || data.issue ? ", " : ""}${data.pages}` : ""
  ].join("");
  return [
    formatCreatorsShort(data),
    data.year ? String(data.year) : "",
    data["container-title"] ? `*${data["container-title"]}*` : "",
    location,
    data.doi ? `doi:${data.doi}` : ""
  ].filter(Boolean).join(" · ");
}

export function renderHeader(data) {
  const byline = itemByline(data);
  return `# ${data.title || data.citekey}\n\n${byline ? `${byline}\n\n` : ""}`;
}

export function renderItemNote(data, { abstract = "", sections = "" } = {}) {
  return [
    yamlFrontmatter(data),
    renderHeader(data).trimEnd(),
    "",
    `## ${ABSTRACT_HEADING}`,
    "",
    String(abstract).trim() || EMPTY_ABSTRACT,
    "",
    sections ? `${sections.trim()}\n` : "",
    `## ${MY_NOTES_HEADING}`,
    "",
    MY_NOTES_PLACEHOLDER,
    ""
  ].filter((line, index, all) => !(line === "" && all[index - 1] === "")).join("\n");
}

// Splits "---\nfrontmatter\n---\nbody" (frontmatter may be absent).
export function splitFrontmatter(markdown) {
  const match = String(markdown).match(/^---\n[\s\S]*?\n---\n?/);
  return match ? { frontmatter: match[0], body: markdown.slice(match[0].length) } : { frontmatter: "", body: String(markdown) };
}

// Replaces everything between the frontmatter and the first "## " heading.
export function replaceHeader(markdown, data) {
  const { frontmatter, body } = splitFrontmatter(markdown);
  const firstSection = body.search(/^## /m);
  const rest = firstSection >= 0 ? body.slice(firstSection) : "";
  return `${frontmatter}${renderHeader(data)}${rest}`;
}

// Text under "## <heading>" up to the next level-1/2 heading; the empty-abstract marker reads as "".
export function readSection(markdown, heading) {
  const lines = String(markdown || "").split(/\r?\n/);
  const start = headingIndex(lines, heading);
  if (start < 0) return "";
  const end = lines.findIndex((line, index) => index > start && /^#{1,2}\s/.test(line));
  const text = lines.slice(start + 1, end < 0 ? lines.length : end).join("\n").trim();
  return text === EMPTY_ABSTRACT ? "" : text;
}

// Sets the text of "## <heading>"; adds the section before "## My notes" when it is missing.
export function replaceSection(markdown, heading, text) {
  const content = String(text || "").trim() || (heading === ABSTRACT_HEADING ? EMPTY_ABSTRACT : "");
  const lines = String(markdown).split("\n");
  const start = headingIndex(lines, heading);
  if (start < 0) {
    const myNotes = headingIndex(lines, MY_NOTES_HEADING);
    const insertAt = myNotes >= 0 ? myNotes : lines.length;
    lines.splice(insertAt, 0, `## ${heading}`, "", content, "");
    return lines.join("\n");
  }
  const endIndex = lines.findIndex((line, index) => index > start && /^#{1,2}\s/.test(line));
  const end = endIndex < 0 ? lines.length : endIndex;
  lines[start] = `## ${heading}`;
  lines.splice(start + 1, end - start - 1, "", content, "");
  return lines.join("\n");
}

