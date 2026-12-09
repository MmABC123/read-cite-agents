// Small text and date helpers shared across the plugin. Nothing here touches Obsidian, so tests and
// the MCP server can use them too.

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };

// HTML or XML text → plain text: named (&amp;, &nbsp;…), decimal (&#39;) and hex (&#x2019;) entities
// decoded in one pass, so "&amp;lt;" stays "&lt;". Unknown or invalid entities are kept as written.
export function decodeEntities(text) {
  return String(text ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] !== "#") return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
    const number = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return Number.isInteger(number) && number >= 0 && number <= 0x10ffff ? String.fromCodePoint(number) : whole;
  });
}

const pad = (value) => String(value).padStart(2, "0");

// Dates in the researcher's own time zone (not UTC, which is a day behind in the early morning in
// Asia). `date` defaults to now.

// "2026-12-09"
export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// "2026-12-09 07:30"
export function localMinute(date = new Date()) {
  return `${localDate(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// "2026-12-09T07:30:05", to the second, so references added the same day keep their order.
export function localDateTime(date = new Date()) {
  return `${localDate(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

// "2026-12-09 0730", for file names (no colon, which some systems don't allow in them).
export function fileStamp(date = new Date()) {
  return `${localDate(date)} ${pad(date.getHours())}${pad(date.getMinutes())}`;
}
