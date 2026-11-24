// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { providerConfig } from "../src/ai/providers.js";
import { renderItemNote } from "../src/literature/itemNote.js";
import { buildProfilePrompt, profileForAgent, countryName, profileLine, profileProperties, profileSourceText, hasProfile, hasCurrentProfile, normalizeProfile, placeProfileSection, renderProfile, profileNames, PROFILE_VERSION } from "../src/literature/searchProfile.js";

const fulltext = [
  "---", "source: x.pdf", "---",
  "<!-- page 1 -->", "# Values and well-being", "<!-- image -->",
  "<!-- page 2 -->", "Personal values predict well-being across 32 countries, as shown in Table 1.",
  "<!-- page 3 -->", "The effect was strongest for openness to change (r = .21).",
  "<!-- page 4 -->", "Our use of student samples may limit generalizability.",
  "## References", "Schwartz, S. H. (1992). Universals in the content and structure of values.",
  "## Appendix A", "Item wording."
].join("\n");

const raw = {
  kind: "empirical-quantitative",
  question: " Do values predict well-being? ",
  theory: ["Schwartz value theory", "Schwartz value theory"],
  concepts: ["personal values", "well-being"],
  included_studies: 2,
  studies: [
    { label: "Study 1", design: "cross-sectional survey", population: "students", countries: ["Israel"], n: 227, measures: ["SVS (44 items)"], analysis: "regression", page: 2 },
    { label: "Study 2", design: "experiment", population: "not reported", countries: ["United States", "Israel"], n: "120", measures: ["SVS (44 items)"], analysis: "", page: null }
  ],
  moderators: ["age"],
  mediators: [],
  answers: ["Do personal values relate to well-being?", " Do personal values relate to well-being? ", "Is openness to change linked to happiness?"],
  relations: [{ relation: "personal values → well-being (moderated by age)", page: 2 }, { relation: "", page: 3 }],
  findings: [{ claim: "Openness to change related most strongly to well-being.", page: "3" }],
  method_issues: [{ issue: "centres value ratings on each person's mean to correct for scale use", page: 2 }],
  sections: [{ title: "Introduction", pages: "1 - 2", topics: "Values and well-being across countries." }, { title: "", pages: "", topics: "" }],
  in_passing: [{ topic: "notes that student samples may limit generalizability", page: 4 }, { topic: "no page here", page: null }],
  synonyms: ["value priorities", "价值观"],
  broader: ["personality and individual differences", "subjective well-being research"]
};

test("the profile's source text drops the reference list and image placeholders but keeps an appendix", () => {
  const text = profileSourceText(fulltext);
  assert.ok(!text.includes("Universals in the content"), "references gone");
  assert.ok(text.includes("Item wording."), "appendix kept");
  assert.ok(!text.includes("<!-- image -->"));
  assert.ok(text.includes("<!-- page 3 -->"), "page markers kept");
  const prompt = buildProfilePrompt({ entry: { citekey: "a2020", title: "Values", year: 2020 }, fulltext });
  assert.match(prompt, /nearest "<!-- page N -->" marker/);
  assert.match(prompt, /ANY question the paper holds evidence on/);
  assert.match(prompt, /in_passing: topics the paper touches on only briefly/);
  assert.match(prompt, /Every "page" is the number in the nearest/);
  assert.match(prompt, /Title: Values\nYear: 2020/);
});

test("normalizeProfile cleans the model's profile", () => {
  const profile = normalizeProfile(raw);
  assert.equal(profile.question, "Do values predict well-being?");
  assert.deepEqual(profile.theory, ["Schwartz value theory"]);
  assert.equal(profile.studies[1].n, 120);
  assert.deepEqual(profile.studies[1].countries, ["USA", "Israel"]);
  assert.deepEqual(profile.answers, ["Do personal values relate to well-being?", "Is openness to change linked to happiness?"], "trimmed, each once");
  assert.deepEqual(profile.relations, [{ relation: "personal values → well-being (moderated by age)", page: 2 }], "empty ones dropped");
  assert.deepEqual(profile.findings, [{ claim: "Openness to change related most strongly to well-being.", page: 3 }]);
  assert.deepEqual(profile.sections, [{ title: "Introduction", pages: "1-2", topics: "Values and well-being across countries." }]);
  assert.deepEqual(profile.in_passing[1], { topic: "no page here", page: null });
  assert.deepEqual(profile.broader, ["personality and individual differences", "subjective well-being research"]);
  const old = normalizeProfile({ kind: "theoretical", question: "Why?" });
  assert.deepEqual([old.answers, old.relations, old.findings, old.method_issues, old.sections, old.in_passing, old.broader], [[], [], [], [], [], [], []], "a profile without the card's fields still normalises");
  assert.equal(normalizeProfile({ kind: "poem" }).kind, "other");
  assert.equal(profile.included_studies, null, "only reviews include studies");
  assert.equal(normalizeProfile({ kind: "meta-analysis", included_studies: 27 }).included_studies, 27);
});

