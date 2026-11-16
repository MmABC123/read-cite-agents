import { fulltextBody } from "./paperChat.js";

// Citation links inside the library: which other references a paper cites, found in its full
// text's reference list, written into its reference note as `cites: ["[[citekey]]"]`. Being links,
// they show in Obsidian's graph and backlinks ("cited by"), and the Agent sees both directions.
// Found without AI, so it costs nothing and runs over the whole library after full texts are
// converted and when references change (a newly added paper can be cited by papers already there).
//
// A reference counts as cited when its DOI is in the list, or when one entry of the list has its
// first author's family name, its year and the start of its title. Converted reference lists break
// words and spacing ("better-  than-  average", "doi.  org/  10.  1177"), so all of this is compared
// on letters and digits only.

export const CITES_KEY = "cites";
// Letters of a title's start that must be in the entry (its whole title when shorter).
const TITLE_LETTERS = 30;
const MIN_TITLE_LETTERS = 12;

export const letters = (text) => String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// The reference list of a full text ("" when there is none), up to an appendix or the end.
export function referenceList(fulltext) {
  const text = fulltextBody(fulltext);
  const heading = /^(?:#{1,3}\s*)?(?:references|bibliography|literature cited|works cited|reference list|参考文献)\s*[:：]?\s*$/gim;
  let start = -1;
  for (const match of text.matchAll(heading)) start = match.index;
  if (start < 0) return "";
  const rest = text.slice(start);
  const end = rest.slice(1).search(/^#{1,3}\s*(?:appendix|appendices|supplementa|supporting information|附录)/im);
  return end >= 0 ? rest.slice(0, end + 1) : rest;
}

// A reference list → its entries (a "- " list item, or a paragraph, each with its continuation lines).
export function referenceEntries(list) {
  const entries = [];
  let current = "";
  for (const line of String(list || "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || /^<!--.*-->$/.test(trimmed) || /^[|.]$/.test(trimmed)) {
      if (current) entries.push(current);
      current = "";
      continue;
    }
    if (/^([-*•]|\d+\.|\[\d+\])\s+/.test(trimmed)) {
      if (current) entries.push(current);
      current = trimmed.replace(/^([-*•]|\d+\.|\[\d+\])\s+/, "");
    } else {
      current = current ? `${current} ${trimmed}` : trimmed;
    }
  }
  if (current) entries.push(current);
  return entries.filter((entry) => entry.length > 20);
}

// What identifies a reference in someone else's list: { citekey, doi, family, year, title } in letters.
export function referenceKey(entry) {
  const first = String(entry.authors?.[0] || entry.editors?.[0] || "");
  const family = first.includes(",") ? first.split(",")[0] : first.split(/\s+/).pop();
  const title = letters(entry.title);
  return {
    citekey: entry.citekey,
    doi: letters(entry.doi),
    family: letters(family),
    year: String(entry.year || "").match(/\d{4}/)?.[0] || "",
    title: title.slice(0, TITLE_LETTERS)
  };
}

// The citekeys of `library` (reference keys) that a full text's reference list cites, `self` left out.
export function citedReferences(fulltext, library, self) {
  const list = referenceList(fulltext);
  if (!list) return [];
  const whole = letters(list);
  const entries = referenceEntries(list).map((entry) => ({ letters: letters(entry), year: entry.match(/\b(1[89]\d\d|20\d\d)\b/g) || [] }));
  const cited = [];
  for (const key of library) {
    if (key.citekey === self) continue;
    if (key.doi.length >= 10 && whole.includes(key.doi)) {
      cited.push(key.citekey);
      continue;
    }
    if (!key.year || key.title.length < MIN_TITLE_LETTERS) continue;
    const found = entries.some((entry) => entry.year.includes(key.year)
      && entry.letters.includes(key.title)
      && (!key.family || entry.letters.includes(key.family)));
    if (found) cited.push(key.citekey);
  }
  return cited.sort();
}

// "[[citekey]]" / "[[path/citekey|alias]]" links of a note's cites property → citekeys.
export function linkedCitekeys(value) {
  return (Array.isArray(value) ? value : value ? [value] : [])
    .map((link) => String(link).match(/\[\[([^\]|#]+)/)?.[1] || "")
    .map((target) => target.split("/").pop().replace(/\.md$/i, "").trim())
    .filter(Boolean);
}

// Updates every reference note's cites property from the full texts; only notes whose links
// changed are written. → { papers: notes changed, links: links in all }.
export async function updateCitationLinks(plugin) {
  const { app, references } = plugin;
  const entries = references.entries();
  const library = entries.map(referenceKey);
  let papers = 0;
  let links = 0;
  for (const entry of entries) {
    if (!entry.fulltext) continue;
    const cited = citedReferences(await app.vault.cachedRead(entry.fulltext), library, entry.citekey);
    links += cited.length;
    const current = linkedCitekeys(app.metadataCache.getFileCache(entry.file)?.frontmatter?.[CITES_KEY]).sort();
    if (current.length === cited.length && current.every((citekey, index) => citekey === cited[index])) continue;
    await app.fileManager.processFrontMatter(entry.file, (frontmatter) => {
      if (cited.length) frontmatter[CITES_KEY] = cited.map((citekey) => `[[${citekey}]]`);
      else delete frontmatter[CITES_KEY];
    });
    papers += 1;
  }
  return { papers, links };
}

// updateCitationLinks' result → the notice that reports it.
export function citationLinksSummary({ papers, links }) {
  return `Read Cite + Agents: ${links} citation link${links === 1 ? "" : "s"} between references${papers ? ` (${papers} note${papers === 1 ? "" : "s"} updated)` : ", nothing changed"}.`;
}
