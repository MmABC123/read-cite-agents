import { Modal, Notice, requestUrl } from "obsidian";
import { STYLES_FOLDER, addStyleFiles, parseStyleInfo } from "../word/styles.js";
import { STYLE_LIST_URL, describeFormat, downloadStyle, parseStyleList, searchStyles, suggestedStyles } from "../word/styleRepository.js";
import { loadStyleContext } from "./styleContext.js";
import { showBusy } from "./busy.js";

// "Find a citation style" (Settings → Word citations → Citation styles): search the official CSL
// style repository (word/styleRepository.js) for a general style or a journal's, see the one picked
// rendered with sample references, and add it to the Styles folder with what it needs (its parent
// style, its language). Not found, or wanted changed: the AI (ui/styleAiModal.js) takes over.

const LIST_MAX_AGE = 24 * 60 * 60 * 1000;
let cachedList = null;

async function getText(url) {
  const response = await requestUrl({ url, throw: false });
  if (response.status !== 200) throw new Error(`${url} answered ${response.status}`);
  return response.text;
}

// The repository's list, fetched once a day at most.
async function styleList() {
  if (cachedList && Date.now() - cachedList.at < LIST_MAX_AGE) return cachedList.promise;
  const promise = getText(STYLE_LIST_URL).then((text) => parseStyleList(JSON.parse(text)));
  cachedList = { at: Date.now(), promise };
  promise.catch(() => {
    if (cachedList?.promise === promise) cachedList = null;
  });
  return promise;
}

export class FindStyleModal extends Modal {
  // query: text to search for at once; name: a repository style to pick at once (as the AI names
  // it); onSaved(): after a style was added; askAi(query): opens the AI with the search text.
  constructor(plugin, { query = "", name = "", onSaved = null, askAi = null } = {}) {
    super(plugin.app);
    this.plugin = plugin;
    this.query = query;
    this.name = name;
    this.onSaved = onSaved;
    this.askAi = askAi;
    this.list = null;
    this.installed = new Map();
    this.picked = null;
    this.download = null;
    this.searchTimer = null;
  }

  onOpen() {
    this.modalEl.addClass("rca-find-style-modal");
    this.setTitle("Find a citation style");
    const { contentEl } = this;
    contentEl.createEl("p", {
      cls: "rca-style-ai-intro",
      text: "Search the official CSL style repository (zotero.org/styles) for a general style, such as Chicago, Harvard or Vancouver, or for your journal. Pick one to see it with sample references; adding it brings what it needs along."
    });
    this.input = contentEl.createEl("input", {
      type: "search",
      cls: "rca-find-style-input",
      attr: { placeholder: "A style or a journal, e.g. Chicago author-date, Harvard, Nature", "aria-label": "Style or journal" }
    });
    this.input.value = this.query;
    this.input.addEventListener("input", () => {
      this.unpick();
      window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.showResults(), 150);
    });
    this.status = contentEl.createDiv({ cls: "rca-find-style-status" });
    this.results = contentEl.createDiv({ cls: "rca-find-style-results", attr: { role: "listbox", "aria-label": "Styles" } });
    this.preview = contentEl.createDiv({ cls: "rca-style-ai-result rca-find-style-preview" });
    this.preview.hide();

