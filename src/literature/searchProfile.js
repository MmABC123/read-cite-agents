import { fulltextBody } from "./paperChat.js";
import { headingPromptList } from "./tidyFulltext.js";
import { ABSTRACT_HEADING, ANNOTATIONS_HEADING, HIGHLIGHTS_HEADING, MY_NOTES_HEADING, headingIndex, readSection, replaceSection } from "./itemNote.js";

// AI search profiles: an index entry for one paper, made by the AI from the full text: what kind of paper
// it is, what it studies, its studies' designs, samples, countries and measures, its theory,
// concepts, moderators and mediators, and other names for its concepts. A profile says what a paper is
// about and how it was done, never what it found: it tells the Agent (read_profiles) which papers to
// read, and the answer has to come from reading them. The filterable fields go into the reference
// note's properties (profile-*), for a Base; the whole profile into its "## AI search profile" section.

export const PROFILE_HEADING = "AI search profile";
export const PROFILE_PREFIX = "profile-";
// The comment a profile section starts with.
export const PROFILE_MARKER = "%% AI search profile";
// Past this the full text is cut (~60k tokens): a profile needs the method, not a book.
export const MAX_PROFILE_CHARS = 200000;

export const PROFILE_KINDS = [
  "empirical-quantitative", "empirical-qualitative", "mixed-methods", "meta-analysis", "systematic-review",
  "narrative-review", "theoretical", "methodological", "book", "chapter", "other"
];
const REVIEW_KINDS = new Set(["meta-analysis", "systematic-review", "narrative-review"]);

const strings = { type: "array", items: { type: "string" } };

export const PROFILE_SCHEMA = {
  type: "object",
  properties: {
    kind: { type: "string", enum: PROFILE_KINDS },
    question: { type: "string" },
    theory: strings,
    concepts: strings,
    included_studies: { type: ["integer", "null"] },
    studies: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          design: { type: "string" },
          population: { type: "string" },
          countries: strings,
          n: { type: ["integer", "null"] },
          measures: strings,
          analysis: { type: "string" },
          page: { type: ["integer", "null"] }
        },
        required: ["label", "design", "population", "countries", "n", "measures", "analysis", "page"],
        additionalProperties: false
      }
    },
    moderators: strings,
    mediators: strings,
    synonyms: strings,
    headings: {
      type: "array",
      items: { type: "object", properties: { n: { type: "integer" }, level: { type: "integer" } }, required: ["n", "level"], additionalProperties: false }
    }
  },
  required: ["kind", "question", "theory", "concepts", "included_studies", "studies", "moderators", "mediators", "synonyms", "headings"],
  additionalProperties: false
};

