// Checking the citations in a passage the researcher wrote, for the Agent (recall.js). The papers to
// read are the ones the passage cites, so nothing is screened or searched for: each citation is
// matched to the library by its authors and year (mcp/inTextCitations.js), each cited paper is read
// whole for the sentences that cite it, and the answer gives the verdicts. Everything here is pure;
// recall.js runs it.

import { VERDICTS, citedSentences, matchCitation } from "../mcp/inTextCitations.js";
import { documentHeading, paperText } from "./researchAgent.js";

// Asked only of a message that holds in-text citations: is it a check of them, or a question that
// happens to cite something (which needs the whole library)?
export const TASK_SCHEMA = {
  type: "object",
  properties: { task: { type: "string", enum: ["check", "other"] } },
  required: ["task"],
  additionalProperties: false
};

export const CHECK_SCHEMA = {
  type: "object",
  properties: {
    sentences: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sentence: { type: "integer" },
          verdict: { type: "string", enum: ["accurate", "overclaimed", "out of context", "not found", "contradicted"] },
          reason: { type: "string" },
          correction: { type: "string" },
          passages: {
            type: "array",
            items: {
              type: "object",
              properties: { page: { type: ["integer", "null"] }, quote: { type: "string" }, point: { type: "string" } },
              required: ["page", "quote", "point"],
              additionalProperties: false
            }
          }
        },
        required: ["sentence", "verdict", "reason", "correction", "passages"],
        additionalProperties: false
      }
    }
  },
  required: ["sentences"],
  additionalProperties: false
};

export function buildTaskPrompt({ question, conversation = "" }) {
  return [
    "A researcher sent the message below to an assistant that has their reference library. The message contains in-text citations. Say what it asks for.",
    "check: they want the citations in it checked against the papers cited: whether a sentence is accurate, supported by its source, overstated, or cites the right work. A passage with citations and nothing else is a check too.",
    "other: anything else, including a question about the topic, finding more or other papers, or explaining, translating or rewriting the passage without asking whether its citations hold.",
    conversation,
    `## Message\n${question}`
  ].filter(Boolean).join("\n\n");
}

// The passage's citations matched to the library → {
//   sentences  the cited sentences: [{ number, text, before }], `before` the uncited one before it
//   citations  each distinct citation: { text, status, papers, near } (matchCitation's status)
//   papers     the papers to read: [{ document, sentences }], sentences the numbers citing it
// }. A citation that fits several papers, or whose other authors differ, takes them all: reading
// them tells which one is meant.
export function citationTargets(passage, documents) {
  const all = citedSentences(passage);
  const sentences = [];
  const citations = new Map();
  const papers = new Map();
  all.forEach((sentence, index) => {
    if (!sentence.citations.length) return;
    const number = sentences.length + 1;
    const before = all[index - 1];
    sentences.push({ number, text: sentence.text, before: before && !before.citations.length ? before.text : "" });
    for (const citation of sentence.citations) {
      const key = `${citation.names.join("|").toLowerCase()}|${citation.etAl}|${citation.year}`;
      if (!citations.has(key)) {
        const match = matchCitation(citation, documents);
        citations.set(key, { text: citation.text, status: match.status, papers: match.reference ? [match.reference] : match.references || [], near: match.near || [] });
      }
      for (const document of citations.get(key).papers) {
        const paper = papers.get(document.id) || { document, sentences: [] };
        if (!paper.sentences.includes(number)) paper.sentences.push(number);
        papers.set(document.id, paper);
      }
    }
  });
  return { sentences, citations: [...citations.values()], papers: [...papers.values()] };
}

const sentenceLine = (sentence) => `${sentence.number}. ${sentence.text}${sentence.before ? `\n   (The sentence before it, with no citation: "${sentence.before}")` : ""}`;

