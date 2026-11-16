// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { citedReferences, linkedCitekeys, referenceEntries, referenceKey, referenceList } from "../src/literature/citationLinks.js";

const fulltext = [
  "---", "source: x", "---",
  "<!-- page 1 -->", "# A paper", "As Elster et al. (2026) argue, values matter. References to come.",
  "## REFERENCES", "<!-- page 9 -->", "|", ".",
  "- Elster, A., Bardi, A., & Roccas, S. (2026). On being better-  than-  average in values. British Journal of Social Psychology, 65 (3).",
  "- Roccas, S., Sagiv, L., & Elster, A. (2014). Traits, values, and the self-  concept. Journal of Personality, 82, 144-157. https://  doi.  org/  10.  1111/  jopy.  12041",
  "- Bardi, A., & Schwartz, S. H. (2003). Values and behavior: Strength and structure of relations.",
  "  Personality and Social Psychology Bulletin, 29, 1207-1220.",
  "## Appendix", "- Bardi, A. (2009). The structure of intraindividual value change. Not a reference."
].join("\n");

const library = [
  { citekey: "self2027", authors: ["Me, Myself"], year: 2027, title: "A paper" },
  { citekey: "elster2026being", authors: ["Elster, Andrey"], year: 2026, title: "On being better than average in values" },
  { citekey: "roccas2013integrating", authors: ["Roccas, Sonia"], year: 2013, title: "Integrating content and structure aspects of the self", doi: "10.1111/jopy.12041" },
  { citekey: "bardi2003values", authors: ["Bardi, Anat"], year: 2003, title: "Values and behavior: Strength and structure of relations" },
  { citekey: "bardi2009structure", authors: ["Bardi, Anat"], year: 2009, title: "The structure of intraindividual value change" },
  { citekey: "elster2025other", authors: ["Elster, Andrey"], year: 2026, title: "Another paper by the same author in the same year" }
].map(referenceKey);

test("the reference list runs from its heading to an appendix, one entry per item with its continuation", () => {
  const list = referenceList(fulltext);
  assert.match(list, /^## REFERENCES/);
  assert.ok(!list.includes("intraindividual"));
  const entries = referenceEntries(list);
  assert.equal(entries.length, 3);
  assert.match(entries[2], /relations\. Personality and Social Psychology Bulletin/);
  assert.equal(referenceList("# Paper\n\nNo list."), "");
});

test("a reference is cited by DOI, or by family name, year and title start in one entry", () => {
  assert.deepEqual(citedReferences(fulltext, library, "self2027"), ["bardi2003values", "elster2026being", "roccas2013integrating"]);
  assert.deepEqual(citedReferences(fulltext, library, "elster2026being"), ["bardi2003values", "roccas2013integrating"], "not itself");
});

test("cites links read back as citekeys", () => {
  assert.deepEqual(linkedCitekeys(["[[elster2026being]]", "[[ReadCiteAgents/References/Items/sagiv2022.md|Sagiv]]"]), ["elster2026being", "sagiv2022"]);
  assert.deepEqual(linkedCitekeys(undefined), []);
});
