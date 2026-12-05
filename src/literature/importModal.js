import { Modal, Notice } from "obsidian";
import { isValidCitekey } from "./citekeys.js";
import { formatCreatorsShort } from "./entries.js";
import { IMPORT_FORMATS, detectFormat, findDuplicates, parseReferenceFile, recordsToReferences } from "./importFormats.js";
import { itemTypeById } from "./itemTypes.js";
import { keepSet, toSentenceCase } from "./titleCase.js";
import { renderTitleReview, reviewedKeepWords, reviewedTitle, titleReviewState } from "./titleReview.js";
import { busyButton, showBusy } from "../ui/busy.js";

// Import references from a file another reference manager exported (see importFormats.js):
// choose or drop the file → review the list (like Add by DOI: duplicates are shown but not
// selected, titles are offered in sentence case) → import into the current collection.
export class ImportReferencesModal extends Modal {
  constructor(app, { library, collection = null, keep = keepSet(), onLearn = async () => {}, onImported = () => {} }) {
    super(app);
    this.library = library;
    this.collection = collection;
    this.keep = keep;
    this.onLearn = onLearn;
    this.onImported = onImported;
    this.rows = [];
    this.keepKeys = true;
  }

  onOpen() {
    this.modalEl.addClass("rca-identifier-modal");
    const { contentEl } = this;
    this.setTitle("Import references");
    contentEl.createEl("p", {
      cls: "rca-lib-muted",
      text: "From a file exported by a reference manager or database: RIS (.ris: EndNote, Zotero, Mendeley, Web of Science, Scopus, PubMed), BibTeX (.bib), CSL-JSON (.json: Zotero), EndNote tagged (.enw or .txt, as CNKI exports it) or PubMed (.nbib)."
    });
    const drop = contentEl.createDiv({ cls: "rca-import-drop" });
    const input = drop.createEl("input", { type: "file", attr: { accept: ".ris,.bib,.bibtex,.json,.enw,.nbib,.txt" } });
    input.hidden = true;
    const choose = drop.createEl("button", { text: "Choose a file…" });
    choose.onclick = () => input.click();
    drop.createSpan({ cls: "rca-lib-muted", text: " or drop it here" });
    input.onchange = () => {
      if (input.files?.[0]) void this.load(input.files[0]);
    };
    drop.addEventListener("dragover", (event) => {
      event.preventDefault();
      drop.addClass("is-over");
    });
    drop.addEventListener("dragleave", () => drop.removeClass("is-over"));
    drop.addEventListener("drop", (event) => {
      event.preventDefault();
      drop.removeClass("is-over");
      const file = event.dataTransfer?.files?.[0];
      if (file) void this.load(file);
    });

    this.summaryEl = contentEl.createDiv({ cls: "rca-import-summary" });
    this.optionsEl = contentEl.createDiv({ cls: "rca-import-options" });
    this.resultsEl = contentEl.createDiv({ cls: "rca-identifier-results" });
    this.learnedEl = contentEl.createDiv({ cls: "rca-title-learned" });
    const footer = contentEl.createDiv({ cls: "rca-approval-actions" });
    if (this.collection) footer.createSpan({ cls: "rca-lib-muted rca-identifier-target", text: `Imports into “${this.collection}”` });
    footer.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    this.importButton = footer.createEl("button", { cls: "mod-cta" });
    this.importButton.onclick = () => void this.import();
    this.update();
  }

  async load(file) {
    showBusy(this.summaryEl, `Reading ${file.name}…`);
    this.resultsEl.empty();
    this.optionsEl.empty();
    this.rows = [];
    try {
      const text = decode(await file.arrayBuffer());
      const format = detectFormat(file.name, text);
      if (!format) throw new Error("This doesn't look like RIS, BibTeX, CSL-JSON or an EndNote tagged file.");
      const references = recordsToReferences(parseReferenceFile(format, text)).filter((reference) => reference.data.title);
      if (references.length === 0) throw new Error(`No references found in this ${IMPORT_FORMATS[format]} file.`);
      const duplicates = findDuplicates(references, this.library.entries());
      this.rows = references.map((reference, index) => ({
        ...reference,
        ...duplicates[index],
        selected: !duplicates[index].existing && duplicates[index].repeats === null,
        title: titleReviewState(reference.data.title, toSentenceCase(reference.data.title, this.keep))
      }));
      this.format = format;
      this.renderAll(file.name);
    } catch (error) {
      this.summaryEl.setText(error.message || String(error));
      this.update();
    }
  }

