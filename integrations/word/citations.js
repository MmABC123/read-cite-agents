// Pure helpers for the Read Cite + Agents Cite task pane (no Office.js here, so tests can run them in Node).
//
// A citation is a Word field, like Zotero's and EndNote's:
//
//   { ADDIN RCA_CITE {"v":2,"cites":[{"key":"sagiv2022","locator":"12","label":"page"}],
//                           "items":{"sagiv2022":{…CSL-JSON…}},"plain":"(Sagiv, 2022, p. 12)"} }
//
// The field code carries the cited references (with locator, prefix and suffix), a copy of each
// reference's CSL data, and "plain", the text Read Cite + Agents last wrote into the field. The data lets a
// document refresh without the library (another computer, Obsidian closed, reference deleted);
// "plain" shows when the text was edited by hand since. Optional: "form" ("narrative" = Author
// (Year), "year" = (Year)) and "custom": true, set when the user chose to keep a hand edit, after
// which refreshes leave the text alone. Version 1 codes ({"v":1,"keys":[…]}) are still read.
//
// The bibliography is a field too, { ADDIN RCA_BIBL {"v":1} }, whose result spans the
// bibliography's paragraphs.

(function (root) {
  "use strict";

  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  // MMSCHOLAR_* / mmscholar-* (before the rename to Read Cite + Agents) and MMRAG_* / mmrag-* (before
  // the rename to MmScholar) are older names; documents written then still use them.
  const CITE_CODE = /^\s*ADDIN\s+(?:RCA|MMSCHOLAR|MMRAG)_CITE\s+(\{[\s\S]*\})\s*$/;
  const BIBLIOGRAPHY_CODE = /^\s*ADDIN\s+(?:RCA|MMSCHOLAR)_BIBL\b/;
  const OUR_FIELD = /^\s*ADDIN\s+(?:RCA|MMSCHOLAR|MMRAG)_/;
  const OUR_TAG = /^(?:rca|mmscholar|mmrag)-/;
  const CITE_FIELDS = ["key", "locator", "label", "prefix", "suffix"];
  const FORMS = new Set(["narrative", "year"]);

  // Citekeys or partial cite objects → [{ key, locator?, label?, prefix?, suffix? }] without empty
  // fields; a locator without a label counts as a page.
  function normalizeCites(list) {
    const cites = [];
    for (const entry of Array.isArray(list) ? list : []) {
      const source = typeof entry === "string" ? { key: entry } : entry || {};
      const cite = {};
      for (const name of CITE_FIELDS) {
        const value = typeof source[name] === "string" ? source[name].trim() : "";
        if (value) cite[name] = value;
      }
      if (!cite.key) continue;
      if (cite.locator && !cite.label) cite.label = "page";
      if (!cite.locator) delete cite.label;
      cites.push(cite);
    }
    return cites;
  }

  // citation: { cites, form?, plain?, custom? }; cites may be plain citekeys.
  function makeFieldCode(citation, items) {
    const cites = normalizeCites(citation.cites);
    const embedded = {};
    for (const { key } of cites) if (items && items[key]) embedded[key] = items[key];
    const data = { v: 2, cites };
    if (FORMS.has(citation.form)) data.form = citation.form;
    data.items = embedded;
    if (citation.plain) data.plain = citation.plain;
    if (citation.custom) data.custom = true;
    return ` ADDIN RCA_CITE ${JSON.stringify(data)} `;
  }

  // → { cites, keys, form, items, plain, custom } for our citation fields, null for any other field.
  function parseFieldCode(code) {
    const match = String(code || "").match(CITE_CODE);
    if (!match) return null;
    let data = {};
    try {
      data = JSON.parse(match[1]) || {};
    } catch {
      // Unreadable code: no cites, so the citation keeps its text.
    }
    const cites = normalizeCites(Array.isArray(data.cites) ? data.cites : Array.isArray(data.keys) ? data.keys.map(String) : []);
    return {
      cites,
      keys: Array.from(new Set(cites.map(({ key }) => key))),
      form: FORMS.has(data.form) ? data.form : "normal",
      items: data.items && typeof data.items === "object" ? data.items : {},
      plain: typeof data.plain === "string" ? data.plain : "",
      custom: data.custom === true
    };
  }

  function makeBibliographyCode() {
    return ` ADDIN RCA_BIBL ${JSON.stringify({ v: 1 })} `;
  }

  function isBibliographyCode(code) {
    return BIBLIOGRAPHY_CODE.test(String(code || ""));
  }

  // Whether two citation texts differ only in spacing (Word may hand back non-breaking spaces or
  // paragraph marks where citeproc wrote plain ones).
  function sameText(a, b) {
    const squash = (text) => String(text || "").replace(/\s+/g, " ").trim();
    return squash(a) === squash(b);
  }

  // --- reviewing hand edits -------------------------------------------------------------------

  // Word-level diff from the generated text to the user's: [{ type: "same" | "del" | "ins", text }].
  // Citations are short, so a plain LCS table is fine.
  function diffText(from, to) {
    const split = (text) => String(text || "").match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) || [];
    const a = split(from);
    const b = split(to);
    const lcs = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i -= 1) {
      for (let j = b.length - 1; j >= 0; j -= 1) {
        lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
      }
    }
    const parts = [];
    const push = (type, text) => {
      const last = parts[parts.length - 1];
      if (last && last.type === type) last.text += text;
      else parts.push({ type, text });
    };
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        push("same", a[i]);
        i += 1;
        j += 1;
      } else if (j < b.length && (i === a.length || lcs[i][j + 1] >= lcs[i + 1][j])) {
        push("ins", b[j]);
        j += 1;
      } else {
        push("del", a[i]);
        i += 1;
      }
    }
    return parts;
  }

  // The citation inside its paragraph, cut to about `radius` characters on each side:
  // { before, cite, after }, with "…" where text was cut. Without a match, just the citation.
  function contextSnippet(paragraphText, citationText, radius = 40) {
    const paragraph = String(paragraphText || "").replace(/[\r\n]+/g, " ").trim();
    const cite = String(citationText || "");
    const index = cite ? paragraph.indexOf(cite) : -1;
    if (index < 0) return { before: "", cite, after: "" };
    const before = paragraph.slice(0, index);
    const after = paragraph.slice(index + cite.length);
    // Cut at a word boundary: drop the partial word the cut lands in, if any.
    const head = () => {
      const kept = before.slice(-radius);
      return /\S/.test(before[before.length - radius - 1] || "") ? kept.replace(/^\S*/, "") : kept;
    };
    const tail = () => {
      const kept = after.slice(0, radius);
      return /\S/.test(after[radius] || "") ? kept.replace(/\S*$/, "") : kept;
    };
    return {
      before: before.length > radius ? `…${head().replace(/^\s+/, "")}` : before,
      cite,
      after: after.length > radius ? `${tail().replace(/\s+$/, "")}…` : after
    };
  }

  // --- rendering ------------------------------------------------------------------------------

  function citeItem(cite, extra) {
    const item = { id: cite.key, ...extra };
    if (cite.locator) Object.assign(item, { locator: cite.locator, label: cite.label || "page" });
    if (cite.prefix) item.prefix = cite.prefix;
    if (cite.suffix) item.suffix = cite.suffix;
    return item;
  }

  // The names a citation shows, in the order APA's author-short macro looks for them.
  const CITED_NAME_VARIABLES = ["composer", "author", "illustrator", "director", "producer", "editor", "compiler", "curator", "collection-editor"];
  function citedNames(item) {
    const variable = CITED_NAME_VARIABLES.find((name) => item && Array.isArray(item[name]) && item[name].length > 0);
    return variable ? item[variable] : [];
  }

  // APA 7 §8.18: two works that shorten to the same "Kapoor et al." get as many names as tell them
  // apart, then "et al." — which is plural, so when it would stand for one name, every name is
  // written: (Smith, Jones, Lee, & Park, 2020), not (Smith, Jones, Lee, et al., 2020). citeproc stops
  // at the first differing name; call this after every engine.updateItems(). APA only: in GB/T the
  // names after the first are never added.
  function spellOutLoneEtAl(engine, ids, itemsById) {
    for (const id of ids) {
      const entry = engine.registry.registry[id];
      const shown = entry && entry.disambig && entry.disambig.names;
      const total = citedNames(itemsById[id]).length;
      if (shown && shown[0] && total - shown[0] === 1) shown[0] = total;
    }
  }

  // APA 7 §8.17: names are joined by "and" in the running text and by "&" in parentheses, so the
  // narrative form reads "Sagiv and Schwartz (2022)". Only the "&" before the last name changes (an
  // organization's own "&" stays); Chinese names keep the style's form.
  function narrativeAnd(author, item) {
    const names = citedNames(item);
    const last = names[names.length - 1];
    const short = last && (last.literal || last.family);
    if (names.length < 2 || !short || /[\u3400-\u9fff]/.test(short)) return author;
    const tail = ` & ${short}`;
    return author.endsWith(tail) ? `${author.slice(0, -tail.length)} and ${short}` : author;
  }

  // Citation text from a citeproc engine (output format "text") that knows every reference in
  // `itemsById`. Citekeys missing from it are listed instead of rendered. `rules.apa` applies APA's
  // narrative "and" (see narrativeAnd).
  function renderCitation(engine, citation, itemsById, rules = {}) {
    const found = citation.cites.filter(({ key }) => itemsById[key]);
    const lost = Array.from(new Set(citation.cites.filter(({ key }) => !itemsById[key]).map(({ key }) => key)));
    let text = "";
    if (found.length > 0 && citation.form === "narrative") {
      text = found.map((cite) => {
        const shortAuthor = engine.makeCitationCluster([{ id: cite.key, "author-only": true }]);
        const author = rules.apa ? narrativeAnd(shortAuthor, itemsById[cite.key]) : shortAuthor;
        const rest = engine.makeCitationCluster([citeItem(cite, { "suppress-author": true })]);
        // No space between Chinese names and the bracket: 王伟(2020), but Sagiv (2022).
        return /[　-鿿＀-￯]$/.test(author) ? `${author}${rest}` : `${author} ${rest}`;
      }).join("; ");
    } else if (found.length > 0) {
      const extra = citation.form === "year" ? { "suppress-author": true } : {};
      text = engine.makeCitationCluster(found.map((cite) => citeItem(cite, extra)));
    }
    return [text, lost.length > 0 ? `[Missing reference: ${lost.join(", ")}]` : ""].filter(Boolean).join(" ");
  }

  // A reference in Chinese carries its English version ("rca-english", from the plugin's
  // literatureToCsl): authors in pinyin, and the English title, journal and publisher when the
  // reference has them. A style written for papers in Chinese (its language is Chinese, or it sorts
  // as Chinese does) cites the Chinese; any other cites the English, with "(in Chinese)" after an
  // English title, as journals in English ask. Without an English title the Chinese title stays.
  //
  // `mode`, the document's choice: "auto" (as above), "chinese" or "english" (always).
  function chineseStyle(style) {
    return /^zh\b/i.test((style && style.locale) || "") || /default-locale-sort="zh/i.test((style && style.xml) || "");
  }

  function citesChinese(style, mode) {
    return mode === "chinese" || (mode !== "english" && chineseStyle(style));
  }

  function itemForStyle(item, style, mode = "auto") {
    if (!item || !item["rca-english"]) return item;
    const { "rca-english": english, ...rest } = item;
    if (citesChinese(style, mode)) return rest;
    const result = { ...rest, ...english, language: "en" };
    if (english.title) result.title = `${english.title} (in Chinese)`;
    return result;
  }

  // { key: item } → the same, as the style cites them.
  function itemsForStyle(itemsById, style, mode = "auto") {
    return Object.fromEntries(Object.entries(itemsById).map(([key, item]) => [key, itemForStyle(item, style, mode)]));
  }

  // The keys of references in Chinese that the style cites in English but that have no English
  // title, so the Chinese title shows.
  function lackingEnglishTitle(itemsById, keys, style, mode = "auto") {
    if (citesChinese(style, mode)) return [];
    return keys.filter((key) => itemsById[key] && itemsById[key]["rca-english"] && !itemsById[key]["rca-english"].title);
  }

  // A reference's CSL data → the shape of a library search result, for chips and the recently
  // cited list: { citekey, title, authors: "Sagiv & Schwartz" | "Lee et al.", year, container }.
  function entryFromCsl(item, key) {
    if (!item) return { citekey: key, title: key, authors: "", year: "", container: "" };
    const names = (item.author || item.editor || []).map((name) => name.family || name.literal || "").filter(Boolean);
    const date = item.issued && item.issued["date-parts"] && item.issued["date-parts"][0];
    return {
      citekey: key,
      title: item.title || key,
      authors: names.length > 2 ? `${names[0]} et al.` : names.join(" & "),
      year: date ? date[0] : "",
      container: item["container-title"] || ""
    };
  }

  // --- OOXML ----------------------------------------------------------------------------------

  function escapeXml(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function decodeEntities(text) {
    const named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
    return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body) => {
      if (body[0] === "#") return String.fromCodePoint(body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10));
      return named[body.toLowerCase()] ?? entity;
    });
  }

  // One bibliography entry of citeproc's HTML output → WordprocessingML runs. Handles the markup
  // citeproc produces: <i>, <b>, <sup>, <sub>, and <span style="…"> for normal style/weight,
  // small caps and underline. Other tags are dropped, keeping their text.
  function htmlToRuns(html) {
    const runs = [];
    const stack = [];
    const current = () => Object.assign({}, ...stack);
    const tagStyle = (tag, attributes) => {
      if (tag === "i" || tag === "em") return { italic: true };
      if (tag === "b" || tag === "strong") return { bold: true };
      if (tag === "sup") return { vertAlign: "superscript" };
      if (tag === "sub") return { vertAlign: "subscript" };
      const style = (attributes.match(/style="([^"]*)"/) || [])[1] || "";
      const format = {};
      if (/font-style:\s*normal/.test(style)) format.italic = false;
      if (/font-style:\s*italic/.test(style)) format.italic = true;
      if (/font-weight:\s*normal/.test(style)) format.bold = false;
      if (/font-weight:\s*bold/.test(style)) format.bold = true;
      if (/font-variant:\s*small-caps/.test(style)) format.smallCaps = true;
      if (/text-decoration:\s*underline/.test(style)) format.underline = true;
      return format;
    };
    for (const token of String(html).match(/<[^>]*>|[^<]+/g) || []) {
      const tag = token.match(/^<(\/?)([a-z0-9]+)([^>]*)>$/i);
      if (!tag) {
        const text = decodeEntities(token);
        if (text) runs.push({ text, ...current() });
      } else if (tag[1]) {
        stack.pop();
      } else if (!/\/$/.test(tag[3]) && tag[2].toLowerCase() !== "br") {
        stack.push(tagStyle(tag[2].toLowerCase(), tag[3]));
      }
    }
    // Leading/trailing whitespace comes from citeproc's own indentation of the HTML.
    if (runs.length > 0) {
      runs[0].text = runs[0].text.replace(/^\s+/, "");
      runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, "");
    }
    return runs.filter((run) => run.text);
  }

  function runXml(run) {
    const properties = [
      run.bold ? "<w:b/>" : "",
      run.italic ? "<w:i/>" : "",
      run.smallCaps ? "<w:smallCaps/>" : "",
      run.underline ? '<w:u w:val="single"/>' : "",
      run.vertAlign ? `<w:vertAlign w:val="${run.vertAlign}"/>` : ""
    ].join("");
    return `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ""}<w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r>`;
  }

  function packageOoxml(bodyXml) {
    return `<pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage">`
      + `<pkg:part pkg:name="/_rels/.rels" pkg:contentType="application/vnd.openxmlformats-package.relationships+xml"><pkg:xmlData>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
      + `</pkg:xmlData></pkg:part>`
      + `<pkg:part pkg:name="/word/document.xml" pkg:contentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"><pkg:xmlData>`
      + `<w:document xmlns:w="${W}"><w:body>${bodyXml}</w:body></w:document>`
      + `</pkg:xmlData></pkg:part></pkg:package>`;
  }

  const fieldStart = (code) => '<w:r><w:fldChar w:fldCharType="begin"/></w:r>'
    + `<w:r><w:instrText xml:space="preserve">${escapeXml(code)}</w:instrText></w:r>`
    + '<w:r><w:fldChar w:fldCharType="separate"/></w:r>';
  const FIELD_END = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';

  // A one-paragraph OOXML package holding a complex field, for Range.insertOoxml (Office.js can't
  // insert ADDIN fields with insertField).
  function fieldOoxml(code, resultText) {
    return packageOoxml(`<w:p>${fieldStart(code)}${runXml({ text: resultText })}${FIELD_END}</w:p>`);
  }

  // The bibliography field: one paragraph per entry (citeproc HTML strings), the field starting in
  // the first and ending in the last, with a hanging indent when the style asks for one.
  function bibliographyOoxml(entries, hangingIndent) {
    const paragraphs = entries.length > 0 ? entries.map(htmlToRuns) : [[{ text: "(No citations yet)" }]];
    const properties = entries.length > 0
      ? `<w:pPr><w:spacing w:after="120"/>${hangingIndent ? '<w:ind w:left="720" w:hanging="720"/>' : ""}</w:pPr>`
      : "";
    const body = paragraphs.map((runs, index) => {
      const start = index === 0 ? fieldStart(makeBibliographyCode()) : "";
      const end = index === paragraphs.length - 1 ? FIELD_END : "";
      return `<w:p>${properties}${start}${runs.map(runXml).join("")}${end}</w:p>`;
    }).join("");
    return packageOoxml(body);
  }

  // Plain text of bibliography entries, to compare with what the document shows.
  function bibliographyText(entries) {
    return entries.length > 0 ? entries.map((entry) => htmlToRuns(entry).map((run) => run.text).join("")).join("\n") : "(No citations yet)";
  }

  // --- [@citekey] markers ---------------------------------------------------------------------

  const LOCATOR_LABELS = [
    [/^(?:pp?\.|pages?)\s*/i, "page"],
    [/^(?:chaps?\.|ch\.|chapters?)\s*/i, "chapter"],
    [/^(?:secs?\.|sections?|§§?)\s*/i, "section"],
    [/^(?:paras?\.|paragraphs?|¶¶?)\s*/i, "paragraph"],
    [/^(?:figs?\.|figures?)\s*/i, "figure"],
    [/^(?:tables?|tbl\.)\s*/i, "table"],
    [/^(?:ll?\.|lines?)\s*/i, "line"],
    [/^(?:vols?\.|volumes?)\s*/i, "volume"]
  ];
  const LOCATOR = /^([0-9IVXLCDMivxlcdm]+(?:\s*[-–—]\s*[0-9IVXLCDMivxlcdm]+)?(?:\s*,\s*[0-9]+(?:\s*[-–—]\s*[0-9]+)?)*)(?=$|\s)/;

  // A Pandoc-style marker → { cites, form }: "[@a]", "[@a; @b]", "[see @a, p. 3; @b, chap. 2]",
  // "[-@a]" (year only). A number after the comma without a label is a page, as in Pandoc.
  function parseCiteMarker(text) {
    const inner = String(text || "").trim().replace(/^\[/, "").replace(/\]$/, "");
    const cites = [];
    let yearOnly = 0;
    for (const part of inner.split(";")) {
      const match = part.match(/^([\s\S]*?)(-?)@([A-Za-z0-9](?:[\w-]*[A-Za-z0-9_])?)([\s\S]*)$/);
      if (!match || cites.some(({ key }) => key === match[3])) continue;
      const cite = { key: match[3], prefix: match[1].trim() };
      if (match[2]) yearOnly += 1;
      // Pandoc allows trailing hyphens after a key ("@a-"); they are not part of it.
      let rest = match[4].replace(/^-+/, "");
      const afterComma = rest.match(/^\s*,\s*([\s\S]*)$/);
      if (afterComma) {
        let body = afterComma[1];
        let label = "page";
        const labelled = LOCATOR_LABELS.find(([pattern]) => pattern.test(body));
        if (labelled) {
          label = labelled[1];
          body = body.replace(labelled[0], "");
        }
        const locator = body.match(LOCATOR);
        if (locator) {
          Object.assign(cite, { locator: locator[1].replace(/\s+/g, ""), label });
          rest = body.slice(locator[0].length);
        }
      }
      cite.suffix = rest.trim();
      cites.push(cite);
    }
    return { cites: normalizeCites(cites), form: cites.length > 0 && yearOnly === cites.length ? "year" : "normal" };
  }

  // --- plain-text copy for submission ---------------------------------------------------------

  // Removes our citation fields (keeping their text) and our content controls (keeping their
  // content) from one WordprocessingML part. Other fields and controls are left alone.
  function stripCitationsXml(xml, { DOMParser, XMLSerializer }) {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const elements = [];
    const walk = (node) => {
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 1) {
          elements.push(child);
          walk(child);
        }
      }
    };
    walk(doc);
    const isW = (element, name) => element.namespaceURI === W && element.localName === name;
    const attr = (element, name) => element.getAttributeNS(W, name) || element.getAttribute(`w:${name}`) || "";
    const unwrap = (element, content = element) => {
      while (content.firstChild) element.parentNode.insertBefore(content.firstChild, element);
      element.parentNode.removeChild(element);
    };

    for (const sdt of elements.filter((element) => isW(element, "sdt"))) {
      const properties = Array.from(sdt.childNodes).find((node) => node.nodeType === 1 && isW(node, "sdtPr"));
      const tag = properties && Array.from(properties.childNodes).find((node) => node.nodeType === 1 && isW(node, "tag"));
      const content = Array.from(sdt.childNodes).find((node) => node.nodeType === 1 && isW(node, "sdtContent"));
      if (tag && content && OUR_TAG.test(attr(tag, "val"))) unwrap(sdt, content);
    }

    const stack = [];
    const doomed = [];
    for (const element of elements) {
      if (isW(element, "fldChar")) {
        const type = attr(element, "fldCharType");
        if (type === "begin") stack.push({ code: "", nodes: [element], inCode: true });
        else if (stack.length > 0 && type === "separate") {
          stack[stack.length - 1].inCode = false;
          stack[stack.length - 1].nodes.push(element);
        } else if (stack.length > 0 && type === "end") {
          const field = stack.pop();
          field.nodes.push(element);
          if (OUR_FIELD.test(field.code)) doomed.push(...field.nodes);
        }
      } else if (isW(element, "instrText") && stack.length > 0 && stack[stack.length - 1].inCode) {
        stack[stack.length - 1].code += element.textContent;
        stack[stack.length - 1].nodes.push(element);
      } else if (isW(element, "fldSimple") && OUR_FIELD.test(attr(element, "instr"))) {
        unwrap(element);
      }
    }
    for (const node of doomed) {
      const run = node.parentNode;
      run.removeChild(node);
      const left = Array.from(run.childNodes).filter((child) => child.nodeType === 1 && !isW(child, "rPr"));
      if (isW(run, "r") && left.length === 0 && run.parentNode) run.parentNode.removeChild(run);
    }
    return new XMLSerializer().serializeToString(doc);
  }

  // .docx bytes → .docx bytes without Read Cite + Agents citation fields or content controls (text kept).
  function stripDocx(bytes, { unzipSync, zipSync, DOMParser, XMLSerializer }) {
    const files = unzipSync(bytes);
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let changed = 0;
    for (const name of Object.keys(files)) {
      if (!/^word\/[^/]+\.xml$/.test(name)) continue;
      const xml = decoder.decode(files[name]);
      if (!/RCA_|MMSCHOLAR_|MMRAG_|rca-|mmscholar-|mmrag-/.test(xml)) continue;
      files[name] = encoder.encode(stripCitationsXml(xml, { DOMParser, XMLSerializer }));
      changed += 1;
    }
    return { bytes: zipSync(files), changed };
  }

  root.RcaCite = {
    normalizeCites, makeFieldCode, parseFieldCode, makeBibliographyCode, isBibliographyCode, sameText,
    diffText, contextSnippet, renderCitation, spellOutLoneEtAl, entryFromCsl, chineseStyle, itemForStyle, itemsForStyle, lackingEnglishTitle, htmlToRuns, fieldOoxml, bibliographyOoxml, bibliographyText, parseCiteMarker,
    stripCitationsXml, stripDocx
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