// The paper text a profile is made from: the full text without its reference list and image
// placeholders, cut at MAX_PROFILE_CHARS.
export function profileSourceText(fulltext) {
  let text = fulltextBody(fulltext).replace(/^<!-- image -->\s*$/gm, "");
  const references = text.search(/^#{1,3}\s*(references|bibliography|literature cited|works cited|参考文献)\s*$/im);
  if (references > text.length * 0.4) {
    // Keep what follows the reference list when it is an appendix or supplement.
    const after = text.slice(references).search(/^#{1,3}\s*(appendix|supplementa|supporting information|附录)/im);
    text = text.slice(0, references) + (after > 0 ? text.slice(references + after) : "");
  }
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  return text.length > MAX_PROFILE_CHARS ? `${text.slice(0, MAX_PROFILE_CHARS)}\n\n[… the rest of the text was cut for length …]` : text;
}

// `headings` (tidyFulltext.js headingList) are the full text's headings, which the AI gives levels
// in the same answer (its "headings"), so the full text can be tidied (searchProfiles.js).
export function buildProfilePrompt({ entry, fulltext, headings = [] }) {
  const text = profileSourceText(fulltext);
  const hasPages = /<!-- page \d+ -->/.test(text);
  const rules = [
    "You write an AI search profile: an index entry that helps find this academic paper by what it studies and how. It records what the paper is about and how it was done, never what it found: no results, effect sizes, conclusions or evaluations. Write it in English whatever the paper's language.",
    "Use only the paper text below; never guess. When something doesn't apply to this kind of paper, leave it empty (\"\", [] or null). When an empirical study doesn't report something, write \"not reported\" (or null for a number).",
    `kind: one of ${PROFILE_KINDS.join(", ")}. A paper reporting new data is empirical (quantitative, qualitative or mixed) even when it also reviews the literature; a review of studies with a statistical synthesis is a meta-analysis.`,
    "question: the research question or aim in one or two sentences: what the paper asks, not what it answers.",
    "theory: the named theories or frameworks the paper builds on. concepts: its 3 to 8 key constructs.",
    `studies: one entry per study (label "Study 1", "Study 2"…; a single-study paper has one entry labelled "Study"); [] for theoretical papers and narrative reviews. These fields are filtered on in a table, so keep them short and standard. design: 2 to 5 words, e.g. "cross-sectional survey", "longitudinal survey (3 waves, 2 years)", "time-lagged survey", "experiment", "quasi-experiment", "diary study", "interviews", "secondary analysis of the World Values Survey"; details go in analysis. population: at most 8 words, e.g. "adults from an online panel", "university students", "adults aged 60+". countries: short common names (USA, UK, China, Germany). n: the analysed sample size. measures: one entry per instrument: its name, then its abbreviation (when it has one) and number of items in parentheses, e.g. "Portrait Values Questionnaire, revised (PVQ-RR, 57 items)", "Rosenberg Self-Esteem Scale (RSES, 10 items)"; no reliabilities, response scales, framings or descriptions, written the same way in every study that uses it; statistics such as Hedges' g are not measures. analysis: the main analyses, one sentence, without results. page: ${hasPages ? "the number in the nearest \"<!-- page N -->\" marker above where the study's method is described" : "null (this text has no page markers)"}. For a meta-analysis or systematic review, one entry with design "meta-analysis" or "systematic review", n the total number of participants (null if not given), included_studies the number of studies or samples included, and measures only the instruments the review itself names for its key constructs ([] otherwise).`,
    "moderators and mediators: the variables tested as moderators or mediators (not whether they turned out to matter); [] when none.",
    "synonyms: 5 to 12 other names the literature uses for the key concepts (e.g. \"above-average effect\" for the better-than-average effect), then the usual Chinese translations of the main concepts, so a search in either language finds the paper.",
    headings.length
      ? `headings: the full text was converted from a PDF, which often loses its headings' levels; they are listed under "Headings" as H1 to H${headings.length}. Give each its level: one {n, level} per listed heading, in order, n its number (H7 → 7), all ${headings.length} of them. Decide from where each one sits in the paper, not from its words alone: the same "Method" or "Results and Discussion" is a subsection under a study but a main section in a paper without studies. 1 for the paper's title; 2 for its main sections (Introduction, Method, Study 1, General Discussion, References, Appendix); 3 for their subsections (a study's Method, Results, Discussion); 4 for anything below that (Participants, Measures, Procedure under a study's Method). Follow the paper's numbering when it has one (2 → 2, 2.1 → 3, 2.1.1 → 4), and in a paper with one study its Method and Results are 2. 0 for a line that is not a heading: a running head, a journal name, an author or affiliation, a figure or table label, a sentence or a fragment of one.`
      : "headings: [] (the full text has no headings)."
  ];
  return [
    rules.join("\n"),
    `## Paper\nTitle: ${entry.title || entry.citekey}${entry.authors?.length ? `\nAuthors: ${entry.authors.join("; ")}` : ""}${entry.year ? `\nYear: ${entry.year}` : ""}${entry.container ? `\nPublished in: ${entry.container}` : ""}${entry.type ? `\nType: ${entry.type}` : ""}`,
    `## Full text\n${text}`,
    ...(headings.length ? [`## Headings\n${headingPromptList(headings)}`] : []),
    "Now return the profile as JSON."
  ].join("\n\n");
}

// Country names as the model may write them → one spelling each, so a filter finds them all.
const COUNTRY_NAMES = {
  "united states": "USA", "united states of america": "USA", "us": "USA", "u.s.": "USA", "u.s.a.": "USA", "america": "USA",
  "united kingdom": "UK", "great britain": "UK", "britain": "UK", "u.k.": "UK", "england": "UK",
  "people's republic of china": "China", "prc": "China", "mainland china": "China",
  "south korea": "South Korea", "republic of korea": "South Korea", "korea": "South Korea",
  "the netherlands": "Netherlands", "holland": "Netherlands", "russian federation": "Russia"
};
export function countryName(name) {
  const value = String(name || "").trim();
  return COUNTRY_NAMES[value.toLowerCase()] || value;
}

// The model's profile → a clean profile (every field present, trimmed, deduplicated).
export function normalizeProfile(raw = {}) {
  const text = (value) => String(value ?? "").trim();
  const list = (value) => [...new Set((Array.isArray(value) ? value : []).map(text).filter(Boolean))];
  const number = (value) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Math.round(Number(value)) : null);
  const kind = PROFILE_KINDS.includes(raw.kind) ? raw.kind : "other";
  return {
    kind,
    question: text(raw.question),
    theory: list(raw.theory),
    concepts: list(raw.concepts),
    // Only reviews include studies; an empirical paper's own studies are in studies.
    included_studies: REVIEW_KINDS.has(kind) ? number(raw.included_studies) : null,
    studies: (Array.isArray(raw.studies) ? raw.studies : []).map((study, index) => ({
      label: text(study?.label) || `Study ${index + 1}`,
      design: text(study?.design),
      population: text(study?.population),
      countries: list((Array.isArray(study?.countries) ? study.countries : []).map(countryName)),
      n: number(study?.n),
      measures: list(study?.measures),
      analysis: text(study?.analysis),
      page: number(study?.page)
    })),
    moderators: list(raw.moderators),
    mediators: list(raw.mediators),
    synonyms: list(raw.synonyms)
  };
}

const KIND_LABELS = {
  "empirical-quantitative": "Empirical, quantitative",
  "empirical-qualitative": "Empirical, qualitative",
  "mixed-methods": "Mixed methods",
  "meta-analysis": "Meta-analysis",
  "systematic-review": "Systematic review",
  "narrative-review": "Narrative review",
  theoretical: "Theoretical",
  methodological: "Methodological",
  book: "Book",
  chapter: "Chapter",
  other: "Other"
};

const unique = (values) => [...new Set(values.filter((value) => value && value !== "not reported"))];

// The profile's filterable fields, as reference-note properties (empty ones left out).
export function profileProperties(profile, { model = "", date = "" } = {}) {
  const studies = profile.studies;
  const properties = {
    "profile-kind": profile.kind,
    "profile-design": unique(studies.map((study) => study.design)),
    "profile-countries": unique(studies.flatMap((study) => study.countries)),
    "profile-population": unique(studies.map((study) => study.population)),
    "profile-n": studies.map((study) => study.n).filter((n) => n !== null),
    "profile-k": profile.included_studies,
    "profile-measures": unique(studies.flatMap((study) => study.measures)),
    "profile-theory": profile.theory,
    "profile-concepts": profile.concepts,
    "profile-moderators": profile.moderators,
    "profile-mediators": profile.mediators,
    "profile-model": model,
    "profile-date": date
  };
  return Object.fromEntries(Object.entries(properties).filter(([, value]) => !(value === null || value === "" || (Array.isArray(value) && value.length === 0))));
}

// The profile as the note's "## AI search profile" section (its body, without the heading). Subheadings are ###, so
// the section ends at the next ## heading. A study's page links to where its method is described.
export function renderProfile(profile, citekey, { model = "", date = "" } = {}) {
  const made = [model, date].filter(Boolean).join(", ");
  const lines = [`${PROFILE_MARKER}: helps AI search find this paper (what it studies and how), made by AI${made ? ` (${made})` : ""} from the full text. It holds no findings: read the paper for those. Making it again replaces this section. %%`, ""];
  const head = [`**Kind:** ${KIND_LABELS[profile.kind] || profile.kind}`];
  if (profile.studies.length > 1) head.push(`${profile.studies.length} studies`);
  if (profile.included_studies) head.push(`${profile.included_studies} studies included`);
  lines.push(head.join(" · "));
  if (profile.theory.length) lines.push(`**Theory:** ${profile.theory.join(" · ")}`);
  if (profile.concepts.length) lines.push(`**Concepts:** ${profile.concepts.join(" · ")}`);
  const section = (title, body) => {
    if (body.length) lines.push("", `### ${title}`, ...body);
  };
  section("Question", profile.question ? [profile.question] : []);
  section("Studies", profile.studies.flatMap((study) => {
    const facts = [study.design, study.countries.join(", "), study.n !== null ? `N = ${study.n}` : "", study.population].filter(Boolean).join(" · ");
    const link = study.page ? ` ([p. ${study.page}](obsidian://rca-pdf?key=${encodeURIComponent(citekey)}&page=${study.page}))` : "";
    return [
      `- **${study.label}**: ${facts}${link}`,
      ...(study.measures.length ? [`    - Measures: ${study.measures.join(" · ")}`] : []),
      ...(study.analysis ? [`    - Analysis: ${study.analysis}`] : [])
    ];
  }));
  section("Moderators and mediators", [
    ...(profile.moderators.length ? [`- Moderators: ${profile.moderators.join(" · ")}`] : []),
    ...(profile.mediators.length ? [`- Mediators: ${profile.mediators.join(" · ")}`] : [])
  ]);
  section("Also called", profile.synonyms.length ? [profile.synonyms.join(" · ")] : []);
  return lines.join("\n");
}

// Puts the profile section into a reference note: replaces it when there is one, otherwise adds it
// after the abstract (before the annotations, highlights or the researcher's notes).
export function placeProfileSection(markdown, body) {
  const lines = String(markdown).split("\n");
  if (headingIndex(lines, PROFILE_HEADING) >= 0) return replaceSection(markdown, PROFILE_HEADING, body);
  const before = [ANNOTATIONS_HEADING, HIGHLIGHTS_HEADING, MY_NOTES_HEADING].map((heading) => headingIndex(lines, heading)).find((index) => index >= 0);
  if (before === undefined && headingIndex(lines, ABSTRACT_HEADING) < 0) return replaceSection(markdown, PROFILE_HEADING, body);
  const at = before ?? lines.length;
  const prefix = at > 0 && lines[at - 1].trim() !== "" ? [""] : [];
  lines.splice(at, 0, ...prefix, `## ${PROFILE_HEADING}`, "", String(body).trim(), "");
  return lines.join("\n");
}

// A reference note's profile section, as the Agent reads it: the comment dropped, page links turned
// back into [p. N]. "" without a profile.
export function profileForAgent(note) {
  const section = readSection(note, PROFILE_HEADING);
  if (!section) return "";
  return section
    .replace(/%%[\s\S]*?%%/g, "")
    .replace(/\(\[(pp?\.\s*[\d–-]+)\]\(obsidian:\/\/rca-pdf\?[^)]*\)\)/g, "[$1]")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// One line of the profile matrix (read_profiles without ids), from the note's profile-* properties.
export function profileLine(id, byline, properties = {}) {
  const list = (key) => (Array.isArray(properties[key]) ? properties[key] : properties[key] ? [properties[key]] : []).join(", ");
  const parts = [
    properties["profile-kind"],
    list("profile-design"),
    list("profile-countries"),
    list("profile-n") ? `N ${list("profile-n")}` : "",
    properties["profile-k"] ? `k ${properties["profile-k"]}` : "",
    list("profile-measures"),
    list("profile-concepts") ? `concepts: ${list("profile-concepts")}` : ""
  ].filter(Boolean);
  return `- ${id}${byline ? ` (${byline})` : ""}: ${parts.join(" · ")}`;
}

// A profile's names for its concepts (the agent's profile text): its concepts and its "also called"
// names, as one group (search's synonym hints).
export function profileNames(profileText) {
  const text = String(profileText || "");
  const concepts = text.match(/^\*\*Concepts:\*\*\s*(.+)$/m)?.[1] || "";
  const also = text.match(/^### Also called\n(.+)$/m)?.[1] || "";
  return [...new Set([concepts, also].join(" · ").split(/\s*·\s*/).map((name) => name.trim()).filter(Boolean))];
}

// Whether a note has a profile (by its properties).
export function hasProfile(properties) {
  return Boolean(properties && properties["profile-kind"]);
}
