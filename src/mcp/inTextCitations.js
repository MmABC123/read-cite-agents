// In-text citations in a pasted passage ("(Rivera & Okafor, 2019)", "Lindqvist et al. (2016)",
// "（林晓雨，2020）"): found sentence by sentence and matched to the reference library by first
// author, year and the number of authors, for check_citations (library.js) and the Agent's citation
// check (agent/citationCheck.js), which also share what the verdicts mean. Pure.

// The verdicts on a sentence whose claim is in the paper, and all of them.
export const VERDICTS_FOUND = "Accurate (the paper says this, as strongly and as widely); Overclaimed (the paper says less: causal wording for correlational or cross-sectional data, a general claim from one sample or study, a stronger verb than the paper uses (shows vs suggests), a conditional or partial finding stated without its condition); Out of context (the words are there but the context changes them: a hypothesis or prediction that was not supported, someone else's view the paper disputes, a speculation or future direction, another construct or population; or the paper only cites another work for it, a second-hand citation: name the original it cites); ";
export const VERDICTS = `${VERDICTS_FOUND}Not found (nothing in the paper says it, in any wording); Contradicted.`;

const YEAR = String.raw`(\d{4}[a-z]?|n\.\s?d\.|in press)`;
const NAME = String.raw`[\p{Lu}][\p{L}'’\-]+(?:\s+[\p{Lu}][\p{L}'’\-]+)?`;
const NARRATIVE = new RegExp(String.raw`(${NAME}(?:\s+et\s+al\.?|(?:,\s*${NAME})*,?\s+(?:and|&)\s+${NAME})?)\s+\(${YEAR}((?:,\s*${YEAR})*)(?:,\s*(pp?\.\s*[\d\-–]+))?\)`, "gu");
const PAREN = /[(（]([^()（）]*\d{4}[^()（）]*)[)）]/gu;
const PREFIX = /^(?:e\.g\.,?|i\.e\.,?|see(?:\s+also)?|cf\.|for\s+(?:a\s+)?(?:review|reviews|example|meta-analysis)s?,?\s*(?:see)?|as\s+cited\s+in|reviewed\s+in|but\s+see|如|参见|见)\s*/iu;
const ABBREVIATIONS = /(?:\bet al|\be\.g|\bi\.e|\bcf|\bvs|\bpp?|\bFig|\bNo|\bDr|\bProf|\bSt|\bVol|\bEd|\bEds|\bJr|\bSr|\b[A-Z])\.$/;

