import { ANNOTATIONS_HEADING, HIGHLIGHTS_HEADING, MY_NOTES_HEADING, headingIndex } from "./itemNote.js";

// Highlights made in the Read Cite + Agents PDF reader, stored in the reference note in two sections.
//
// Every mark is a highlight; the only difference is whether it carries a comment. Colours are just
// colours. A mark is drawn either as a highlight or as an underline (its style).
//
// "## Annotations" holds highlights with a comment, one callout each:
//
//   > [!highlight|yellow] p. 519 · [↗](obsidian://rca-pdf?key=sagiv2022&a=h7f3a) %%rca 3:0.1200,0.3400,0.5000,0.0150%%
//   > The highlighted sentence.
//   >
//   > 💬 Your comment (may run over several lines).
//
//   ^h7f3a
//
// "## Highlights" holds plain highlights, one line each:
//
//   - 🟡 The highlighted sentence. · p. 519 [↗](obsidian://rca-pdf?key=sagiv2022&a=h7f3a) %%rca 3:…%% ^h7f3a
//
// %%rca …%% (hidden when the note is rendered) is where the highlight sits: page:x,y,w,h
// rectangles as fractions of the page, preceded by "underline " when it is drawn as an underline
// (%%rca underline 3:…%%). The ↗ link opens the reader at the highlight, and the
// block ID lets other notes link to one annotation ([[sagiv2022#^h7f3a]]).

export const ANNOTATION_COLORS = [
  { id: "yellow", label: "Yellow", hex: "#ffd000", dot: "🟡" },
  { id: "red", label: "Red", hex: "#ea5252", dot: "🔴" },
  { id: "green", label: "Green", hex: "#2ea043", dot: "🟢" },
  { id: "blue", label: "Blue", hex: "#086ddd", dot: "🔵" }
];
const DEFAULT_HEX = Object.fromEntries(ANNOTATION_COLORS.map((color) => [color.id, color.hex]));

// The four colours can be changed in the settings; notes keep naming them by slot (yellow, 🟡 …),
// so changing a colour recolours every highlight already made with it.
export function setAnnotationPalette(overrides = {}) {
  for (const color of ANNOTATION_COLORS) {
    const hex = String(overrides[color.id] || "");
    color.hex = /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : DEFAULT_HEX[color.id];
  }
}

export function defaultAnnotationHex(id) {
  return DEFAULT_HEX[id] || null;
}
const UNDERLINE_MARK = "underline";
const NO_COLOR_DOT = "⚪";

const CALLOUT = /^>\s*\[!highlight(?:\|([^\]]*))?\][+-]?\s*(.*)$/i;
const LINE = /^- (\S+) (.*) · p\. (\S+) (\[↗\]\([^)]*\)) %%(?:rca|mmscholar) ([^%]*)%% \^([A-Za-z0-9-]+)\s*$/u;
const COMMENT_MARK = "💬";
const BLOCK_ID = /^\^([A-Za-z0-9-]+)\s*$/;
export const ANNOTATION_ID = /^h[a-z0-9]{4}$/;

export function annotationColor(id) {
  return ANNOTATION_COLORS.find((color) => color.id === id) || null;
}

export function newAnnotationId(taken = []) {
  const used = new Set(taken);
  for (;;) {
    const id = `h${Math.random().toString(36).slice(2, 6)}`;
    if (ANNOTATION_ID.test(id) && !used.has(id)) return id;
  }
}

export function readerUri(citekey, id) {
  return `obsidian://rca-pdf?key=${encodeURIComponent(citekey)}&a=${encodeURIComponent(id)}`;
}

// --- geometry -------------------------------------------------------------------------------

export function encodeRects(rects) {
  return rects.map(({ page, x, y, w, h }) => `${page}:${[x, y, w, h].map((value) => value.toFixed(4)).join(",")}`).join(";");
}