  renderAll(fileName) {
    const existing = this.rows.filter((row) => row.existing).length;
    const repeated = this.rows.filter((row) => row.repeats !== null).length;
    const odd = this.rows.filter((row) => !row.recognized).length;
    const partial = this.rows.filter((row) => row.toExtra.length > 0 || row.ignored.length > 0).length;
    this.summaryEl.setText([
      `${fileName} (${IMPORT_FORMATS[this.format]}): ${this.rows.length} reference${this.rows.length === 1 ? "" : "s"}`,
      existing ? `${existing} already in the library` : "",
      repeated ? `${repeated} repeated in the file` : "",
      odd ? `${odd} of a type the library doesn't have (imported as Other)` : "",
      partial ? `${partial} with fields kept in Extra or not imported (listed below)` : ""
    ].filter(Boolean).join(" · "));
    this.optionsEl.empty();
    if (this.rows.some((row) => row.key && isValidCitekey(row.key))) {
      const label = this.optionsEl.createEl("label");
      const box = label.createEl("input", { type: "checkbox" });
      box.checked = this.keepKeys;
      box.onchange = () => {
        this.keepKeys = box.checked;
        this.renderRows();
      };
      label.appendText(" Keep the citekeys from the file (for documents that already cite them as [@key])");
    }
    this.renderRows();
  }

  renderRows() {
    this.resultsEl.empty();
    const taken = this.library.takenCitekeys();
    for (const row of this.rows) {
      const el = this.resultsEl.createDiv({ cls: `rca-identifier-row${row.existing || row.repeats !== null ? " is-duplicate" : ""}` });
      const head = el.createDiv({ cls: "rca-identifier-head" });
      const box = head.createEl("input", { type: "checkbox", attr: { "aria-label": "Import this reference" } });
      box.checked = row.selected;
      box.onchange = () => {
        row.selected = box.checked;
        this.update();
      };
      const body = head.createDiv({ cls: "rca-identifier-title" });
      renderTitleReview(body.createDiv(), row.title, { onChange: () => this.update() });
      const { data } = row;
      body.createDiv({
        cls: "rca-lib-muted",
        text: [itemTypeById(data.type).label, formatCreatorsShort(data), data.year, data["container-title"] || data.publisher].filter(Boolean).join(" · ")
      });
      const notes = [];
      if (row.existing) notes.push(`Already in the library as @${row.existing.citekey}.`);
      if (row.repeats !== null) notes.push("Appears earlier in this file.");
      if (!row.recognized) notes.push(`The file's type “${row.sourceType}” has no match here: imported as Other.`);
      if (this.keepKeys && row.key && isValidCitekey(row.key) && taken.has(row.key.toLowerCase())) notes.push(`The citekey ${row.key} is taken: a new one will be generated.`);
      for (const note of notes) body.createDiv({ cls: "rca-lib-warning", text: note });
      // What the reference's type has no field for is kept in Extra; what wasn't read is only named.
      if (row.toExtra.length > 0) body.createDiv({ cls: "rca-lib-muted", text: `Kept in Extra: ${row.toExtra.join(", ")}` });
      if (row.ignored.length > 0) body.createDiv({ cls: "rca-lib-muted", text: `Not imported: ${row.ignored.join(", ")}` });
    }
    this.update();
  }

  update() {
    const count = this.rows.filter((row) => row.selected).length;
    this.importButton.setText(count === 1 ? "Import 1 reference" : `Import ${count} references`);
    this.importButton.disabled = count === 0;
    const words = this.learnedWords();
    this.learnedEl.setText(words.length > 0 ? `Will keep capitalized from now on: ${words.join(", ")}` : "");
  }

  learnedWords() {
    return Array.from(new Set(this.rows.filter((row) => row.selected).flatMap((row) => reviewedKeepWords(row.title))));
  }

  async import() {
    const chosen = this.rows.filter((row) => row.selected);
    busyButton(this.importButton, chosen.length > 1 ? `Importing ${chosen.length} references…` : "Importing…");
    const learned = this.learnedWords();
    const created = [];
    const failed = [];
    for (const row of chosen) {
      const data = { ...row.data, title: reviewedTitle(row.title) };
      if (row.keywords.length > 0) data.keywords = row.keywords;
      if (this.keepKeys && row.key && isValidCitekey(row.key) && !this.library.takenCitekeys().has(row.key.toLowerCase())) data.citekey = row.key;
      try {
        created.push(await this.library.createItem(data, { abstract: row.abstract, collection: this.collection }));
      } catch (error) {
        failed.push(`${data.title}: ${error.message}`);
      }
    }
    if (learned.length > 0) await this.onLearn(learned);
    new Notice(`Imported ${created.length} reference${created.length === 1 ? "" : "s"}${failed.length ? `; ${failed.length} failed` : ""}.`, failed.length ? 10000 : 5000);
    if (failed.length > 0) console.warn("Read Cite + Agents import failures", failed);
    if (created.length > 0) this.onImported(created);
    this.close();
  }
}

// UTF-8, or GB18030 for older exports from Chinese databases.
function decode(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("gb18030").decode(buffer);
  }
}
