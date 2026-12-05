import { Modal, Notice } from "obsidian";
import { formatCreatorsShort } from "./entries.js";
import { lookupIdentifier, parseIdentifiers } from "./lookup.js";
import { keepSet, toSentenceCase } from "./titleCase.js";
import { renderTitleReview, reviewedKeepWords, reviewedTitle, titleReviewState } from "./titleReview.js";
import { busyButton, showBusy } from "../ui/busy.js";

// Paste DOIs / ISBNs (one or many, links and hyphens are fine) → look them up → review → add.
// References already in the library (same DOI or ISBN) are shown but not added again. Titles in
// title case are converted to sentence case for review (see titleReview.js); words switched back
// to capitalized are passed to `onLearn` for the "keep capitalized" list.
export class AddByIdentifierModal extends Modal {
  constructor(app, { library, email = "", collection = null, keep = keepSet(), onLearn = async () => {}, onAdded = () => {} }) {
    super(app);
    this.library = library;
    this.email = email;
    this.keep = keep;
    this.onLearn = onLearn;
    this.collection = collection;
    this.onAdded = onAdded;
    this.rows = [];
  }

  onOpen() {
    this.modalEl.addClass("rca-identifier-modal");
    const { contentEl } = this;
    this.setTitle("Add by DOI or ISBN");
    contentEl.createEl("p", {
      cls: "rca-lib-muted",
      text: "Paste one or more DOIs or ISBNs — doi.org links, hyphens and surrounding text are fine. Titles are saved in sentence case: highlighted words were lowercased, and a click keeps one capitalized."
    });
    this.input = contentEl.createEl("textarea", {
      cls: "rca-identifier-input",
      placeholder: "10.1146/annurev-psych-020821-125100\n978-1-4625-2876-9"
    });
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void this.lookUp();
    });
    const lookRow = contentEl.createDiv({ cls: "rca-identifier-actions" });
    this.lookButton = lookRow.createEl("button", { text: "Look up", cls: "mod-cta" });
    this.lookButton.onclick = () => void this.lookUp();
    lookRow.createSpan({ cls: "rca-lib-muted", text: "⌘/Ctrl + Enter" });

    this.resultsEl = contentEl.createDiv({ cls: "rca-identifier-results" });
    this.learnedEl = contentEl.createDiv({ cls: "rca-title-learned" });
    const footer = contentEl.createDiv({ cls: "rca-approval-actions" });
    if (this.collection) footer.createSpan({ cls: "rca-lib-muted rca-identifier-target", text: `Adds to “${this.collection}”` });
    footer.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    this.addButton = footer.createEl("button", { text: "Add", cls: "mod-cta" });
    this.addButton.onclick = () => void this.add();
    this.updateAddButton();
    window.setTimeout(() => this.input.focus(), 0);
  }

  async lookUp() {
    const identifiers = parseIdentifiers(this.input.value);
    this.resultsEl.empty();
    if (identifiers.length === 0) {
      this.resultsEl.createDiv({ cls: "rca-editor-error", text: "No DOI or valid ISBN found in the text." });
      this.rows = [];
      this.updateAddButton();
      return;
    }
    const entries = this.library.entries();
    const looked = busyButton(this.lookButton, "Looking up…");
    this.rows = identifiers.map((identifier) => ({ identifier, state: "loading", selected: true, element: this.resultsEl.createDiv({ cls: "rca-identifier-row" }) }));
    this.rows.forEach((row) => this.renderRow(row));
    // A few at a time: polite to the metadata services and still quick for a pasted list.
    const queue = [...this.rows];
    const worker = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        const existing = findExisting(entries, row.identifier);
        if (existing) {
          Object.assign(row, { state: "duplicate", existing, selected: false });
        } else {
          const result = await lookupIdentifier(row.identifier, { email: this.email });
          Object.assign(row, result.ok ? { state: "found", result } : { state: "failed", error: result.error, selected: false });
          if (result.ok && findExistingByData(entries, result.data)) {
            Object.assign(row, { state: "duplicate", existing: findExistingByData(entries, result.data), selected: false });
          }
        }
        this.renderRow(row);
        this.updateAddButton();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    looked();
  }

  renderRow(row) {
    const el = row.element;
    el.empty();
    el.className = `rca-identifier-row is-${row.state}`;
    const label = `${row.identifier.kind.toUpperCase()} ${row.identifier.value}`;
    if (row.state === "loading") {
      showBusy(el.createDiv({ cls: "rca-lib-muted" }), `${label}: looking up…`);
      return;
    }
    if (row.state === "failed") {
      el.createDiv({ text: label });
      el.createDiv({ cls: "rca-editor-error", text: row.error });
      return;
    }
    if (row.state === "duplicate") {
      el.createDiv({ text: row.existing.title });
      el.createDiv({ cls: "rca-lib-muted", text: `Already in the library as @${row.existing.citekey} — not added again.` });
      return;
    }
    const { data, abstract, source, abstractSource, note } = row.result;
    row.title ||= titleReviewState(data.title || "", toSentenceCase(data.title || "", this.keep));
    const head = el.createDiv({ cls: "rca-identifier-head" });
    const box = head.createEl("input", { type: "checkbox", attr: { "aria-label": "Add this reference" } });
    box.checked = row.selected;
    box.onchange = () => {
      row.selected = box.checked;
      this.updateAddButton();
      this.updateLearned();
    };
    renderTitleReview(head.createDiv({ cls: "rca-identifier-title" }), row.title, { onChange: () => this.updateLearned() });
    el.createDiv({
      cls: "rca-lib-muted",
      text: [formatCreatorsShort(data), data.year, data["container-title"] || data.publisher, `via ${source}`].filter(Boolean).join(" · ")
    });
    el.createDiv({ cls: "rca-lib-muted", text: abstract ? `Abstract: yes (${abstractSource || source})` : "Abstract: none found" });
    if (note) el.createDiv({ cls: "rca-lib-warning", text: note });
  }

  // Tells which words the Add will remember as "keep capitalized".
  updateLearned() {
    const words = this.learnedWords();
    this.learnedEl.setText(words.length > 0 ? `Will keep capitalized from now on: ${words.join(", ")}` : "");
  }

  learnedWords() {
    return Array.from(new Set(this.rows.filter((row) => row.state === "found" && row.selected && row.title).flatMap((row) => reviewedKeepWords(row.title))));
  }

  updateAddButton() {
    const count = this.rows.filter((row) => row.state === "found" && row.selected).length;
    this.addButton.disabled = count === 0;
    this.addButton.setText(count > 1 ? `Add ${count} references` : "Add reference");
  }

  async add() {
    const chosen = this.rows.filter((row) => row.state === "found" && row.selected);
    busyButton(this.addButton, chosen.length > 1 ? `Adding ${chosen.length} references…` : "Adding…");
    const created = [];
    const learned = this.learnedWords();
    for (const row of chosen) {
      try {
        const data = { ...row.result.data, title: reviewedTitle(row.title) };
        created.push(await this.library.createItem(data, { abstract: row.result.abstract, collection: this.collection }));
      } catch (error) {
        new Notice(`Could not add ${row.identifier.value}: ${error.message}`, 8000);
      }
    }
    if (learned.length > 0) await this.onLearn(learned);
    if (created.length > 0) {
      new Notice(`Added ${created.length} reference${created.length > 1 ? "s" : ""}.`);
      this.onAdded(created);
    }
    this.close();
  }
}

function normalizeIsbn(value) {
  return String(value || "").replace(/[-\s]/g, "").toUpperCase();
}

function findExisting(entries, identifier) {
  if (identifier.kind === "doi") return entries.find((entry) => entry.doi && entry.doi.toLowerCase() === identifier.value.toLowerCase()) || null;
  return entries.find((entry) => entry.isbn && normalizeIsbn(entry.isbn) === identifier.value) || null;
}

// An ISBN lookup can return a book whose DOI is already in the library, and vice versa.
function findExistingByData(entries, data) {
  if (data.doi) {
    const byDoi = findExisting(entries, { kind: "doi", value: data.doi });
    if (byDoi) return byDoi;
  }
  return data.isbn ? findExisting(entries, { kind: "isbn", value: normalizeIsbn(data.isbn) }) : null;
}
