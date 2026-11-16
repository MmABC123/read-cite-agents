import { REFERENCE_ATTACHMENTS_FOLDER } from "../constants.js";

// Files ↔ reference links. An item's frontmatter holds `pdf: "[[References/PDFs/<citekey>.pdf]]"`;
// PDFs are named after their citekey so a lost link can be recovered from the filename alone.
// Other files (Word documents) are attachments, kept under their own name in
// References/Attachments/<citekey>/ and listed in `attachments: ["[[…]]", …]`.

export function pdfLink(vaultPath) {
  return `[[${vaultPath}]]`;
}

// "[[path|alias]]", "[[path#page=3]]" or a bare path → "path".
export function linkTarget(value) {
  const text = String(value || "").trim();
  const inner = text.startsWith("[[") && text.endsWith("]]") ? text.slice(2, -2) : text;
  return inner.split("|")[0].split("#")[0].trim();
}

export function attachmentFolder(citekey) {
  return `${REFERENCE_ATTACHMENTS_FOLDER}/${citekey}`;
}

// "pdf", "word" (.docx: converted to Markdown), "old-word" (.doc: Docling can't read it) or null.
export function attachmentKind(name) {
  const extension = String(name || "").toLowerCase().split(".").pop();
  return { pdf: "pdf", docx: "word", doc: "old-word" }[extension] || null;
}

// A file name safe for the vault: no path separators or characters Obsidian links can't hold.
export function safeFileName(name) {
  return String(name || "attachment").replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim() || "attachment";
}
