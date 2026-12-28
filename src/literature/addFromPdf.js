import { Modal, Notice, loadPdfJs, setIcon } from "obsidian";
import { formatCreatorsShort } from "./entries.js";
import { findDuplicates } from "./importFormats.js";
import { ItemEditorModal } from "./itemEditor.js";
import { lookupIdentifier, searchWorks } from "./lookup.js";
import { aiText, candidateText, checkRecord, cluesText, findSamePdf, identifyFromClues, inPdf, readPdfClues, recordSources, sha256 } from "./pdfIdentify.js";
import { referenceAi } from "./referenceAiEnv.js";
import { toSentenceCase } from "./titleCase.js";
import { renderTitleReview, reviewedKeepWords, reviewedTitle, titleReviewState } from "./titleReview.js";
import { needsDocling } from "../pdf/docling.js";
import { busyButton, showBusy } from "../ui/busy.js";
import { fulltextSetupLink } from "../ui/fulltextSetup.js";

// Add from PDF: each PDF is identified (pdfIdentify.js) and listed with what was found:
//
//   Verified      a registry record that the PDF's own text agrees with: ticked, added by Add
//   Needs a look  several works fit, or one only partly: Edit opens the form to check it
//   Not identified / no text: Fill in opens the form, with the AI reading the PDF's first pages
//   Already in the library: the same file, or the same work (Attach puts the PDF on it)
//
// Adding creates the reference and copies the PDF to References/PDFs/<citekey>.pdf; the original
// file is left where it was. Titles are reviewed in sentence case as when adding by DOI.

const STATUS = {
  verified: { icon: "badge-check", text: "Verified against the PDF" },
  review: { icon: "eye", text: "Needs a look" },
  unidentified: { icon: "help-circle", text: "Not identified" },
  "no-text": { icon: "scan-line", text: "No text (a scan)" },
  "same-file": { icon: "copy", text: "Already in the library" },
  failed: { icon: "x", text: "Couldn't read this PDF" },
  added: { icon: "check", text: "Added" },
  attached: { icon: "paperclip", text: "Attached" }
};

const AUTO_ASK = "Identify the work in this PDF from its first pages (in the conversation) and fill in the reference.";

export class AddFromPdfModal extends Modal {
  // files: [{ name, data }]; collection: the collection path new references go into, or null;
  // onAdded(files): the notes created.
  constructor(app, { plugin, files, collection = null, onAdded = () => {} }) {
    super(app);
    this.plugin = plugin;
    this.collection = collection;
    this.onAdded = onAdded;
    this.keep = plugin.titleKeepSet();
    this.rows = files.map((file) => ({ file, state: "reading", selected: false }));
    this.created = [];
  }

  get library() {
    return this.plugin.references;
  }

  get email() {
    return this.plugin.settings.contactEmail;
  }

  onOpen() {
    this.modalEl.addClass("rca-identifier-modal", "rca-pdf-add-modal");
    this.setTitle(this.rows.length > 1 ? `Add ${this.rows.length} PDFs` : "Add from PDF");
    const { contentEl } = this;
    contentEl.createEl("p", {
      cls: "rca-lib-muted",
      text: "Each PDF is identified by its DOI or its title, and a reference counts as verified only when the PDF's own text agrees with it. The PDF is copied into the library; the original stays where it is."
    });
    this.resultsEl = contentEl.createDiv({ cls: "rca-identifier-results" });
    for (const row of this.rows) {
      row.element = this.resultsEl.createDiv({ cls: "rca-identifier-row" });
      this.renderRow(row);
    }
    this.learnedEl = contentEl.createDiv({ cls: "rca-title-learned" });
    const footer = contentEl.createDiv({ cls: "rca-approval-actions" });
    if (this.collection) footer.createSpan({ cls: "rca-lib-muted rca-identifier-target", text: `Adds to “${this.collection}”` });
    if (needsDocling(this.plugin)) fulltextSetupLink(footer, this.plugin, "Set up full text, so the AI can read these PDFs", () => this.close());
    else if (this.plugin.isEnabled("fulltext")) {
      const label = footer.createEl("label", { cls: "rca-pdf-add-convert" });
      this.convertBox = label.createEl("input", { type: "checkbox" });
      this.convertBox.checked = loadPreference(this.app, "rca-pdf-add-convert", "on") === "on";
      this.convertBox.onchange = () => savePreference(this.app, "rca-pdf-add-convert", this.convertBox.checked ? "on" : "off");
      label.createSpan({ text: " Convert to Markdown" });
    }
    footer.createEl("button", { text: "Close" }).onclick = () => this.close();
    this.addButton = footer.createEl("button", { text: "Add", cls: "mod-cta" });
    this.addButton.onclick = () => void this.add();
    this.updateAddButton();
    void this.identifyAll();
  }

