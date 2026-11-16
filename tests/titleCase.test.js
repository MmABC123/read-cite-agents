// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { joinTokens, keepSet, looksLikeTitleCase, restoredWords, toSentenceCase, toTitleCase, wordKey } from "../src/literature/titleCase.js";

const sentence = (title, keep) => joinTokens(toSentenceCase(title, keepSet(keep)).tokens);
const title = (text, keep) => joinTokens(toTitleCase(text, keepSet(keep)).tokens);

test("title case becomes sentence case, keeping acronyms, names and the word after a colon", () => {
  assert.equal(sentence("Value Orientations and Mental Health: A Theoretical Review"), "Value orientations and mental health: A theoretical review");
  assert.equal(sentence("Personal Value Priorities and Life Satisfaction in Europe: The Moderating Role of Socioeconomic Development"),
    "Personal value priorities and life satisfaction in Europe: The moderating role of socioeconomic development");
  assert.equal(sentence("Testing PTSD Symptoms After COVID-19 Using the iPhone in the USA"), "Testing PTSD symptoms after COVID-19 using the iPhone in the USA");
  assert.equal(sentence("Self-Knowledge Accuracy and Cross-Cultural Adjustment"), "Self-knowledge accuracy and cross-cultural adjustment");
  assert.equal(sentence("An Overview of the Schwartz Theory of Basic Values", ["Schwartz"]), "An overview of the Schwartz theory of basic values");
  assert.equal(sentence("Why Do People Help? A Meta-Analysis of Prosocial Behavior"), "Why do people help? A meta-analysis of prosocial behavior");
  assert.equal(sentence("iPhone Use and Well-Being"), "iPhone use and well-being", "a mixed-case first word keeps its form");
});

test("titles that need no conversion are left exactly as they are", () => {
  for (const text of ["Personal values across cultures", "Value orientations in Europe and the USA", "“慢行”通勤更轻松吗?——步行时间的作用", ""]) {
    const result = toSentenceCase(text, keepSet());
    assert.equal(result.converted, false, text);
    assert.equal(joinTokens(result.tokens), text);
  }
  assert.equal(looksLikeTitleCase("Changing Personal Values Through Value-Manipulation Tasks"), true);
  assert.equal(looksLikeTitleCase("Changing personal values through value-manipulation tasks"), false);
});

test("all-caps titles are lowercased except kept names", () => {
  assert.equal(sentence("VALUE PRIORITIES IN EUROPE: A REVIEW"), "Value priorities in Europe: A review");
});

test("each word records what the conversion suggested, and restored words can be learned", () => {
  const { tokens } = toSentenceCase("Life Satisfaction in Scandinavia: The Role of Welfare", keepSet());
  const words = tokens.filter((token) => token.original !== undefined);
  assert.deepEqual(words.filter((token) => token.changed).map((token) => token.original), ["Satisfaction", "Scandinavia:", "Role", "Welfare"]);
  const scandinavia = words.find((token) => token.original === "Scandinavia:");
  assert.equal(scandinavia.suggested, "scandinavia:");
  scandinavia.text = scandinavia.original;
  assert.equal(joinTokens(tokens), "Life satisfaction in Scandinavia: The role of welfare");
  assert.deepEqual(restoredWords(tokens), ["Scandinavia"]);
  assert.equal(wordKey("“Europe:”"), "europe");
});

test("sentence case becomes APA title case", () => {
  assert.equal(title("Value orientations and mental health: A theoretical review of PTSD in Europe"), "Value Orientations and Mental Health: A Theoretical Review of PTSD in Europe");
  assert.equal(title("the role of self-knowledge in the iPhone era"), "The Role of Self-Knowledge in the iPhone Era");
  assert.equal(toTitleCase("价值观研究", keepSet()).converted, false);
});