const fold = (name) => String(name || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’']/g, "").trim();

// "Lindqvist, Okafor, & Brandt" / "Lindqvist et al." / "张三等" → { names, etAl }.
export function authorNames(text) {
  let rest = String(text || "").trim();
  const etAl = /\bet\s+al\.?$|等$|等人$/u.test(rest);
  rest = rest.replace(/,?\s*\bet\s+al\.?$|等人?$/u, "").trim();
  const names = rest.split(/\s*,\s*&\s*|\s*,\s*and\s+|\s*,\s*|\s+&\s+|\s+and\s+|、|和|与|及/u).map((name) => name.trim()).filter(Boolean);
  return { names, etAl };
}

// One citation inside parentheses ("e.g., Lindqvist et al., 2016, p. 4") → citations (several when
// one author list has several years: "Rivera, 2012, 2013").
function parseCitation(part) {
  const text = part.trim().replace(PREFIX, "").trim();
  const match = text.match(new RegExp(String.raw`^(.+?)[,，]?\s*${YEAR}((?:\s*[,，]\s*${YEAR})*)(?:\s*[,，]\s*(pp?\.\s*[\d\-–]+|第?\s*\d+\s*页))?$`, "iu"));
  if (!match) return [];
  const authors = match[1].trim().replace(/[,，]$/, "");
  if (!/\p{L}/u.test(authors) || /\d/.test(authors)) return [];
  const years = [match[2], ...(match[3] || "").split(/[,，]/).map((year) => year.trim()).filter(Boolean)];
  return years.map((year) => ({ text: `${authors}, ${year}`, ...authorNames(authors), year, locator: match[match.length - 1] || "" }));
}

// A passage → its sentences, each with the citations in it and the sentence without them.
export function citedSentences(passage) {
  const text = String(passage || "").replace(/\s+/g, " ").trim();
  // Citations become placeholders first, so their periods ("et al.") don't end sentences. The
  // placeholder is \uE000<number>\uE000: a private-use character, which text never holds.
  const found = [];
  const hold = (citations, raw) => {
    found.push({ raw, citations });
    return `\uE000${found.length - 1}\uE000`;
  };
  let masked = text.replace(NARRATIVE, (raw, authors, year, more = "") => {
    const years = [year, ...more.split(",").map((value) => value.trim()).filter(Boolean)];
    return hold(years.map((value) => ({ text: `${authors}, ${value}`, ...authorNames(authors), year: value, locator: "", narrative: true })), raw);
  });
  masked = masked.replace(PAREN, (raw, inner) => {
    const citations = inner.split(/\s*[;；]\s*/).flatMap(parseCitation);
    return citations.length ? hold(citations, raw) : raw;
  });
  const sentences = [];
  let start = 0;
  for (let index = 0; index < masked.length; index += 1) {
    const char = masked[index];
    const end = /[。！？]/.test(char) || (/[.!?]/.test(char) && /\s/.test(masked[index + 1] || " ") && !ABBREVIATIONS.test(masked.slice(Math.max(0, index - 5), index + 1)) && (index + 1 >= masked.length || /[\s]["“‘(]?[\p{Lu}\p{Script=Han}\d\uE000]/u.test(masked.slice(index + 1, index + 4))));
    if (end || index === masked.length - 1) {
      const piece = masked.slice(start, index + 1).trim();
      if (piece) sentences.push(piece);
      start = index + 1;
    }
  }
  return sentences.map((piece) => {
    const ids = [...piece.matchAll(/\uE000(\d+)\uE000/g)].map((match) => Number(match[1]));
    const restore = (value, keep) => value.replace(/\uE000(\d+)\uE000/g, (all, id) => (keep ? found[Number(id)].raw : found[Number(id)].citations.filter((citation) => citation.narrative).map((citation) => citation.text.replace(/, [^,]+$/, "")).join("")));
    return {
      text: restore(piece, true),
      claim: restore(piece, false).replace(/\s+([,.;:!?])/g, "$1").replace(/\s{2,}/g, " ").trim(),
      citations: ids.flatMap((id) => found[id].citations)
    };
  });
}

// A library reference's authors' family names ("Rivera, Ana M." → "rivera"; "林晓雨" stays whole).
export function familyNames(reference) {
  return (reference.authors || []).map((name) => fold(String(name).split(",")[0]));
}

// How a citation's names fit a reference: 2 = its authors as cited (count and order), 1 = first
// author and year only, 0 = not it.
function fit(citation, reference) {
  const families = familyNames(reference);
  const cited = citation.names.map(fold);
  if (!families.length || !cited.length) return 0;
  const sameName = (a, b) => a === b || (/\p{Script=Han}/u.test(a + b) && (a.startsWith(b) || b.startsWith(a)));
  if (!sameName(families[0], cited[0])) return 0;
  const listed = cited.every((name, index) => families[index] && sameName(families[index], name));
  const count = citation.etAl ? families.length >= 3 : families.length === cited.length;
  return listed && count ? 2 : 1;
}

const yearOf = (year) => Number(String(year).match(/\d{4}/)?.[0]) || null;

// A citation → { status: "found" | "ambiguous" | "mismatch" | "missing", reference(s), near }.
// "mismatch": the first author and year fit but not the other authors; "near": the same first
// author a year off, for a "missing" one.
export function matchCitation(citation, references) {
  const year = yearOf(citation.year);
  const sameYear = references.filter((reference) => year && Number(reference.year) === year);
  const scored = sameYear.map((reference) => ({ reference, score: fit(citation, reference) })).filter((item) => item.score > 0);
  const best = scored.filter((item) => item.score === 2).map((item) => item.reference);
  if (best.length === 1) return { status: "found", reference: best[0] };
  if (best.length > 1) return { status: "ambiguous", references: best };
  const loose = scored.map((item) => item.reference);
  if (loose.length) return { status: "mismatch", references: loose };
  const near = references.filter((reference) => year && Math.abs(Number(reference.year) - year) <= 1 && fit({ ...citation, etAl: false, names: citation.names.slice(0, 1) }, reference) > 0);
  return { status: "missing", near };
}
