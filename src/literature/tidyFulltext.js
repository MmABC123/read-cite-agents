// Tidies a converted full text (fulltext.js) when its AI search profile is made (searchProfiles.js), without
// ever changing its words, so quotes still check against it and its page markers stay put:
//   - rules: hyphens lost at line ends are put back ("meanlevel" → "mean-level", when the paper
//     itself writes "mean-level" at least as often), and page numbers and lines repeated at the
//     top or bottom of many pages ("Vol:.(1234567890)") are taken out;
//   - the AI: Docling gives every heading the same level (##), so the profile's AI, which reads the
//     whole paper anyway, also gives each heading its level (title 1, sections 2, a study's Method
//     3…) or 0 for a line that isn't a heading, which becomes plain text.
// sameText checks the result: apart from the lines taken out, only hyphens and the headings' #s may
// differ. A tidied full text has `tidied: "<date>"` in its properties; when it is converted again,
// retidy does the same again, with the headings' levels taken from the old file, without the AI.

const HEADING_LINE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const PAGE_MARKER = /^<!-- page (\d+) -->$/;
// Headings deeper than this are kept at it.
const MAX_LEVEL = 4;
// A joined word shorter than this is never hyphenated.
const MIN_JOINED = 6;
// Lines at each end of a page that are looked at for page numbers and running heads.
const EDGE_LINES = 2;
// A line is a running head when it is at the edge of at least this share of the pages (and 3).
const RUNNING_SHARE = 0.4;
// Running heads are left alone if taking them out would remove more than this share of the text.
const MAX_REMOVED_SHARE = 0.03;

// The note's frontmatter and generated comment, kept as they are, and its body.
export function splitNote(text) {
  const value = String(text || "");
  const match = value.match(/^---\n[\s\S]*?\n---\n(?:\s*%%[\s\S]*?%%[ \t]*\n)?/);
  return match ? { head: match[0], body: value.slice(match[0].length) } : { head: "", body: value };
}

// --- rules ---------------------------------------------------------------------------------------

// Puts back the hyphens lost when a hyphenated word was joined at a line end: a word that the text
// also writes with a hyphen, at least as often, gets the hyphen where the text puts it. Only "-"
// is inserted, so every letter and its case stay. → { body, count }.
export function restoreHyphens(body) {
  const text = String(body || "");
  const hyphenated = new Map(); // joined, lower case → { total, splits: Map(position → count) }
  // The character before a word is matched (not looked behind at): lookbehinds fail on older iOS.
  for (const [, , first, second] of text.matchAll(/(^|[^\w-])([A-Za-z]+)-([A-Za-z]+)(?![\w-])/g)) {
    const key = (first + second).toLowerCase();
    if (key.length < MIN_JOINED) continue;
    const entry = hyphenated.get(key) || { total: 0, splits: new Map() };
    entry.total += 1;
    entry.splits.set(first.length, (entry.splits.get(first.length) || 0) + 1);
    hyphenated.set(key, entry);
  }
  if (hyphenated.size === 0) return { body: text, count: 0 };
  // A word in a path, an address or a file name ("/wellbeing", "wellbeing.org") is left alone.
  const word = /(^|[^\w./@-])([A-Za-z]+)(?![\w-]|\.\w)/g;
  const joined = new Map();
  for (const match of text.matchAll(word)) {
    const key = match[2].toLowerCase();
    if (hyphenated.has(key)) joined.set(key, (joined.get(key) || 0) + 1);
  }
  let count = 0;
  const result = text.replace(word, (all, before, found) => {
    const entry = hyphenated.get(found.toLowerCase());
    if (!entry || entry.total < joined.get(found.toLowerCase())) return all;
    const at = [...entry.splits].sort((a, b) => b[1] - a[1])[0][0];
    count += 1;
    return `${before}${found.slice(0, at)}-${found.slice(at)}`;
  });
  return { body: result, count };
}

function isFurnitureCandidate(line) {
  return line && !PAGE_MARKER.test(line) && !line.startsWith("<!--") && !line.startsWith("|") && !line.startsWith("$$");
}

// Takes out page numbers and running heads: a bare number at the top or bottom of pages (when 3 or
// more pages have one), and a line of text at the top or bottom of many pages (digits ignored, so
// "Vol 12" and "Vol 13" count as one). Headings are never taken out. → { body, removed: [line] }.
export function removePageFurniture(body) {
  const lines = String(body || "").split("\n");
  const pages = []; // [{ edges: [index] }]
  let current = null;
  const close = () => {
    if (!current) return;
    const filled = current.lines.filter((index) => isFurnitureCandidate(lines[index].trim()));
    current.edges = [...new Set([...filled.slice(0, EDGE_LINES), ...filled.slice(-EDGE_LINES)])];
    pages.push(current);
  };
  lines.forEach((line, index) => {
    if (PAGE_MARKER.test(line.trim())) {
      close();
      current = { lines: [] };
    } else if (current) {
      current.lines.push(index);
    }
  });
  close();
  if (pages.length < 3) return { body: lines.join("\n"), removed: [] };

  const numbers = [];
  const running = new Map(); // key → { pages: Set, indices: [] }
  pages.forEach((page, pageIndex) => {
    for (const index of page.edges) {
      const line = lines[index].trim();
      if (/^\d{1,4}$/.test(line)) {
        numbers.push({ index, pageIndex });
        continue;
      }
      if (HEADING_LINE.test(line) || !/\p{L}/u.test(line) || line.length > 120) continue;
      const key = line.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ");
      const entry = running.get(key) || { pages: new Set(), indices: [] };
      entry.pages.add(pageIndex);
      entry.indices.push(index);
      running.set(key, entry);
    }
  });
  const drop = new Set();
  if (new Set(numbers.map(({ pageIndex }) => pageIndex)).size >= 3) for (const { index } of numbers) drop.add(index);
  const heads = [...running.values()].filter((entry) => entry.pages.size >= Math.max(3, RUNNING_SHARE * pages.length)).flatMap((entry) => entry.indices);
  const total = lines.join("\n").length;
  if (heads.reduce((sum, index) => sum + lines[index].length, 0) <= MAX_REMOVED_SHARE * total) for (const index of heads) drop.add(index);

  const removed = [...drop].sort((a, b) => a - b).map((index) => lines[index].trim());
  const kept = lines.filter((_, index) => !drop.has(index)).join("\n").replace(/\n{3,}/g, "\n\n");
  return { body: kept, removed };
}

