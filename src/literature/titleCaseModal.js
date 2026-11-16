import { Modal, Notice } from "obsidian";
import { formatCreatorsShort } from "./entries.js";
import { toSentenceCase, toTitleCase } from "./titleCase.js";
import { renderTitleReview, reviewedKeepWords, reviewedTitle, titleReviewState } from "./titleReview.js";

const CASES = {
  sentence: { label: "Sentence case", name: "sentence case", convert: toSentenceCase },
  title: { label: "Title Case", name: "title case", convert: toTitleCase }
};

// Changes the capitalization of the selected references' titles, after reviewing each one like
// the Add by DOI preview does. Titles that need no change are listed but not selected.
export class TitleCaseModal extends Modal {
  constructor(app, { entries, library, keep, onLearn = async () => {} }) {
    super(app);
    this.entries = entries.filter((entry) => entry.title);
    this.library = library;
    this.keep = keep;
    this.onLearn = onLearn;
    this.caseId = "sentence";
  }

  onOpen() {
    this.modalEl.addClass("rca-identifier-modal");
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Change title case" });
    const choice = contentEl.createDiv({ cls: "rca-title-case-choice" });
    for (const [id, option] of Object.entries(CASES)) {
      const label = choice.createEl("label");
      const radio = label.createEl("input", { type: "radio", attr: { name: "rca-title-case" } });
      radio.checked = id === this.caseId;
      radio.onchange = () => {
        this.caseId = id;
        this.renderRows();
      };
      label.appendText(` ${option.label}`);
    }
    contentEl.createEl("p", {
      cls: "rca-lib-muted",
      text: "The library keeps titles in sentence case; styles that want title case convert them when citing. Highlighted words were changed: click one to keep its original form."
    });
    this.rowsEl = contentEl.createDiv({ cls: "rca-identifier-results" });
    this.learnedEl = contentEl.createDiv({ cls: "rca-title-learned" });
    const footer = contentEl.createDiv({ cls: "rca-approval-actions" });
    footer.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    this.applyButton = footer.createEl("button", { cls: "mod-cta" });
    this.applyButton.onclick = () => void this.apply();
    this.renderRows();
  }

  renderRows() {
    const option = CASES[this.caseId];
    this.rows = this.entries.map((entry) => {
      const state = titleReviewState(entry.title, option.convert(entry.title, this.keep));
      return { entry, state, selected: state.converted };
    });
    this.rowsEl.empty();
    for (const row of this.rows) {
      const el = this.rowsEl.createDiv({ cls: "rca-identifier-row" });
      const head = el.createDiv({ cls: "rca-identifier-head" });
      const box = head.createEl("input", { type: "checkbox", attr: { "aria-label": "Change this title" } });
      box.checked = row.selected;
      box.onchange = () => {
        row.selected = box.checked;
        this.update();
      };
      const body = head.createDiv({ cls: "rca-identifier-title" });
      renderTitleReview(body.createDiv(), row.state, { caseName: option.name, onChange: () => this.update() });
      body.createDiv({
        cls: "rca-lib-muted",
        text: [formatCreatorsShort(row.entry), row.entry.year, row.state.converted ? "" : `already in ${option.name} (or not English)`].filter(Boolean).join(" · ")
      });
    }
    this.update();
  }

  changes() {
    return this.rows.filter((row) => row.selected && reviewedTitle(row.state) !== row.entry.title);
  }

  update() {
    const count = this.changes().length;
    this.applyButton.setText(count === 1 ? "Change 1 title" : `Change ${count} titles`);
    this.applyButton.disabled = count === 0;
    const words = this.learnedWords();
    this.learnedEl.setText(words.length > 0 ? `Will keep capitalized from now on: ${words.join(", ")}` : "");
  }

  learnedWords() {
    return Array.from(new Set(this.rows.filter((row) => row.selected).flatMap((row) => reviewedKeepWords(row.state))));
  }

  async apply() {
    const changes = this.changes();
    const learned = this.learnedWords();
    this.applyButton.disabled = true;
    let done = 0;
    for (const row of changes) {
      try {
        await this.library.setTitle(row.entry.file, reviewedTitle(row.state));
        done += 1;
      } catch (error) {
        new Notice(`Could not change the title of ${row.entry.citekey}: ${error.message}`, 8000);
      }
    }
    if (learned.length > 0) await this.onLearn(learned);
    new Notice(`Changed ${done} title${done === 1 ? "" : "s"}.`);
    this.close();
  }
}