test("profileProperties gives the filterable fields, without empty ones", () => {
  const profile = normalizeProfile(raw);
  const properties = profileProperties(profile, { model: "haiku", date: "2026-11-08" });
  assert.deepEqual(properties["profile-design"], ["cross-sectional survey", "experiment"]);
  assert.deepEqual(properties["profile-countries"], ["Israel", "USA"]);
  assert.deepEqual(properties["profile-population"], ["students"], "\"not reported\" is left out");
  assert.deepEqual(properties["profile-n"], [227, 120]);
  assert.deepEqual(properties["profile-measures"], ["SVS (44 items)"]);
  assert.ok(!("profile-mediators" in properties) && !("profile-k" in properties));
  assert.ok(hasProfile(properties) && !hasProfile({}));
  assert.equal(properties["profile-version"], PROFILE_VERSION);
  assert.ok(hasCurrentProfile(properties), "a new profile is current");
  assert.ok(hasProfile({ "profile-kind": "theoretical" }) && !hasCurrentProfile({ "profile-kind": "theoretical" }), "a profile without a version is from the first format");
  assert.equal(profileLine("a2020", "Smith 2020", properties), "- a2020 (Smith 2020): empirical-quantitative · cross-sectional survey, experiment · Israel, USA · N 227, 120 · SVS (44 items) · concepts: personal values, well-being");
});

test("the profile goes into the note after the abstract, is replaced on regenerating, and reads back for the Agent", () => {
  const profile = normalizeProfile(raw);
  const body = renderProfile(profile, "a2020", { model: "haiku", date: "2026-11-08" });
  assert.match(body, /^%% AI search profile: helps AI search find this paper, made by AI \(haiku, 2026-11-08\) from the full text\. Its findings are pointers/);
  assert.match(body, /### Questions it answers\n- Do personal values relate to well-being\?\n- Is openness/);
  assert.match(body, /### Main findings\n- Openness to change related most strongly to well-being\. \(\[p\. 3\]\(obsidian:\/\/rca-pdf\?key=a2020&page=3\)\)/);
  assert.match(body, /### Sections\n- \*\*Introduction\*\* \(\[pp\. 1–2\]\(obsidian:\/\/rca-pdf\?key=a2020&page=1\)\): Values and well-being/);
  assert.match(body, /### In passing\n- notes that student samples may limit generalizability \(\[p\. 4\]\(obsidian:[^)]*\)\)\n- no page here\n/);
  assert.match(body, /### Method issues\n- centres value ratings/);
  assert.match(body, /### Broader terms\npersonality and individual differences · subjective well-being research$/);
  assert.match(body, /- \*\*Study 1\*\*: cross-sectional survey · Israel · N = 227 · students \(\[p\. 2\]\(obsidian:\/\/rca-pdf\?key=a2020&page=2\)\)/);
  assert.match(body, /### Moderators and mediators\n- Moderators: age/);
  assert.ok(!/^## /m.test(body), "only ### subheadings, so the section ends at the next ##");

  const note = renderItemNote({ citekey: "a2020", title: "Values" }, { abstract: "An abstract.", sections: "## Annotations\n\n- a highlight" });
  const withProfile = placeProfileSection(note, body);
  const order = ["## Abstract", "## AI search profile", "## Annotations", "## My notes"].map((heading) => withProfile.indexOf(heading));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  const again = placeProfileSection(withProfile, "Replaced.");
  assert.equal(again.match(/## AI search profile/g).length, 1);
  assert.match(again, /## AI search profile\n\nReplaced\.\n/);

  const agent = profileForAgent(withProfile);
  assert.ok(!agent.includes("%%") && !agent.includes("obsidian://"));
  assert.match(agent, /- \*\*Study 1\*\*: cross-sectional survey · Israel · N = 227 · students \[p\. 2\]/);
  assert.match(agent, /- \*\*Introduction\*\* \[pp\. 1–2\]: Values/, "a page range reads back too");
  assert.deepEqual(profileNames(agent), ["personal values", "well-being", "value priorities", "价值观"], "synonym hints still come from concepts and also-called, not broader terms");
  assert.equal(profileForAgent(note), "");
});

test("AI search profiles use their own model, the main one when it is empty", () => {
  assert.equal(providerConfig({ claudeModel: "sonnet", claudeProfileModel: "haiku" }, undefined, { role: "profiles" }).model, "haiku");
  assert.equal(providerConfig({ claudeModel: "sonnet", claudeProfileModel: "" }, undefined, { role: "profiles" }).model, "sonnet");
  assert.equal(providerConfig({ claudeModel: "sonnet", claudeProfileModel: "haiku", claudeAgentModel: "opus" }, undefined, { role: "agent" }).model, "opus");
});

test("country names get one spelling each", () => {
  assert.deepEqual(["United States", "U.S.", "United Kingdom", "China", "Korea", "Nepal"].map(countryName), ["USA", "USA", "UK", "China", "South Korea", "Nepal"]);
});
