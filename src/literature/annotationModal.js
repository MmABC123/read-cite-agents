import { Modal } from "obsidian";
import { ANNOTATION_COLORS } from "./annotations.js";

// Comment box for a highlight: shows the quote, lets the user write a comment and change the
// colour and style (highlight or underline). ⌘/Ctrl+Enter saves; Esc (or closing) cancels.
// `result` resolves to { comment, color, style } on save and null when cancelled.
export class AnnotationCommentModal extends Modal {
  constructor(app, { quote = "", comment = "", color = "", style = "highlight", pageLabel = "", title = "Add a comment", cancelLabel = "Cancel" }) {
    super(app);
    this.options = { quote, comment, color, pageLabel, title, cancelLabel };
    this.color = color;
    this.style = style === "underline" ? "underline" : "highlight";
    this.saved = null;
    this.result = new Promise((resolve) => {
      this.resolve = resolve;
    });
  }

  onOpen() {
    const { quote, comment, pageLabel, title, cancelLabel } = this.options;
    this.modalEl.addClass("rca-annotation-modal");
    const { contentEl } = this;
    contentEl.createEl("h3", { text: title });
    const quoteEl = contentEl.createDiv({ cls: "rca-annotation-quote" });
    quoteEl.setText(quote || "(no text)");
    if (pageLabel) contentEl.createDiv({ cls: "rca-lib-muted", text: `p. ${pageLabel}` });

    const colors = contentEl.createDiv({ cls: "rca-annotation-colors" });
    const renderColors = () => {
      colors.empty();
      for (const color of ANNOTATION_COLORS) {
        const swatch = colors.createEl("button", { cls: `rca-annotation-swatch${this.color === color.id ? " is-active" : ""}`, attr: { "aria-label": color.label } });
        swatch.setCssProps({ "--swatch": color.hex });
        swatch.onclick = () => {
          this.color = color.id;
          renderColors();
        };
      }
      const styles = colors.createDiv({ cls: "rca-annotation-styles" });
      for (const [id, label] of [["highlight", "Highlight"], ["underline", "Underline"]]) {
        const button = styles.createEl("button", { cls: `rca-annotation-style is-${id}${this.style === id ? " is-active" : ""}`, text: label });
        button.onclick = () => {
          this.style = id;
          renderColors();
        };
      }
    };
    renderColors();

    this.input = contentEl.createEl("textarea", { cls: "rca-annotation-input", attr: { placeholder: "Your comment on this passage (optional)" } });
    this.input.value = comment;
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        this.save();
      }
    });
    const actions = contentEl.createDiv({ cls: "rca-approval-actions" });
    actions.createSpan({ cls: "rca-lib-muted rca-annotation-hint", text: "⌘/Ctrl + Enter to save · Esc to cancel" });
    actions.createEl("button", { text: cancelLabel }).onclick = () => this.close();
    actions.createEl("button", { text: "Save", cls: "mod-cta" }).onclick = () => this.save();
    window.setTimeout(() => this.input.focus(), 0);
  }

  save() {
    this.saved = { comment: this.input.value.trim(), color: this.color, style: this.style };
    this.close();
  }

  onClose() {
    this.contentEl.empty();
    this.resolve(this.saved);
  }
}
