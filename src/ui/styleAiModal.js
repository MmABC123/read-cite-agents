import { Modal, Notice } from "obsidian";
import addinFiles from "rca:word-addin";
import { askAiJson } from "../literature/referenceAiEnv.js";
import { elapsed, showBusy } from "./busy.js";
import { webSearchToggle } from "./webToggle.js";
import { STYLES_FOLDER, addStyleFiles, builtInStyles, collectStyles, parseStyleInfo, readStyleFiles } from "../word/styles.js";
import { builtInLocales, checkStyle, loadCiteHelpers, loadCiteproc } from "../word/styleCheck.js";
import { newStyleId, renameStyle, runStyleTurn, styleFileName } from "../word/styleAi.js";

// "New citation style with AI" (Settings → Word citations → Citation styles): the user describes
// the style they want, the AI builds it (word/styleAi.js), the plugin checks it with sample
// references (word/styleCheck.js) and shows the result. The user can ask for changes, rename it,
// and save it to the Styles folder, where Word offers it under Style → Change…. A style that
// failed the check can't be saved.

const EXAMPLES = [
  "APA 7, but Chinese references first, sorted by pinyin",
  "Numbered [1], [2] in the order cited, the reference list in that order",
  "The style of the journal "
];

export class StyleAiModal extends Modal {
  // onSaved(): after a style was saved (the settings redraw their list).
  constructor(plugin, { onSaved = null } = {}) {
    super(plugin.app);
    this.plugin = plugin;
    this.onSaved = onSaved;
    this.transcript = [];
    this.draft = null;
    this.id = null;
    this.controller = null;
  }

