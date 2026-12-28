import { Notice, loadPdfJs, requestUrl } from "obsidian";
import { findDuplicates } from "../literature/importFormats.js";
import { fieldLabel, itemTypeById } from "../literature/itemTypes.js";
import { AddFromPdfModal } from "../literature/addFromPdf.js";
import { ItemEditorModal } from "../literature/itemEditor.js";
import { lookupIdentifier, searchWorks } from "../literature/lookup.js";
import { checkRecord, hasText, readPdfClues } from "../literature/pdfIdentify.js";
import { joinTokens, toSentenceCase } from "../literature/titleCase.js";
import { identifyPage } from "./pageReference.js";

// What the browser extension asks for (server.js): what a page is, and saving it with its PDF.
// A verified reference (pageReference.js) is saved at once; anything less opens the reference editor
// in Obsidian for the researcher to check, as Add from PDF does.

const CACHE_MINUTES = 10;
const MAX_PDF_BYTES = 80 * 1024 * 1024;

// A title in sentence case, as text (toSentenceCase gives its tokens, for the review UI).
const sentenceTitle = (title, keep) => joinTokens(toSentenceCase(String(title || ""), keep).tokens);

export const isPdf = (bytes) => bytes?.length > 4 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";

export class BrowserConnector {
  constructor(plugin) {
    this.plugin = plugin;
    this.cache = new Map();
    // The PDF found for a page and checked against its reference, by the page's address.
    this.pdfs = new Map();
  }

  get library() {
    return this.plugin.references;
  }

  // The collections as paths, in tree order, for the extension's list.
  collections() {
    const store = this.plugin.collections;
    const paths = [];
    const walk = (parent) => {
      for (const collection of store.children(parent).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
        paths.push(store.pathOf(collection.id));
        walk(collection.id);
      }
    };
    walk(null);
    return paths;
  }

