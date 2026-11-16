import { Modal } from "obsidian";

// Small awaitable dialogs: `await new TextPromptModal(...).openAndWait()` resolves to the entered
// text (or null), `await new ConfirmModal(...).openAndWait()` to true/false.

export class TextPromptModal extends Modal {
  constructor(app, { title, placeholder = "", value = "", confirmText = "OK" }) {
    super(app);
    this.options = { title, placeholder, value, confirmText };
    this.resolve = null;
  }

  openAndWait() {
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.open();
    });
  }

  onOpen() {
    this.modalEl.addClass("rca-prompt-modal");
    const { contentEl } = this;
    contentEl.createEl("h2", { text: this.options.title });
    const input = contentEl.createEl("input", { type: "text", cls: "rca-prompt-input", placeholder: this.options.placeholder });
    input.value = this.options.value;
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        this.finish(input.value);
      }
    });
    const actions = contentEl.createDiv({ cls: "rca-approval-actions" });
    actions.createEl("button", { text: "Cancel" }).onclick = () => this.finish(null);
    actions.createEl("button", { text: this.options.confirmText, cls: "mod-cta" }).onclick = () => this.finish(input.value);
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
  }

  onClose() {
    if (this.resolve) this.finish(null);
  }

  finish(value) {
    const resolve = this.resolve;
    this.resolve = null;
    if (resolve) resolve(value);
    this.close();
  }
}

// With `checkbox: { label, checked }`, read the final state from `modal.checked` after it resolves.
export class ConfirmModal extends Modal {
  constructor(app, { title, message, confirmText = "OK", warning = false, checkbox = null }) {
    super(app);
    this.options = { title, message, confirmText, warning, checkbox };
    this.checked = Boolean(checkbox?.checked);
    this.resolve = null;
  }

  openAndWait() {
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.open();
    });
  }

  onOpen() {
    this.modalEl.addClass("rca-prompt-modal");
    const { contentEl } = this;
    contentEl.createEl("h2", { text: this.options.title });
    contentEl.createEl("p", { text: this.options.message });
    if (this.options.checkbox) {
      const label = contentEl.createEl("label", { cls: "rca-confirm-checkbox" });
      const box = label.createEl("input", { type: "checkbox" });
      box.checked = this.checked;
      box.onchange = () => {
        this.checked = box.checked;
      };
      label.appendText(this.options.checkbox.label);
    }
    const actions = contentEl.createDiv({ cls: "rca-approval-actions" });
    actions.createEl("button", { text: "Cancel" }).onclick = () => this.finish(false);
    actions.createEl("button", { text: this.options.confirmText, cls: this.options.warning ? "mod-warning" : "mod-cta" }).onclick = () => this.finish(true);
  }

  onClose() {
    if (this.resolve) this.finish(false);
  }

  finish(value) {
    const resolve = this.resolve;
    this.resolve = null;
    if (resolve) resolve(value);
    this.close();
  }
}