// One cited paper, whole, with the sentences that cite it.
export function buildCheckPrompt({ document, sentences, question, maxChars }) {
  return [
    "You check sentences a researcher wrote against a paper they cite. Read the whole paper below, then judge each numbered sentence against it. Judge only from this paper's text, not from memory.",
    `verdict, one per sentence: ${VERDICTS} Where a sentence cites several works, judge the part this paper is cited for. A sentence before it with no citation may rest on the same source.`,
    "reason: one to three sentences on what the paper says and how the sentence compares, naming the exact word or step that goes too far, if any. For \"not found\", say what the paper does say that comes closest; if the paper was cut for length, say that too.",
    "correction: the sentence reworded, in its own language, to what the paper supports; \"\" when the verdict is accurate.",
    "passages: the 1 to 4 passages the verdict rests on, the most decisive first; for \"not found\", the closest ones, if any. page = the number in the nearest \"<!-- page N -->\" marker above it (null if none); quote = 5 to 12 consecutive words copied exactly from it, in its own language, with no ellipsis and no brackets, semicolons or double quotes inside; point = one sentence on what it says.",
    "Write reason and point in the language the researcher addresses you in.",
    `## The researcher's message\n${question}`,
    `## Sentences citing this paper\n${sentences.map(sentenceLine).join("\n")}`,
    `## Paper: ${documentHeading(document)}\n\n${paperText(document, maxChars)}`
  ].join("\n\n");
}

const named = (documents) => documents.map((document) => `[${document.id}] ${documentHeading(document)}`).join("; ");

function citationLine(citation) {
  const cite = `(${citation.text})`;
  if (citation.status === "found") return `- ${cite} → ${named(citation.papers)}`;
  if (citation.status === "ambiguous") return `- ${cite} → fits several papers in the library, all checked: ${named(citation.papers)}`;
  if (citation.status === "mismatch") return `- ${cite} → no exact match; checked against the same first author and year, whose other authors differ: ${named(citation.papers)}`;
  return `- ${cite} → NOT IN THE LIBRARY${citation.near.length ? `; the same first author a year off: ${named(citation.near)}` : ""}`;
}

// The answer, from the readings. `checks`: [{ document, results: [{ sentence, verdict, reason,
// correction, passages }] }], passages with their quotes checked; `abstracts`: cited papers with no
// full text; `unread`: [{ document, reason }]. `cite` writes a passage's citation (recall.js).
export function buildCheckAnswerPrompt({ question, conversation = "", targets, checks, abstracts, unread, cite, webRule = "" }) {
  const result = (document, item) => [
    `- Sentence ${item.sentence}: ${item.verdict}. ${item.reason}`,
    item.correction ? `  Suggested wording: ${item.correction}` : "",
    ...item.passages.map((passage) => `  - ${cite(document.id, passage)} ${passage.point}`),
    item.passages.length ? "" : "  (no passage confirmed in the paper's text: say that this verdict has no quote behind it)"
  ].filter(Boolean).join("\n");
  return [
    "The researcher asked for the citations in their passage to be checked. Each cited paper in their library was read whole; report the result from the readings below. Reply in the language they address you in.",
    "Start with the overall answer in a sentence. Then, for each cited sentence and source: the verdict, why, and the evidence, and, unless it is accurate, a corrected sentence. With only one citation, keep it to a few short paragraphs. Where a sentence cites several works, also say whether together they support it. Answer anything else the message asks for.",
    "Cite the evidence by copying the citation given with the passage, exactly: [citekey, p. N, \"quote\"]. Use nothing else on the cited papers: no other papers from the library, and nothing from memory.",
    "A citation that is not in the library cannot be checked: say so, and that adding the reference to Read Cite + Agents would let it be checked; if a similar one is named, ask whether that is the one meant. A citation that fits several papers is ambiguous: say so plainly, name the papers, say which one the sentence most likely means, and leave the others out of the corrected sentence. A paper with only an abstract can be judged on the abstract alone: say that, cite it as [citekey], and that converting its PDF to Markdown would allow a full check.",
    webRule,
    conversation,
    `## The researcher's message\n${question}`,
    `## Cited sentences\n${targets.sentences.map(sentenceLine).join("\n")}`,
    `## Citations\n${targets.citations.map(citationLine).join("\n")}`,
    checks.length ? `## Readings\n${checks.map(({ document, results }) => `### ${documentHeading(document)}\n${results.map((item) => result(document, item)).join("\n")}`).join("\n\n")}` : "",
    abstracts.length ? `## Cited papers with only an abstract\n${abstracts.map((document) => `### ${documentHeading(document)} (cite as [${document.id}])\n${document.abstract}`).join("\n\n")}` : "",
    unread.length ? `## Cited papers that could not be checked\n${unread.map(({ document, reason }) => `- [${document.id}] ${documentHeading(document)}: ${reason}`).join("\n")}` : ""
  ].filter(Boolean).join("\n\n");
}
