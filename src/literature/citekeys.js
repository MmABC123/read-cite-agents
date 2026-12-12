import { pinyin } from "pinyin-pro";
import { splitAuthorName } from "./entries.js";

const CJK = /[㐀-鿿]/;

// Citekeys are family name + year + first title word ("schwartz2012refining", "lin2023manxing"),
// with a, b, c… on the rare remaining collisions. The title word keeps different papers by the
// same surname in the same year apart — common with Chinese surnames (wang2020, li2021…).
// Existing keys are never regenerated: Word citations and [@key] links depend on them.
export function citekeyBase({ authors = [], editors = [], title = "", year = "" }) {
  const person = authors[0] || editors[0] || "";
  const fourDigitYear = String(year || "").match(/\d{4}/)?.[0] || "nd";
  if (!person) {
    // Without a person, the title's first word leads the key and is not repeated after the year.
    return `${titleWord(title) || "anon"}${fourDigitYear}`;
  }
  const { family: last, given } = splitAuthorName(person);
  const family = CJK.test(last) ? chineseSurname(last, given) : asciiKey(last.split(/\s+/)[0]);
  return `${family || "anon"}${fourDigitYear}${titleWord(title)}`;
}

export const COMPOUND_SURNAMES = ["欧阳", "司马", "上官", "诸葛", "东方", "皇甫", "尉迟", "公孙", "慕容", "令狐", "夏侯", "长孙", "宇文", "司徒", "端木", "独孤", "南宫", "西门"];

// Surnames are read as surnames: 曾 → zeng, 单 → shan, 解 → xie (not ceng, dan, jie).
// Names written in one piece ("林晓雨", "欧阳修") take their first one or two characters.
function chineseSurname(last, given) {
  const surname = given ? last : COMPOUND_SURNAMES.find((compound) => last.startsWith(compound) && last.length > 2) || last.slice(0, 1);
  return romanize(pinyin(surname, { surname: "all", toneType: "none", type: "array" }).join(""));
}

// Leading words that say nothing about the topic.
const TITLE_STOPWORDS = new Set([
  "a", "an", "the", "on", "of", "in", "into", "for", "to", "and", "or", "from", "with", "at", "by",
  "about", "toward", "towards", "between", "among", "beyond", "under", "via", "vs", "is", "are", "do", "does"
]);
const CJK_TITLE_PREFIXES = ["试论", "浅论", "浅析", "浅谈", "略论", "关于", "基于", "论"];

// First meaningful title word, romanized: "The Refined Theory…" → "refined", "价值观与幸福感" → "jiazhi".
// Chinese titles give the pinyin of their first two characters.
export function titleWord(title) {
  for (const token of String(title || "").match(/[\u3400-\u9fff]+|[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []) {
    if (CJK.test(token)) {
      const prefix = CJK_TITLE_PREFIXES.find((candidate) => token.startsWith(candidate) && token.length > candidate.length + 1);
      // Romanized as a whole so polyphones follow their word (重要 → zhongyao, 重庆 → chongqing).
      const syllables = pinyin(token.slice(prefix ? prefix.length : 0), { toneType: "none", type: "array" });
      return romanize(syllables.slice(0, 2).join(""));
    }
    const word = asciiKey(token);
    if (word.length > 1 && !/^\d+$/.test(word) && !TITLE_STOPWORDS.has(word)) return word;
  }
  return "";
}

export function generateCitekey(item, existingKeys) {
  const taken = new Set(Array.from(existingKeys || [], (key) => String(key).toLowerCase()));
  const base = citekeyBase(item);
  if (!taken.has(base)) return base;
  for (let index = 1; ; index += 1) {
    const candidate = `${base}${suffix(index)}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export function isValidCitekey(key) {
  return /^[a-z0-9][a-z0-9_-]*$/i.test(String(key || ""));
}

function asciiKey(text) {
  return romanize(CJK.test(text) ? pinyin(text, { toneType: "none", type: "array" }).join("") : String(text));
}

function romanize(text) {
  return String(text).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// 1 → a, 26 → z, 27 → aa
function suffix(index) {
  let result = "";
  for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) {
    result = String.fromCharCode(97 + ((n - 1) % 26)) + result;
  }
  return result;
}