  onOpen() {
    this.modalEl.addClass("rca-style-ai-modal");
    this.setTitle("New citation style with AI");
    const { contentEl } = this;
    contentEl.createEl("p", {
      cls: "rca-style-ai-intro",
      text: "Describe the style you want: a known style, a journal's name, or how citations and the reference list should look. The AI writes it as a CSL style, which is checked here with sample references before you can save it. Nothing from your library is sent."
    });
    this.examples = contentEl.createDiv({ cls: "rca-style-ai-examples" });
    this.examples.createSpan({ cls: "rca-style-ai-examples-label", text: "For example:" });
    for (const example of EXAMPLES) {
      const chip = this.examples.createEl("button", { cls: "rca-style-ai-example", text: example.trim() ? example.replace(/ $/, " …") : example });
      chip.onclick = () => {
        this.input.value = example;
        this.input.focus();
        this.input.setSelectionRange(example.length, example.length);
      };
    }
    this.log = contentEl.createDiv({ cls: "rca-style-ai-log" });
    this.result = contentEl.createDiv({ cls: "rca-style-ai-result" });
    this.result.hide();
    this.status = contentEl.createDiv({ cls: "rca-style-ai-status" });
    this.status.hide();

    const composer = contentEl.createDiv({ cls: "rca-style-ai-composer" });
    this.input = composer.createEl("textarea", { placeholder: "e.g. APA 7, but Chinese references first, sorted by pinyin" });
    this.input.rows = 3;
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (!this.controller) void this.send();
      }
    });
    const tools = composer.createDiv({ cls: "rca-style-ai-tools" });
    this.web = webSearchToggle(tools, this.plugin, "webSearchStyle");
    tools.createSpan({ cls: "rca-style-ai-hint", text: "With Web on, the AI looks up a journal's reference guidelines." });
    this.sendButton = tools.createEl("button", { cls: "mod-cta", text: "Create" });
    this.sendButton.onclick = () => (this.controller ? this.controller.abort() : void this.send());

    const actions = contentEl.createDiv({ cls: "rca-approval-actions" });
    actions.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    this.saveButton = actions.createEl("button", { text: "Save style" });
    this.saveButton.disabled = true;
    this.saveButton.onclick = () => void this.save();
    window.setTimeout(() => this.input.focus(), 0);
  }

  onClose() {
    this.controller?.abort();
    this.contentEl.empty();
  }

  // The styles at hand and the check, from the add-in's files and the Styles folder as it is now.
  async context() {
    const builtIns = builtInStyles(addinFiles);
    const files = await readStyleFiles(this.app.vault);
    const fromFolder = collectStyles(files, builtIns).filter((style) => style.problems.length === 0);
    const styles = [
      ...builtIns.map(({ text }) => {
        const info = parseStyleInfo(text);
        return { id: info.id, title: info.title, locale: info.locale, builtIn: true, xml: text };
      }),
      ...fromFolder.map((style) => ({ id: style.id, title: style.label, locale: style.locale, builtIn: false, xml: files.find((file) => file.path === style.path).text }))
    ];
    const taken = new Set([
      ...collectStyles(files, builtIns).map((style) => style.id).filter(Boolean),
      ...files.map((file) => `urn:rca:style:${file.path.split("/").pop().replace(/\.[^.]+$/, "")}`)
    ]);
    const CSL = loadCiteproc(addinFiles);
    const cite = loadCiteHelpers(addinFiles);
    const locales = builtInLocales(addinFiles);
    const check = (xml) => checkStyle(xml, { CSL, cite, builtIns, locales, files, path: `${STYLES_FOLDER}/${styleFileName(parseStyleInfo(xml)?.id || "style")}` });
    return { styles, taken, check };
  }

  async send() {
    const text = this.input.value.trim();
    if (!text) return;
    this.input.value = "";
    this.examples.hide();
    this.bubble("user", text);
    this.transcript.push({ role: "user", text });
    this.controller = new AbortController();
    const { signal } = this.controller;
    const web = this.web.isOn();
    this.sendButton.setText("Stop");
    this.status.show();
    const started = Date.now();
    let step = "Thinking…";
    const show = () => showBusy(this.status, `${step} ${elapsed(started)}`);
    show();
    const timer = window.setInterval(show, 1000);
    try {
      const { styles, taken, check } = await this.context();
      const result = await runStyleTurn(this.transcript, {
        ask: (prompt, schema) => askAiJson(this.plugin, prompt, schema, signal, { web }),
        check,
        styles,
        draft: this.draft,
        idFor: (title) => (this.id ??= newStyleId(title, taken)),
        web,
        onStep: (text) => {
          step = text;
          show();
        }
      });
      if (result.action === "propose") {
        this.draft = { xml: result.xml, base: result.base, title: result.title, notes: result.notes, check: result.check };
        if (result.message) this.bubble("ai", result.message);
        this.showDraft();
      } else if (result.action === "failed") {
        this.bubble("ai", `${result.message} Last problem: ${result.problem}. Try describing it another way.`, true);
      } else {
        this.bubble("ai", result.message);
      }
    } catch (error) {
      if (error.name !== "AbortError") this.bubble("ai", `Read Cite + Agents: ${error.message}`, true);
      else this.bubble("ai", "Stopped.", true);
    } finally {
      window.clearInterval(timer);
      this.controller = null;
      this.status.hide();
      this.sendButton.setText(this.draft ? "Revise" : "Create");
      this.input.placeholder = this.draft ? "Ask for changes, e.g. put the year at the end" : this.input.placeholder;
      this.input.focus();
    }
  }

  bubble(who, text, isError = false) {
    const bubble = this.log.createDiv({ cls: `rca-style-ai-bubble is-${who}${isError ? " is-error" : ""}`, text });
    bubble.scrollIntoView({ block: "nearest" });
  }

  // The checked style: its name (editable), what the AI says about it, the samples rendered with it,
  // and its CSL.
  showDraft() {
    const { draft } = this;
    const el = this.result;
    el.empty();
    el.show();
    const head = el.createDiv({ cls: "rca-style-ai-head" });
    head.createSpan({ cls: "rca-style-ai-ok", text: "✓ Checked" });
    this.nameInput = head.createEl("input", { type: "text", cls: "rca-style-ai-name", attr: { "aria-label": "Style name" } });
    this.nameInput.value = draft.title;
    if (draft.notes.length) {
      const notes = el.createEl("ul", { cls: "rca-style-ai-notes" });
      for (const note of draft.notes) notes.createEl("li", { text: note });
    }
    for (const warning of draft.check.warnings) el.createDiv({ cls: "rca-style-ai-warning", text: `Note: ${warning}.` });
    const sample = el.createDiv({ cls: "rca-style-ai-sample" });
    sample.createDiv({ cls: "rca-style-ai-label", text: "In the text (sample references)" });
    sample.createDiv({ cls: "rca-style-ai-citation", text: draft.check.preview.citation });
    sample.createDiv({ cls: "rca-style-ai-label", text: "Reference list" });
    const list = sample.createDiv({ cls: "rca-style-ai-bibliography" });
    for (const entry of draft.check.preview.bibliography) list.createDiv({ text: entry });
    const details = el.createEl("details", { cls: "rca-style-ai-xml" });
    details.createEl("summary", { text: `CSL (${this.id ? styleFileName(this.id) : "style.csl"})` });
    details.createEl("pre", { text: draft.xml });
    this.saveButton.disabled = false;
    this.saveButton.addClass("mod-cta");
  }

  async save() {
    if (!this.draft) return;
    const title = this.nameInput.value.trim() || this.draft.title;
    const xml = title === this.draft.title ? this.draft.xml : renameStyle(this.draft.xml, title);
    const name = styleFileName(this.id);
    this.saveButton.disabled = true;
    try {
      const [result] = await addStyleFiles(this.app, [{ name, text: xml }]);
      if (result.problem) throw new Error(result.problem);
      new Notice(`Added ${title} to the citation styles. In Word, pick it under Style → Change….`, 8000);
      this.onSaved?.();
      this.close();
    } catch (error) {
      new Notice(`Read Cite + Agents: ${error.message}`, 10000);
      this.saveButton.disabled = false;
    }
  }
}