  // The page identified, remembered for a few minutes by its address (the extension asks once to
  // show it, then again to save it). A verified record that lacks a year gets OpenAlex's, and
  // OpenAlex's open-access copy is noted for the PDF search.
  async identify(page) {
    const key = String(page.url || "");
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < CACHE_MINUTES * 60000) return cached.result;
    const email = this.plugin.settings.contactEmail;
    const result = await identifyPage(page, {
      lookup: (identifier) => lookupIdentifier(identifier, { email }),
      search: (query) => searchWorks(query, { email })
    });
    result.filledFrom = Object.fromEntries((result.filled || []).map((field) => [field, "the page"]));
    if (result.data?.doi) {
      const work = await openAlexWork(result.data.doi, email);
      result.openAccessPdf = work?.best_oa_location?.pdf_url || (/\.pdf($|\?)/i.test(work?.open_access?.oa_url || "") ? work.open_access.oa_url : "");
      if (result.status === "verified" && !result.data.year && work?.publication_year) {
        result.data = { ...result.data, year: work.publication_year };
        result.filledFrom.year = "OpenAlex";
      }
    }
    this.cache.set(key, { at: Date.now(), result });
    return result;
  }

  existing(result) {
    if (!result.data) return null;
    const entry = findDuplicates([{ data: result.data }], this.library.entries())[0].existing;
    return entry ? this.library.entryByCitekey(entry.citekey) || entry : null;
  }

  // → what the extension shows before saving.
  async describe(page) {
    const result = await this.identify(page);
    const data = result.data || {};
    const existing = this.existing(result);
    const names = (list = []) => ({ names: list.slice(0, 3), more: Math.max(0, list.length - 3) });
    return {
      status: existing ? "exists" : result.status,
      type: data.type ? itemTypeById(data.type)?.label || data.type : "",
      title: data.title || "",
      authors: names(data.authors),
      editors: names(data.editors),
      year: data.year || "",
      container: data["container-title"] || "",
      publisher: data.publisher || "",
      volume: data.volume || "",
      issue: data.issue || "",
      pages: data.pages || "",
      doi: data.doi || "",
      abstract: String(result.abstract || "").replace(/\s+/g, " ").trim().slice(0, 700),
      filled: Object.entries(result.filledFrom || {}).map(([field, from]) => ({ field: fieldLabel(data.type, field) || field, from })),
      how: result.how || "",
      notes: result.notes || [],
      pdfUrl: result.pdfUrl || "",
      existing: existing ? { citekey: existing.citekey, hasPdf: Boolean(existing.pdf) } : null
    };
  }

  // Looks for the page's PDF and checks it is this work: the bytes the extension downloaded from the
  // page's PDF link (with the browser's access), else that link downloaded here, else an
  // open-access copy OpenAlex knows. The PDF that passes is kept for saving.
  // → { status: "ok" | "needs-access" | "other-work" | "none", source, note }.
  async findPdf(page, provided = null) {
    const result = await this.identify(page);
    const key = String(page.url || "");
    this.pdfs.delete(key);
    const reference = result.data || this.existing(result);
    if (!reference) return { status: "none", note: "Nothing to check a PDF against." };
    const tries = [];
    if (provided?.data) tries.push({ source: "the page's PDF link", from: { data: provided.data } });
    else if (result.pdfUrl) tries.push({ source: "the page's PDF link", from: { download: true }, url: result.pdfUrl });
    if (result.openAccessPdf && result.openAccessPdf !== result.pdfUrl) tries.push({ source: "an open-access copy", from: { download: true }, url: result.openAccessPdf });
    let outcome = { status: "none", note: result.pdfUrl ? "" : "No PDF link on this page, and no open-access copy." };
    for (const attempt of tries) {
      const { bytes, note } = await this.pdfBytes(attempt.from, attempt.url);
      if (!bytes) {
        if (outcome.status === "none") outcome = { status: "needs-access", note: note || "The PDF link needs a sign-in." };
        continue;
      }
      const check = await this.checkPdf(reference, bytes);
      if (check.ok) {
        this.pdfs.set(key, { at: Date.now(), bytes, source: attempt.source });
        return { status: "ok", source: attempt.source, note: check.note, size: bytes.length };
      }
      outcome = { status: "other-work", note: check.note };
    }
    return outcome;
  }

  checkedPdf(page) {
    const found = this.pdfs.get(String(page.url || ""));
    return found && Date.now() - found.at < CACHE_MINUTES * 60000 ? found.bytes : null;
  }

  // { page, collection, pdf: { data (base64) } | { download: true } | null } → { status, citekey?,
  // message }. status: "saved", "attached", "exists" or "editing" (the editor is open in Obsidian).
  async save({ page, collection = null, pdf = null }) {
    const target = collection && this.plugin.collections.byPath(collection) ? collection : null;
    // A PDF open in the browser: Add from PDF identifies it from its own text.
    if (page.contentType === "application/pdf") {
      const { bytes, note } = await this.pdfBytes(pdf || { download: true }, page.url);
      if (!bytes) return { status: "failed", message: note || "The PDF couldn't be downloaded." };
      const name = decodeURIComponent(String(page.url).split(/[?#]/)[0].split("/").pop() || "download.pdf").replace(/(\.pdf)?$/i, ".pdf");
      this.focusObsidian();
      new AddFromPdfModal(this.plugin.app, { plugin: this.plugin, files: [{ name, data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }], collection: target }).open();
      return { status: "editing", message: "Opened in Add from PDF in Obsidian: it identifies the PDF from its text. Add it from there." };
    }
    const result = await this.identify(page);
    const { bytes, note: pdfNote } = pdf?.checked
      ? { bytes: this.checkedPdf(page), note: "The checked PDF expired; open the extension again." }
      : await this.pdfBytes(pdf, result.pdfUrl);
    const existing = this.existing(result);
    if (existing) {
      if (!bytes || existing.pdf) return { status: "exists", citekey: existing.citekey, message: `Already in the library as ${existing.citekey}.${existing.pdf || !pdf ? "" : ` ${pdfNote}`}` };
      const check = await this.checkPdf(existing, bytes);
      if (!check.ok) return { status: "exists", citekey: existing.citekey, message: `Already in the library as ${existing.citekey}. ${check.note}` };
      await this.library.attachPdf(existing, { data: bytes });
      this.convert(existing.citekey);
      new Notice(`Attached the PDF from your browser to ${existing.citekey}.`);
      return { status: "attached", citekey: existing.citekey, message: `Attached the PDF to ${existing.citekey}, already in the library.` };
    }
    const keep = this.plugin.titleKeepSet();
    if (result.status === "verified") {
      const data = { ...result.data, title: sentenceTitle(result.data.title, keep) };
      const file = await this.library.createItem(data, { abstract: result.abstract, collection: target });
      const attached = await this.attach(file, data, bytes);
      this.cache.delete(String(page.url || ""));
      this.pdfs.delete(String(page.url || ""));
      new Notice(`Saved ${file.basename} from your browser${attached.ok ? " with its PDF" : ""}.`);
      return { status: "saved", citekey: file.basename, message: [`Saved as ${file.basename}${attached.ok ? " with its PDF" : ""}.`, attached.note || (bytes ? "" : pdf ? pdfNote : "")].filter(Boolean).join(" ") };
    }
    this.openEditor(page, result, { collection: target, bytes, keep });
    return { status: "editing", message: result.status === "page"
      ? "The registries don't confirm this page's details, so the reference is open in Obsidian for you to check and save."
      : "Couldn't tell which work this page is. The reference editor is open in Obsidian for you to fill in." };
  }

  // The PDF's bytes: those the extension downloaded (with the browser's access), else, when asked,
  // downloaded here from the page's PDF link (open-access PDFs). → { bytes, note }.
  async pdfBytes(pdf, pdfUrl) {
    if (!pdf) return { bytes: null, note: "" };
    try {
      let bytes = null;
      if (pdf.data) bytes = new Uint8Array(Buffer.from(String(pdf.data), "base64"));
      else if (pdf.download && pdfUrl) bytes = new Uint8Array(await requestUrl({ url: pdfUrl }).arrayBuffer);
      if (!bytes) return { bytes: null, note: "The page links no PDF." };
      if (bytes.length > MAX_PDF_BYTES) return { bytes: null, note: "The PDF is too large to save this way." };
      if (!isPdf(bytes)) return { bytes: null, note: "The PDF link gave a web page, not a PDF (perhaps you need to sign in to the publisher). Save the PDF yourself and use Add from PDF." };
      return { bytes, note: "" };
    } catch (error) {
      return { bytes: null, note: `The PDF couldn't be downloaded (${error.message || error}).` };
    }
  }

  // Whether a PDF is the reference's work (its title and an author on its first pages).
  async checkPdf(data, bytes) {
    try {
      const clues = await readPdfClues(await loadPdfJs(), bytes);
      if (!hasText(clues)) return { ok: true, note: "The PDF is a scan, so it wasn't checked against the reference." };
      const check = checkRecord(data, clues);
      if (check.fits || check.unreadable) return { ok: true, note: "" };
      return { ok: false, note: "The PDF that came with the page seems to be another work, so it wasn't attached." };
    } catch (error) {
      return { ok: false, note: `The PDF couldn't be read (${error.message || error}), so it wasn't attached.` };
    }
  }

  async attach(file, data, bytes) {
    if (!bytes) return { ok: false, note: "" };
    const check = await this.checkPdf(data, bytes);
    if (!check.ok) return check;
    await this.library.attachPdf({ citekey: file.basename, file, pdf: null }, { data: bytes });
    this.convert(file.basename);
    return check;
  }

  // Converts the new PDF to Markdown when Add from PDF would (its "Convert to Markdown" choice).
  convert(citekey) {
    if (!this.plugin.isEnabled("fulltext")) return;
    let choice = "on";
    try {
      choice = this.plugin.app.loadLocalStorage?.("rca-pdf-add-convert") || "on";
    } catch {
      // Only a preference.
    }
    if (choice !== "on") return;
    window.setTimeout(() => {
      const entry = this.library.entryByCitekey(citekey);
      if (entry?.pdf) this.plugin.fulltext.enqueue([entry], { auto: true });
    }, 1200);
  }

  focusObsidian() {
    try {
      window.electron?.remote?.getCurrentWindow?.()?.focus?.();
    } catch {
      // Only bringing Obsidian to the front.
    }
  }

  openEditor(page, result, { collection, bytes, keep }) {
    const data = result.data ? { ...result.data, title: sentenceTitle(result.data.title, keep) } : { type: "webpage", title: page.title || "", url: page.url || "" };
    this.focusObsidian();
    new ItemEditorModal(this.plugin.app, {
      mode: "create",
      heading: "Add a reference from your browser",
      email: this.plugin.settings.contactEmail,
      keep,
      onLearn: (words) => this.plugin.learnKeepCapitalized(words),
      takenCitekeys: this.library.takenCitekeys(),
      data,
      abstract: result.abstract || "",
      status: [result.status === "page" ? "From the page's own metadata: the registries don't confirm it. Check it before saving." : "Couldn't identify this page. Fill in the reference.", ...(result.notes || [])].join(" "),
      onSubmit: async ({ data: saved, abstract }) => {
        const file = await this.library.createItem(saved, { abstract, collection });
        const attached = await this.attach(file, saved, bytes);
        this.cache.delete(String(page.url || ""));
        new Notice(`Created ${file.basename}${attached.ok ? " with its PDF" : ""}.${attached.note ? ` ${attached.note}` : ""}`, attached.note ? 8000 : 4000);
      }
    }).open();
  }
}

// OpenAlex's record of a DOI: its year and open-access copy. null when it doesn't know it.
async function openAlexWork(doi, email) {
  try {
    const mailto = email ? `&mailto=${encodeURIComponent(email)}` : "";
    const response = await requestUrl({ url: `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi).replace(/%2F/g, "/")}?select=publication_year,open_access,best_oa_location${mailto}`, throw: false });
    return response.status === 200 ? response.json : null;
  } catch {
    return null;
  }
}