export function decodeRects(text) {
  return String(text || "").split(";").map((part) => {
    const match = part.trim().match(/^(\d+):([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/);
    return match ? { page: Number(match[1]), x: Number(match[2]), y: Number(match[3]), w: Number(match[4]), h: Number(match[5]) } : null;
  }).filter(Boolean);
}

// Selection rectangles (one per text span, often overlapping) → one rectangle per line.
export function mergeRects(rects) {
  const sorted = [...rects].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const merged = [];
  for (const rect of sorted) {
    const last = merged[merged.length - 1];
    const sameLine = last && last.page === rect.page
      && Math.abs((last.y + last.h / 2) - (rect.y + rect.h / 2)) < Math.min(last.h, rect.h) * 0.6;
    if (sameLine && rect.x <= last.x + last.w + Math.max(last.h, rect.h)) {
      const right = Math.max(last.x + last.w, rect.x + rect.w);
      const bottom = Math.max(last.y + last.h, rect.y + rect.h);
      last.x = Math.min(last.x, rect.x);
      last.y = Math.min(last.y, rect.y);
      last.w = right - last.x;
      last.h = bottom - last.y;
    } else {
      merged.push({ ...rect });
    }
  }
  return merged;
}

// A selection boundary that falls inside a word moves to the word's edge: `direction` -1 for the
// start (moves left), 1 for the end (moves right). Only alphabetic scripts written with spaces
// (Latin, Greek, Cyrillic) and digits count as word characters, so Chinese or Japanese text, which
// has no spaces between words, keeps the exact selection.
const WORD_CHAR = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}'’]/u;

export function snapToWord(text, offset, direction) {
  const isWord = (index) => index >= 0 && index < text.length && WORD_CHAR.test(text[index]);
  if (!isWord(offset - 1) || !isWord(offset)) return offset;
  let at = offset;
  if (direction < 0) while (isWord(at - 1)) at -= 1;
  else while (isWord(at)) at += 1;
  return at;
}

// Text of a selection as one line: hyphenated line breaks joined, whitespace collapsed.
export function normalizeQuote(text) {
  return String(text || "").replace(/(\w)-\s*\n\s*(\w)/g, "$1$2").replace(/\s+/g, " ").trim();
}

function encodeGeometry(rects, style) {
  return `%%rca ${style === "underline" ? `${UNDERLINE_MARK} ` : ""}${encodeRects(rects)}%%`;
}

function decodeGeometry(text) {
  const body = String(text || "").trim();
  const underline = body.startsWith(`${UNDERLINE_MARK} `);
  return { style: underline ? "underline" : "highlight", rects: decodeRects(underline ? body.slice(UNDERLINE_MARK.length + 1) : body) };
}

// --- rendering ------------------------------------------------------------------------------

function safeInline(text) {
  return String(text || "").replace(/%%/g, "%").replace(/\s+/g, " ").trim();
}

export function renderAnnotation({ id, color, style, pageLabel, rects, quote, comment, citekey }) {
  const link = `[↗](${readerUri(citekey, id)})`;
  const geometry = encodeGeometry(rects, style);
  const note = String(comment || "").trim();
  if (!note) {
    const dot = annotationColor(color)?.dot || NO_COLOR_DOT;
    return `- ${dot} ${safeInline(quote)} · p. ${pageLabel} ${link} ${geometry} ^${id}`;
  }
  const lines = [`> [!highlight${color ? `|${color}` : ""}] p. ${pageLabel} · ${link} ${geometry}`];
  for (const line of String(quote || "").trim().split("\n")) lines.push(`> ${line}`.trimEnd());
  lines.push(">");
  note.split("\n").forEach((line, index) => lines.push(`> ${index === 0 ? `${COMMENT_MARK} ` : ""}${line}`.trimEnd()));
  lines.push("", `^${id}`);
  return lines.join("\n");
}

// --- parsing --------------------------------------------------------------------------------

function sectionRange(lines, heading) {
  const start = headingIndex(lines, heading);
  if (start < 0) return null;
  const next = lines.findIndex((line, index) => index > start && /^#{1,2}\s/.test(line));
  return { heading: start, start: start + 1, end: next < 0 ? lines.length : next };
}

function colorFromDot(dot) {
  return ANNOTATION_COLORS.find((color) => color.dot === dot)?.id || "";
}

// Every annotation in a note, with the lines it occupies ([start, end)).
export function parseAnnotations(markdown) {
  const lines = String(markdown || "").split("\n");
  const found = [];
  const comments = sectionRange(lines, ANNOTATIONS_HEADING);
  if (comments) {
    for (let index = comments.start; index < comments.end; index += 1) {
      const header = lines[index].match(CALLOUT);
      if (!header) continue;
      const start = index;
      const body = [];
      while (index + 1 < comments.end && /^>/.test(lines[index + 1])) {
        index += 1;
        body.push(lines[index].replace(/^>\s?/, ""));
      }
      let look = index + 1;
      while (look < comments.end && lines[look].trim() === "") look += 1;
      const idMatch = look < comments.end ? lines[look].match(BLOCK_ID) : null;
      if (!idMatch) continue;
      index = look;
      const commentAt = body.findIndex((line) => line.startsWith(COMMENT_MARK));
      const quoteLines = commentAt < 0 ? body : body.slice(0, commentAt);
      const commentLines = commentAt < 0 ? [] : [body[commentAt].slice(COMMENT_MARK.length).trim(), ...body.slice(commentAt + 1)];
      const { style, rects } = decodeGeometry((header[2].match(/%%(?:rca|mmscholar) ([^%]*)%%/) || [])[1]);
      found.push({
        id: idMatch[1], kind: "comment", color: (header[1] || "").trim().toLowerCase(), style,
        pageLabel: (header[2].match(/p\.\s*([^\s·]+)/) || [])[1] || "",
        rects, page: rects[0]?.page ?? null, quote: quoteLines.join("\n").trim(),
        comment: commentLines.join("\n").trim(), start, end: look + 1
      });
    }
  }
  const highlights = sectionRange(lines, HIGHLIGHTS_HEADING);
  if (highlights) {
    for (let index = highlights.start; index < highlights.end; index += 1) {
      const match = lines[index].match(LINE);
      if (!match) continue;
      const { style, rects } = decodeGeometry(match[5]);
      found.push({
        id: match[6], kind: "highlight", color: colorFromDot(match[1]), style, pageLabel: match[3],
        rects, page: rects[0]?.page ?? null, quote: match[2].trim(), comment: "", start: index, end: index + 1
      });
    }
  }
  return found;
}

// --- editing --------------------------------------------------------------------------------

// Inserts lines at the end of a section, creating it before "My notes" when missing (Annotations
// before Highlights). Comment callouts are separated by a blank line; highlight lines form one
// tight list.
function appendToSection(lines, heading, blockLines, { tight }) {
  const range = sectionRange(lines, heading);
  if (!range) {
    const before = heading === ANNOTATIONS_HEADING ? [HIGHLIGHTS_HEADING, MY_NOTES_HEADING] : [MY_NOTES_HEADING];
    const anchors = before.map((name) => headingIndex(lines, name)).filter((index) => index >= 0);
    const at = anchors.length > 0 ? Math.min(...anchors) : lines.length;
    const lead = at > 0 && lines[at - 1].trim() !== "" ? [""] : [];
    lines.splice(at, 0, ...lead, `## ${heading}`, "", ...blockLines, ...(at < lines.length ? [""] : []));
    return;
  }
  lines[range.heading] = `## ${heading}`;
  let end = range.end;
  while (end > range.start && lines[end - 1].trim() === "") end -= 1;
  const gap = end === range.start || !tight ? [""] : [];
  const trailing = range.end < lines.length && end === range.end ? [""] : [];
  lines.splice(end, 0, ...gap, ...blockLines, ...trailing);
}

// Removes a section whose body has become empty.
function dropEmptySection(lines, heading) {
  const range = sectionRange(lines, heading);
  if (!range || lines.slice(range.start, range.end).some((line) => line.trim() !== "")) return;
  lines.splice(range.heading, range.end - range.heading);
}

export function addAnnotationToNote(markdown, annotation) {
  const lines = String(markdown).split("\n");
  const block = renderAnnotation(annotation).split("\n");
  const isComment = Boolean(String(annotation.comment || "").trim());
  appendToSection(lines, isComment ? ANNOTATIONS_HEADING : HIGHLIGHTS_HEADING, block, { tight: !isComment });
  return lines.join("\n");
}

export function removeAnnotationFromNote(markdown, id) {
  const lines = String(markdown).split("\n");
  const annotation = parseAnnotations(markdown).find((candidate) => candidate.id === id);
  if (!annotation) throw new Error(`Annotation ^${id} was not found.`);
  let { start, end } = annotation;
  if (annotation.kind === "comment") {
    if (end < lines.length && lines[end].trim() === "") end += 1;
    else if (start > 0 && lines[start - 1].trim() === "") start -= 1;
  }
  lines.splice(start, end - start);
  dropEmptySection(lines, annotation.kind === "comment" ? ANNOTATIONS_HEADING : HIGHLIGHTS_HEADING);
  return lines.join("\n");
}

// `changes` may set color, style and/or comment. Adding a comment moves a highlight into Annotations;
// clearing it moves the annotation back to Highlights.
export function updateAnnotationInNote(markdown, id, changes, citekey) {
  const annotation = parseAnnotations(markdown).find((candidate) => candidate.id === id);
  if (!annotation) throw new Error(`Annotation ^${id} was not found.`);
  const next = { ...annotation, ...changes, citekey };
  const nextKind = String(next.comment || "").trim() ? "comment" : "highlight";
  if (nextKind !== annotation.kind) return addAnnotationToNote(removeAnnotationFromNote(markdown, id), next);
  const lines = String(markdown).split("\n");
  lines.splice(annotation.start, annotation.end - annotation.start, ...renderAnnotation(next).split("\n"));
  return lines.join("\n");
}