    const actions = contentEl.createDiv({ cls: "rca-approval-actions rca-find-style-actions" });
    if (this.askAi) {
      const ai = actions.createEl("button", { cls: "rca-find-style-ai", text: "Not here, or want it changed? Ask AI…" });
      ai.onclick = () => {
        const query = this.input.value.trim();
        this.close();
        this.askAi(query);
      };
    }
    actions.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    this.addButton = actions.createEl("button", { text: "Add style" });
    this.addButton.disabled = true;
    this.addButton.onclick = () => void this.add();
    window.setTimeout(() => this.input.focus(), 0);
    void this.load();
  }

  onClose() {
    window.clearTimeout(this.searchTimer);
    this.contentEl.empty();
  }

  async load() {
    showBusy(this.status, "Loading the style list from zotero.org…");
    try {
      const [list, context] = await Promise.all([styleList(), loadStyleContext(this.app)]);
      this.list = list;
      this.context = context;
      for (const { text } of context.builtIns) {
        const id = parseStyleInfo(text)?.id;
        if (id) this.installed.set(id, "Built in");
      }
      for (const file of context.files) {
        const id = /\.csl$/i.test(file.path) ? parseStyleInfo(file.text)?.id : "";
        if (id) this.installed.set(id, "Added");
      }
    } catch (error) {
      this.status.empty();
      this.status.setText(`Couldn't load the style list: ${error.message}. Check the connection, or add a .csl file you have.`);
      this.status.addClass("is-error");
      return;
    }
    const wanted = this.name && this.list.find((style) => style.name === this.name);
    if (this.name && !wanted) {
      this.status.setText(`The repository has no style named "${this.name}". Search for it here.`);
    }
    if (wanted) this.input.value = wanted.title;
    this.showResults();
    if (wanted) void this.pick(wanted);
  }

  showResults() {
    if (!this.list) return;
    const query = this.input.value.trim();
    const found = query ? searchStyles(this.list, query) : suggestedStyles(this.list);
    this.results.empty();
    this.status.removeClass("is-error");
    if (query && found.length === 0) {
      this.status.setText(`Nothing in the repository matches "${query}".${this.askAi ? " The AI can look up its rules and write the style." : ""}`);
      return;
    }
    this.status.setText(query ? `${found.length === 40 ? "The first 40" : found.length} of ${this.list.length.toLocaleString()} styles` : "Widely used styles (APA and GB/T 7714 author–date are built in):");
    for (const style of found) {
      const installed = this.installed.get(`http://www.zotero.org/styles/${style.name}`);
      const blocked = style.format === "note";
      const row = this.results.createEl("button", {
        cls: `rca-find-style-row${this.picked?.name === style.name ? " is-picked" : ""}`,
        attr: { role: "option", "aria-selected": String(this.picked?.name === style.name), "data-name": style.name }
      });
      row.createDiv({ cls: "rca-find-style-title", text: style.title });
      const meta = [
        describeFormat(style.format),
        style.dependent ? "Journal style, based on a general one" : "",
        style.fields.filter((field) => field !== "generic-base").slice(0, 3).join(", ")
      ].filter(Boolean).join(" · ");
      if (meta) row.createDiv({ cls: "rca-find-style-meta", text: meta });
      if (installed) row.createSpan({ cls: "rca-style-badge", text: installed });
      if (installed || blocked) {
        row.disabled = true;
        row.addClass("is-unavailable");
      } else {
        row.onclick = () => void this.pick(style);
      }
    }
  }

  // Nothing picked: a new search drops the preview, so Add never adds a style the list doesn't show.
  unpick() {
    if (!this.picked) return;
    this.picked = null;
    this.download = null;
    this.addButton.disabled = true;
    this.addButton.removeClass("mod-cta");
    this.preview.empty();
    this.preview.hide();
  }

  // Downloads the style (and its parent, its language) and shows it rendered with the samples.
  async pick(style) {
    this.picked = style;
    this.download = null;
    this.addButton.disabled = true;
    this.addButton.removeClass("mod-cta");
    for (const row of this.results.querySelectorAll(".rca-find-style-row")) {
      const isPicked = row.getAttribute("data-name") === style.name;
      row.toggleClass("is-picked", isPicked);
      row.setAttr("aria-selected", String(isPicked));
    }
    const el = this.preview;
    el.empty();
    el.show();
    const busy = el.createDiv({ cls: "rca-style-ai-status" });
    showBusy(busy, `Downloading ${style.title}…`);
    let download;
    let check;
    try {
      download = await downloadStyle(style.name, { get: getText, builtIns: this.context.builtIns, files: this.context.files });
      const [own, ...extra] = download.files.map((file) => ({ path: `${STYLES_FOLDER}/${file.name}`, text: file.text }));
      check = this.context.check(own.text, { path: own.path, extra });
    } catch (error) {
      if (this.picked !== style) return;
      el.empty();
      el.createDiv({ cls: "rca-style-ai-warning", text: `Couldn't get ${style.title}: ${error.message}.` });
      return;
    }
    if (this.picked !== style) return;
    el.empty();
    const head = el.createDiv({ cls: "rca-style-ai-head" });
    head.createSpan({ cls: check.ok ? "rca-style-ai-ok" : "rca-find-style-bad", text: check.ok ? "✓ Checked" : "✗ Can't be used" });
    head.createSpan({ cls: "rca-find-style-name", text: style.title });
    const notes = [];
    if (download.parent) notes.push(`Based on ${download.parent.title}${download.parent.builtIn ? " (built in)" : ", which is added with it"}.`);
    if (download.locale) notes.push(`Its language file, ${download.locale}, is added with it.`);
    if (notes.length) {
      const list = el.createEl("ul", { cls: "rca-style-ai-notes" });
      for (const note of notes) list.createEl("li", { text: note });
    }
    if (!check.ok) {
      el.createDiv({ cls: "rca-style-ai-warning", text: `Word can't use it: ${check.problems.join("; ")}.` });
      return;
    }
    for (const warning of check.warnings) el.createDiv({ cls: "rca-style-ai-warning", text: `Note: ${warning}.` });
    const sample = el.createDiv({ cls: "rca-style-ai-sample" });
    sample.createDiv({ cls: "rca-style-ai-label", text: "In the text (sample references)" });
    sample.createDiv({ cls: "rca-style-ai-citation", text: check.preview.citation });
    sample.createDiv({ cls: "rca-style-ai-label", text: "Reference list" });
    const bibliography = sample.createDiv({ cls: "rca-style-ai-bibliography" });
    for (const entry of check.preview.bibliography) bibliography.createDiv({ text: entry });
    this.download = download;
    this.addButton.disabled = false;
    this.addButton.addClass("mod-cta");
    el.scrollIntoView({ block: "nearest" });
  }

  async add() {
    if (!this.download || !this.picked) return;
    this.addButton.disabled = true;
    try {
      const results = await addStyleFiles(this.app, this.download.files);
      const problem = results.find((result) => result.problem);
      if (problem) throw new Error(`${problem.name}: ${problem.problem}`);
      new Notice(`Added ${this.picked.title} to the citation styles. In Word, pick it under Style → Change….`, 8000);
      this.onSaved?.();
      this.close();
    } catch (error) {
      new Notice(`Read Cite + Agents: ${error.message}`, 10000);
      this.addButton.disabled = false;
    }
  }
}