// The rules' tidying. → { body, hyphens, removed, kept (the body with only the lines taken out) }.
export function tidyByRules(body) {
  const furniture = removePageFurniture(body);
  const hyphens = restoreHyphens(furniture.body);
  return { body: hyphens.body, hyphens: hyphens.count, removed: furniture.removed, kept: furniture.body };
}

// --- headings ------------------------------------------------------------------------------------

// The body's headings, in order: [{ n (1-based), level, text, page, line (0-based) }].
export function headingList(body) {
  const headings = [];
  let page = null;
  String(body || "").split("\n").forEach((line, index) => {
    const marker = line.trim().match(PAGE_MARKER);
    if (marker) {
      page = Number(marker[1]);
      return;
    }
    const heading = line.match(HEADING_LINE);
    if (heading) headings.push({ n: headings.length + 1, level: heading[1].length, text: heading[2].trim(), page, line: index });
  });
  return headings;
}

// The headings as listed in the profile prompt: "H3 (p. 2): Method".
export function headingPromptList(headings) {
  return headings.map(({ n, text, page }) => `H${n}${page ? ` (p. ${page})` : ""}: ${text}`).join("\n");
}

// The AI's [{ n, level }] → one level per heading, in order (a heading it left out, or gave no
// usable level, keeps its own), or null when fewer than half the headings got one.
export function headingLevels(headings, answer) {
  if (!Array.isArray(answer) || headings.length === 0) return null;
  const levels = headings.map((heading) => heading.level);
  const given = new Set();
  for (const item of answer) {
    const n = item?.n;
    const level = item?.level;
    if (!Number.isInteger(n) || n < 1 || n > headings.length || !Number.isInteger(level) || level < 0) continue;
    levels[n - 1] = level;
    given.add(n);
  }
  return given.size * 2 >= headings.length ? levels : null;
}

// The body with each heading at its level (one integer per heading, in order; 0 makes it plain
// text). → the body, or null when the levels don't fit the headings.
export function applyHeadingLevels(body, levels) {
  const headings = headingList(body);
  if (!Array.isArray(levels) || levels.length !== headings.length || headings.length === 0) return null;
  if (!levels.every((level) => Number.isInteger(level) && level >= 0)) return null;
  const lines = String(body).split("\n");
  headings.forEach((heading, index) => {
    const level = Math.min(levels[index], MAX_LEVEL);
    lines[heading.line] = level === 0 ? heading.text : `${"#".repeat(level)} ${heading.text}`;
  });
  return lines.join("\n");
}

// Whether two bodies say the same: they may differ only in hyphens, headings' #s and spacing.
export function sameText(a, b) {
  const words = (text) => String(text || "").split("\n").map((line) => line.replace(/^#{1,6}\s+/, "")).join(" ").replace(/-/g, "").replace(/\s+/g, " ").trim();
  return words(a) === words(b);
}

function normalHeading(text) {
  return String(text || "").toLowerCase().replace(/^#{1,6}\s+/, "").replace(/[\s-]+/g, " ").trim();
}

// The new body's headings at the levels the old (tidied) body gave the same lines, matched in order:
// a heading that is plain text in the old body becomes plain text; one not found keeps its level.
export function transferHeadingLevels(oldBody, newBody) {
  const old = String(oldBody || "").split("\n").map((line) => {
    const heading = line.match(HEADING_LINE);
    return { key: normalHeading(heading ? heading[2] : line), level: heading ? heading[1].length : 0 };
  });
  const headings = headingList(newBody);
  if (headings.length === 0) return String(newBody);
  let from = 0;
  const levels = headings.map((heading) => {
    const key = normalHeading(heading.text);
    const found = old.findIndex((line, index) => index >= from && line.key === key);
    if (found < 0) return heading.level;
    from = found + 1;
    return old[found].level;
  });
  return applyHeadingLevels(newBody, levels) ?? String(newBody);
}

// The head with `tidied: "<date>"` in its frontmatter.
export function markTidied(head, date) {
  const line = `tidied: "${date}"`;
  if (/^tidied:.*$/m.test(head)) return head.replace(/^tidied:.*$/m, line);
  return head.replace(/\n---\n/, `\n${line}\n---\n`);
}

// When a full text was tidied ("2026-11-14"), or "".
export function tidiedDate(text) {
  return splitNote(text).head.match(/^tidied:\s*"?([^"\n]*?)"?\s*$/m)?.[1] || "";
}

// A full text converted again, tidied as its old version was: the rules, and the old headings'
// levels. → the new body (unchanged when the result doesn't check out).
export function retidy(oldText, newBody) {
  const tidy = tidyByRules(newBody);
  const result = transferHeadingLevels(splitNote(oldText).body, tidy.body);
  return sameText(tidy.kept, result) ? result : String(newBody);
}
