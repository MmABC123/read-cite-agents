import { pinyin } from "pinyin-pro";
import { COMPOUND_SURNAMES } from "./citekeys.js";
import { splitAuthorName } from "./entries.js";

// A reference in Chinese can carry its English version, for citing it in an English-language
// paper: the authors in pinyin, and the English title, journal and publisher the work itself
// prints (most Chinese journals print an English title and abstract). They are kept next to the
// Chinese fields, under the same names with "-en". A style in English then cites the work in
// English, with "(in Chinese)" after the title (citations.js itemsForStyle); a style in Chinese
// keeps the Chinese.
//
// These fields are not in ITEM_FIELDS, so changing a reference's type keeps them.
export const ENGLISH_FIELDS = {
  "authors-en": { field: "authors", list: true, hint: "One per line, e.g. Lin, Xiaoyu. Left empty: the pinyin of the authors", about: "The authors' names in English, as the work prints them (\"Lin, Xiaoyu\")." },
  "title-en": { field: "title", hint: "The English title the work prints", about: "The English title the work itself prints (a Chinese journal article's English title, above its English abstract)." },
  "container-title-en": { field: "container-title", hint: "As the journal writes its English name", about: "The English name of the journal or book it appeared in, as that journal or book writes it." },
  "publisher-en": { field: "publisher", hint: "The publisher's English name", about: "The publisher's English name, as it writes it." }
};

const CJK = /[㐀-鿿]/;

// The English fields a reference of this type has: those whose Chinese field the type shows.
export function englishFieldsFor(type) {
  return Object.keys(ENGLISH_FIELDS).filter((field) => type.fields.includes(ENGLISH_FIELDS[field].field));
}

// A Chinese name in pinyin, as "Family, Given": "林晓雨" → "Lin, Xiaoyu", "欧阳修" → "Ouyang, Xiu",
// "曾, 国藩" → "Zeng, Guofan". Surnames are read as surnames (曾 Zeng, 单 Shan). Other names stay.
export function pinyinName(name) {
  const { family, given } = splitAuthorName(name);
  if (!CJK.test(family)) return String(name);
  const surname = given ? family : COMPOUND_SURNAMES.find((compound) => family.startsWith(compound) && family.length > 2) || family.slice(0, 1);
  const rest = given || family.slice(surname.length);
  const familyPinyin = capitalize(pinyin(surname, { surname: "all", toneType: "none", type: "array" }).join(""));
  return rest ? `${familyPinyin}, ${capitalize(joinSyllables(pinyin(rest, { toneType: "none", type: "array" })))}` : familyPinyin;
}

// A place name in pinyin: "北京" → "Beijing". Text without Chinese characters stays.
export function pinyinPlace(place) {
  const text = String(place ?? "");
  if (!CJK.test(text)) return text;
  return capitalize(joinSyllables(pinyin(text.replace(/[市省县区]$/, ""), { toneType: "none", type: "array" })));
}

// Syllables written as one word, with an apostrophe where a syllable starting with a vowel would
// run into the one before (Jia'an, not Jiaan).
function joinSyllables(syllables) {
  return syllables.map((syllable, index) => (index > 0 && /^[aoe]/.test(syllable) ? `'${syllable}` : syllable)).join("");
}

function capitalize(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

// A registry record in English for a work in Chinese (Crossref often has only the English title,
// authors and journal of a Chinese article) → { english, rest }: the record's title, authors,
// journal and publisher as the English version, and its other fields. Names in capitals
// ("XU, Kepeng") are written as names ("Xu, Kepeng"). Null when the record is in Chinese.
export function englishFromRecord(data) {
  if (!data?.title || CJK.test(data.title)) return null;
  const rest = { ...data };
  const english = {};
  for (const [field, definition] of Object.entries(ENGLISH_FIELDS)) {
    const value = data[definition.field];
    delete rest[definition.field];
    if (Array.isArray(value) ? value.length === 0 : !String(value ?? "").trim()) continue;
    english[field] = Array.isArray(value) ? value.map(nameCase) : value;
  }
  delete rest.language;
  return { english, rest };
}

function nameCase(name) {
  return String(name).split(/,\s*/).map((part) => (/^[A-Z][A-Z'-]+$/.test(part) ? part.charAt(0) + part.slice(1).toLowerCase() : part)).join(", ");
}