  async identifyAll() {
    let pdfjs;
    try {
      pdfjs = await loadPdfJs();
    } catch (error) {
      for (const row of this.rows) Object.assign(row, { state: "failed", error: `PDF.js could not load: ${error.message || error}` });
      this.rows.forEach((row) => this.renderRow(row));
      return;
    }
    const queue = [...this.rows];
    // Two at a time: each PDF asks the metadata services a few times.
    const worker = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        try {
          await this.identify(row, pdfjs);
        } catch (error) {
          Object.assign(row, { state: "failed", error: error.message || String(error) });
        }
        if (this.contentEl.isConnected) {
          this.renderRow(row);
          this.updateAddButton();
        }
      }
    };
    await Promise.all([worker(), worker()]);
  }

  async identify(row, pdfjs) {
    const { data } = row.file;
    row.hash = await sha256(data);
    const twin = this.rows.find((other) => other !== row && other.hash === row.hash && this.rows.indexOf(other) < this.rows.indexOf(row));
    if (twin) {
      Object.assign(row, { state: "same-file", note: `The same file as ${twin.file.name} above.` });
      return;
    }
    const entries = this.library.entries();
    const same = await findSamePdf(data, row.hash, entries, (file) => this.app.vault.readBinary(file));
    if (same) {
      Object.assign(row, { state: "same-file", existing: same, note: `This file is already the PDF of @${same.citekey}.` });
      return;
    }
    row.clues = await readPdfClues(pdfjs, data);
    row.result = await identifyFromClues(row.clues, {
      lookup: (identifier) => lookupIdentifier(identifier, { email: this.email }),
      search: (query) => searchWorks(query, { email: this.email })
    });
    this.settle(row, entries);
  }

  // After identifying or choosing a candidate: the duplicate check, the title review, the tick.
  settle(row, entries = this.library.entries()) {
    const { result } = row;
    row.state = result.status;
    row.existing = result.data ? findDuplicates([{ data: result.data }], entries)[0].existing : null;
    row.title = result.data?.title ? titleReviewState(result.data.title, toSentenceCase(result.data.title, this.keep)) : null;
    row.selected = result.status === "verified" && !row.existing;
  }

  renderRow(row) {
    const el = row.element;
    el.empty();
    el.className = `rca-identifier-row rca-pdf-add-row is-${row.state}`;
    const name = el.createDiv({ cls: "rca-pdf-add-file" });
    setIcon(name.createSpan({ cls: "rca-pdf-add-file-icon" }), "file-text");
    name.createSpan({ text: row.file.name });
    if (row.state === "reading") {
      showBusy(name.createSpan({ cls: "rca-lib-muted rca-row-busy" }), "Reading and looking up…");
      return;
    }
    const status = STATUS[row.state];
    const badge = name.createSpan({ cls: `rca-pdf-add-status is-${row.state}` });
    setIcon(badge.createSpan(), status.icon);
    badge.createSpan({ text: row.state === "added" ? `Added as @${row.citekey}` : row.state === "attached" ? `Attached to @${row.citekey}` : status.text });

    if (row.state === "failed") {
      el.createDiv({ cls: "rca-editor-error", text: row.error });
      return;
    }
    if (row.state === "same-file") {
      el.createDiv({ cls: "rca-lib-muted", text: row.note });
      return;
    }
    if (row.state === "added" || row.state === "attached") return;

    const { result } = row;
    if (result.data) {
      const head = el.createDiv({ cls: "rca-identifier-head" });
      if (!row.existing) {
        const box = head.createEl("input", { type: "checkbox", attr: { "aria-label": "Add this reference" } });
        box.checked = row.selected;
        box.onchange = () => {
          row.selected = box.checked;
          this.updateAddButton();
          this.updateLearned();
        };
      }
      renderTitleReview(head.createDiv({ cls: "rca-identifier-title" }), row.title, { onChange: () => this.updateLearned() });
      const data = result.data;
      el.createDiv({ cls: "rca-lib-muted", text: [formatCreatorsShort(data), data.year, data["container-title"] || data.publisher, `via ${result.source}`].filter(Boolean).join(" · ") });
      el.createDiv({ cls: "rca-lib-muted", text: `${result.how}. Abstract: ${result.abstract ? "yes" : "none found"}.` });
    }
    for (const note of result.notes || []) el.createDiv({ cls: "rca-lib-warning", text: note });
    if (row.existing) {
      el.createDiv({ cls: "rca-lib-muted", text: `Already in the library as @${row.existing.citekey} (${formatCreatorsShort(row.existing)} ${row.existing.year || ""}).` });
    }
    if (result.candidates?.length > 1 || (!result.data && result.candidates?.length)) this.renderCandidates(el, row);

    const actions = el.createDiv({ cls: "rca-pdf-add-actions" });
    if (row.existing) {
      const attach = actions.createEl("button", { text: row.existing.pdf ? `Replace @${row.existing.citekey}'s PDF with this one` : `Attach this PDF to @${row.existing.citekey}` });
      attach.onclick = () => void this.attachToExisting(row);
    } else if (result.data) {
      actions.createEl("button", { text: "Edit…" }).onclick = () => this.openEditor(row);
    } else {
      const ai = referenceAi(this.plugin) && row.state !== "no-text";
      actions.createEl("button", { text: ai ? "Fill in with AI…" : "Fill in…", cls: "mod-cta" }).onclick = () => this.openEditor(row);
    }
  }

  // Works that fit the PDF (or partly do): picking one looks it up and checks it again.
  renderCandidates(el, row) {
    const list = el.createDiv({ cls: "rca-pdf-add-candidates" });
    list.createDiv({ cls: "rca-lib-muted", text: row.result.data ? "Other works that fit:" : "Partly matching works:" });
    for (const candidate of row.result.candidates) {
      if (candidate.doi && candidate.doi === row.result.data?.doi) continue;
      const item = list.createDiv({ cls: "rca-pdf-add-candidate" });
      item.createSpan({ text: candidateText(candidate) });
      const use = item.createEl("a", { cls: "rca-editor-link", text: "Use this one" });
      use.onclick = () => void this.useCandidate(row, candidate);
    }
  }

  async useCandidate(row, candidate) {
    const found = await lookupIdentifier({ kind: "doi", value: candidate.doi }, { email: this.email });
    if (!found.ok) {
      new Notice(found.error, 6000);
      return;
    }
    const check = checkRecord(found.data, row.clues, found);
    row.result = {
      ...row.result,
      status: check.confirmed ? "verified" : "review",
      data: found.data,
      abstract: found.abstract || "",
      source: found.source,
      how: check.confirmed ? "you chose it; checked against the PDF's text" : check.fits ? "you chose it; its title is in the PDF, but the record names no authors to check" : "you chose it; it only partly matches the PDF",
      notes: check.notes,
      sources: recordSources(found.data, row.clues)
    };
    this.settle(row);
    this.renderRow(row);
    this.updateAddButton();
  }

  openEditor(row) {
    const { result, clues } = row;
    const ai = row.state === "no-text" ? null : referenceAi(this.plugin);
    const haystack = clues ? cluesText(clues) : "";
    const data = result.data ? { ...result.data, title: row.title ? reviewedTitle(row.title) : result.data.title } : result.guessedTitle ? { title: result.guessedTitle } : {};
    new ItemEditorModal(this.app, {
      mode: "create",
      heading: `Add a reference from ${row.file.name}`,
      email: this.email,
      ai,
      aiOpen: ai && !result.data ? true : null,
      keep: this.keep,
      onLearn: (words) => this.plugin.learnKeepCapitalized(words),
      takenCitekeys: this.library.takenCitekeys(),
      data,
      abstract: result.abstract || "",
      sources: result.data ? { ...result.sources } : result.guessedTitle ? { title: "pdf" } : {},
      status: (result.notes || []).join(" "),
      pdf: clues ? { name: row.file.name, text: aiText(clues), check: (field, value) => inPdf(field, value, haystack) } : null,
      autoAsk: ai && !result.data ? AUTO_ASK : null,
      onSubmit: async ({ data: saved, abstract }) => {
        const file = await this.createWithPdf(row, saved, abstract);
        new Notice(`Created ${file.basename} with its PDF.`);
        this.afterAdding([file]);
      }
    }).open();
  }

  async createWithPdf(row, data, abstract) {
    const file = await this.library.createItem(data, { abstract, collection: this.collection });
    await this.library.attachPdf({ citekey: file.basename, file, pdf: null }, { data: row.file.data });
    Object.assign(row, { state: "added", citekey: file.basename, selected: false });
    this.created.push(file);
    if (this.contentEl.isConnected) {
      this.renderRow(row);
      this.updateAddButton();
    }
    return file;
  }

  async attachToExisting(row) {
    const entry = this.library.entryByCitekey(row.existing.citekey) || row.existing;
    if (await this.plugin.actions.attachPdf(entry, { data: row.file.data }, row.file.name)) {
      Object.assign(row, { state: "attached", citekey: entry.citekey });
      this.renderRow(row);
      this.convert([entry.citekey]);
    }
  }

  updateLearned() {
    const words = this.learnedWords();
    this.learnedEl.setText(words.length > 0 ? `Will keep capitalized from now on: ${words.join(", ")}` : "");
  }

  learnedWords() {
    return Array.from(new Set(this.chosen().filter((row) => row.title).flatMap((row) => reviewedKeepWords(row.title))));
  }

  chosen() {
    return this.rows.filter((row) => row.selected && row.result?.data && !row.existing && ["verified", "review"].includes(row.state));
  }

  updateAddButton() {
    const count = this.chosen().length;
    this.addButton.disabled = count === 0;
    this.addButton.setText(count > 1 ? `Add ${count} references` : "Add reference");
  }

  async add() {
    const chosen = this.chosen();
    const done = busyButton(this.addButton, chosen.length > 1 ? `Adding ${chosen.length} references…` : "Adding…");
    const learned = this.learnedWords();
    const files = [];
    for (const row of chosen) {
      try {
        const data = { ...row.result.data, title: row.title ? reviewedTitle(row.title) : row.result.data.title };
        files.push(await this.createWithPdf(row, data, row.result.abstract));
      } catch (error) {
        new Notice(`Could not add ${row.file.name}: ${error.message || error}`, 8000);
      }
    }
    if (learned.length > 0) await this.plugin.learnKeepCapitalized(learned);
    if (files.length > 0) new Notice(`Added ${files.length} reference${files.length > 1 ? "s" : ""} with their PDFs.`);
    done();
    this.updateAddButton();
    this.afterAdding(files);
    // Close once nothing is left to decide.
    if (!this.rows.some((row) => ["reading", "verified", "review", "unidentified", "no-text"].includes(row.state) && !row.existing)) this.close();
  }

  afterAdding(files) {
    if (files.length === 0) return;
    this.onAdded(files);
    this.convert(files.map((file) => file.basename));
  }

  // Full texts for the new PDFs, once the metadata cache knows them.
  convert(citekeys) {
    if (!this.convertBox?.checked) return;
    window.setTimeout(() => {
      const entries = citekeys.map((citekey) => this.library.entryByCitekey(citekey)).filter((entry) => entry?.pdf);
      if (entries.length > 0) this.plugin.fulltext.enqueue(entries, { auto: true });
    }, 1200);
  }
}

// Resolves with [{ name, data }] for the PDFs chosen in the system file dialog (empty if none).
export function pickPdfFiles() {
  return new Promise((resolve) => {
    const input = activeDocument.createElement("input");
    input.type = "file";
    input.accept = ".pdf,application/pdf";
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      resolve(await Promise.all(files.map(async (file) => ({ name: file.name, data: await file.arrayBuffer() }))));
    };
    input.click();
  });
}

// PDFs among dropped or picked files; tells about the others.
export function onlyPdfs(files) {
  const pdfs = files.filter((file) => /\.pdf$/i.test(file.name));
  const others = files.length - pdfs.length;
  if (others > 0) new Notice(`Only PDFs can be added this way: ${others} other file${others > 1 ? "s were" : " was"} skipped.`, 6000);
  return pdfs;
}

function loadPreference(app, key, fallback) {
  try {
    return app.loadLocalStorage?.(key) || fallback;
  } catch {
    return fallback;
  }
}

function savePreference(app, key, value) {
  try {
    app.saveLocalStorage?.(key, value);
  } catch {
    // Only a preference.
  }
}
