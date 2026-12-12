import { Modal, setIcon } from "obsidian";
import { AiChatPanel } from "./aiChatPanel.js";
import { conflictValue } from "./aiReference.js";
import { citekeyBase, generateCitekey, isValidCitekey } from "./citekeys.js";
import { isChineseReference } from "./csl.js";
import { ENGLISH_FIELDS, englishFieldsFor, englishFromRecord, pinyinName } from "./english.js";
import { ITEM_FIELDS, ITEM_TYPES, fieldHint, fieldLabel, fieldsLostBy, itemTypeById, parseDate, withDateYear } from "./itemTypes.js";
import { lookupIdentifier, parseIdentifiers, soleIdentifier } from "./lookup.js";
import { formatCreatorsShort } from "./entries.js";
import { findDuplicates } from "./importFormats.js";
import { keepSet, toSentenceCase } from "./titleCase.js";
import { renderTitleReview, reviewedKeepWords, reviewedTitle, titleReviewState } from "./titleReview.js";
import { busyButton, showBusy, showDone } from "../ui/busy.js";

// Create or edit a reference: the form on the left and, when `ai` is given, a chat with Claude on
// the right (see aiChatPanel.js) that fills the form. `onSubmit({ data, fields, abstract })`
// receives the flat fields the form showed (lists as arrays, year as a number) and may throw to
// keep the form open.
//
// "Fill" looks a DOI or ISBN up and copies every field it finds into the form; the user reviews
// before saving. When creating, the citekey is generated from the first author and year; it can
// be customized, but normally never needs to be.
//
// Each field filled by a lookup or by Claude shows where its value came from (the registry
// record, a page Claude read, what the user wrote, or Claude's inference, which is highlighted),
// until the user edits it.
//
// Changing an existing reference's type removes the fields the new type doesn't have, as Zotero
// does: the first Save lists them, the second one saves.
//
// A reference in Chinese has an "English version" section (english.js): the English title,
// journal and publisher the work prints, and the authors in English (pinyin when left empty),
// which styles in English cite.
//
// From a PDF (addFromPdf.js), `pdf: { name, text, check(field, value) }` gives the first pages'
// text to the AI chat and marks values the PDF has too; `autoAsk` sends the chat a first message.

// The fields shown first; a type's others fold under "More fields".
const KEY_FIELDS = new Set(["title", "authors", "editors", "year", "date", "container-title", "volume", "issue", "pages", "edition", "version", "publisher", "doi", "isbn", "url"]);

const SOURCES = {
  verified: { icon: "check-check", label: "From the registry record, and the PDF has it too" },
  record: { icon: "badge-check", label: "From the registry record" },
  pdf: { icon: "file-text", label: "Found in the PDF" },
  page: { icon: "globe", label: "Found on a page the AI read" },
  user: { icon: "message-square", label: "From what you wrote" },
  inferred: { icon: "pencil", label: "AI inference: check it" }
};

export class ItemEditorModal extends Modal {
  // ai: { ask, env, library } enables the chat; aiOpen: whether it starts open (default: when
  // creating); focusAi: start typing in the chat.
  constructor(app, { mode = "create", data = {}, abstract = "", takenCitekeys = new Set(), email = "", ai = null, aiOpen = null, focusAi = null, keep = keepSet(), onLearn = async () => {}, onSubmit, heading = "", sources = {}, status = "", pdf = null, autoAsk = null }) {
    super(app);
    this.ai = ai;
    this.heading = heading;
    this.initialStatus = status;
    this.pdf = pdf;
    this.autoAsk = ai ? autoAsk : null;
    if (this.autoAsk) aiOpen = true;
    // Adding always shows the AI; editing opens it as the user left it last time.
    this.aiOpen = ai ? (mode === "create" ? true : (aiOpen ?? storedAiOpen(app, mode))) : false;
    this.focusAi = focusAi;
    this.keep = keep;
    this.onLearn = onLearn;
    this.sources = { ...sources };
    this.inputs = {};
    this.titleReview = null;
    this.mode = mode;
    this.data = { type: "article-journal", ...data };
    this.abstract = abstract;
    this.takenCitekeys = takenCitekeys;
    this.email = email;
    this.onSubmit = onSubmit;
    this.customCitekey = null;
  }

  // With the AI: the AI's side comes first, on the left (one box takes a citation, a DOI, a link or
  // a description; a lone DOI or ISBN is looked up without the AI), and the form is on the right,
  // filled in as the work is found. Without the AI: the form, with a DOI / ISBN box above it.
  onOpen() {
    this.modalEl.addClass("rca-editor-modal");
    this.modalEl.toggleClass("has-ai", Boolean(this.ai));
    this.modalEl.toggleClass("is-ai-open", this.aiOpen);
    // Editing: the form comes first, on the left, and the AI is beside it.
    this.modalEl.toggleClass("is-edit", this.mode !== "create");
    const { contentEl } = this;
    const header = contentEl.createDiv({ cls: "rca-editor-header" });
    header.createDiv({ cls: "modal-title", text: this.heading || (this.mode === "create" ? "Add a reference" : "Edit reference") });
    // Editing starts on the form; the AI is a click away. Adding always shows it.
    if (this.ai && this.mode !== "create") {
      const toggle = header.createEl("button", { cls: "rca-editor-ai-toggle" });
      setIcon(toggle.createSpan(), "sparkles");
      toggle.createSpan({ text: "Check with AI" });
      toggle.onclick = () => this.setAiOpen(!this.aiOpen);
    }

    const body = contentEl.createDiv({ cls: "rca-editor-body" });
    if (this.ai) {
      const chat = body.createDiv({ cls: "rca-editor-chat" });
      this.chat = new AiChatPanel(chat, {
        ask: this.ai.ask,
        env: this.ai.env,
        plugin: this.ai.plugin,
        editing: this.mode === "create" ? null : this.data.citekey,
        document: this.pdf ? { name: this.pdf.name, text: this.pdf.text } : null,
        getForm: () => this.formData(),
        onProposal: (proposal) => this.applyProposal(proposal),
        onChoose: (field, value) => this.chooseValue(field, value),
        // A lone DOI or ISBN: straight to the registry.
        route: (text, button) => {
          if (!soleIdentifier(text)) return false;
          this.fillStatus = this.chat.note();
          void this.fillFrom(text, button);
          return true;
        },
        status: this.initialStatus
      });
      this.fillStatus = this.chat.statusEl ?? null;
    }

    const form = body.createDiv({ cls: "rca-editor-form" });
    let fillInput = null;
    if (this.ai) {
      const head = form.createDiv({ cls: "rca-editor-form-head" });
      head.createDiv({ cls: "rca-editor-pane-title", text: "Details" });
      if (this.mode === "create") head.createDiv({ cls: "rca-lib-muted", text: "Filled in as the work is found, or type here." });
    } else {
      const fill = form.createDiv({ cls: "rca-editor-fill" });
      fillInput = fill.createEl("input", { type: "text", placeholder: "DOI or ISBN, e.g. 10.1037/0022-3514.84.1.97" });
      const fillButton = fill.createEl("button", { text: "Fill" });
      this.fillStatus = form.createDiv({ cls: "rca-editor-fill-status rca-lib-muted", text: this.initialStatus });
      const runFill = () => void this.fillFrom(fillInput.value, fillButton);
      fillButton.onclick = runFill;
      fillInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.isComposing) {
          event.preventDefault();
          runFill();
        }
      });
    }

    const typeRow = form.createDiv({ cls: "rca-editor-row is-wide" });
    typeRow.createEl("label", { text: "Type" });
    this.typeSelect = typeRow.createEl("select", { cls: "dropdown" });
    for (const type of ITEM_TYPES) this.typeSelect.createEl("option", { value: type.id, text: type.label });
    this.typeSelect.onchange = () => {
      this.data.type = this.typeSelect.value;
      this.confirmedLoss = null;
      this.errorEl.setText("");
      this.renderFields();
    };

    this.fieldsEl = form.createDiv({ cls: "rca-editor-fields" });
    // The fields most references don't need, folded away (opened when one needs checking).
    this.moreDetails = form.createEl("details", { cls: "rca-editor-more" });
    this.moreSummary = this.moreDetails.createEl("summary");
    this.moreFieldsEl = this.moreDetails.createDiv({ cls: "rca-editor-fields" });
    // A reference in Chinese: its English version, for styles in English.
    this.englishDetails = form.createEl("details", { cls: "rca-editor-more rca-editor-english" });
    this.englishSummary = this.englishDetails.createEl("summary");
    this.englishDetails.createDiv({ cls: "rca-lib-muted rca-editor-english-note", text: "For papers in English: styles in English cite this work with these, and \"(in Chinese)\" after the title. Copy them from the work itself (most Chinese journals print an English title and abstract)." });
    this.englishFieldsEl = this.englishDetails.createDiv({ cls: "rca-editor-fields" });

    this.abstractDetails = form.createEl("details", { cls: "rca-editor-abstract-details" });
    this.abstractSummary = this.abstractDetails.createEl("summary");
    this.abstractInput = this.abstractDetails.createEl("textarea", { cls: "rca-editor-abstract" });
    this.abstractInput.oninput = () => {
      this.abstract = this.abstractInput.value;
      this.renderAbstractSummary();
    };

    this.citekeyRow = form.createDiv({ cls: "rca-editor-row is-wide rca-editor-citekey" });

    const footer = contentEl.createDiv({ cls: "rca-editor-footer" });
    this.errorEl = footer.createDiv({ cls: "rca-editor-error" });
    footer.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    this.submitButton = footer.createEl("button", { text: this.mode === "create" ? "Create" : "Save", cls: "mod-cta" });
    this.submitButton.onclick = () => void this.submit();

    this.renderAll();
    window.setTimeout(() => {
      if (this.chat && this.aiOpen && (this.focusAi ?? this.mode === "create")) this.chat.focus();
      else if (fillInput) fillInput.focus();
      else this.inputs.title?.focus();
    }, 0);
    if (this.autoAsk && this.chat) void this.chat.send(this.autoAsk);
  }

  onClose() {
    this.chat?.stop();
  }

  setAiOpen(open) {
    this.aiOpen = open;
    this.modalEl.toggleClass("is-ai-open", open);
    try {
      this.app.saveLocalStorage?.(`rca-editor-ai-${this.mode === "create" ? "create" : "edit"}`, open ? "open" : "closed");
    } catch {
      // Only a preference.
    }
    if (open) this.chat?.focus();
  }

  renderAbstractSummary() {
    const text = this.abstract.trim();
    this.abstractSummary.setText(text ? `Abstract · ${text.length > 70 ? `${text.slice(0, 70)}…` : text}` : "Abstract (none)");
  }

  renderAll() {
    this.typeSelect.value = itemTypeById(this.data.type).id;
    this.data.type = this.typeSelect.value;
    this.abstractInput.value = this.abstract;
    this.renderAbstractSummary();
    this.renderFields();
  }

  renderFields() {
    const type = itemTypeById(this.data.type);
    this.fieldsEl.empty();
    this.moreFieldsEl.empty();
    this.inputs = {};
    const more = type.fields.filter((field) => !KEY_FIELDS.has(field));
    const filled = more.filter((field) => String(this.data[field] ?? "").trim() !== "" && !(Array.isArray(this.data[field]) && this.data[field].length === 0));
    this.moreDetails.toggle(more.length > 0);
    this.moreSummary.setText(`More fields (${more.length})${filled.length ? ` · ${filled.length} filled` : ""}`);
    if (more.some((field) => this.sources[field] === "inferred")) this.moreDetails.open = true;
    for (const field of type.fields) {
      this.addFieldRow(KEY_FIELDS.has(field) ? this.fieldsEl : this.moreFieldsEl, field, { definition: ITEM_FIELDS[field], label: fieldLabel(type, field), hint: fieldHint(type, field) });
    }
    this.renderEnglish();
    this.renderCitekey();
  }

  // The English version's rows, shown for a reference in Chinese (by its language or title).
  renderEnglish() {
    const type = itemTypeById(this.data.type);
    const fields = this.isChinese() ? englishFieldsFor(type) : [];
    this.englishDetails.toggle(fields.length > 0);
    this.englishFieldsEl.empty();
    for (const field of Object.keys(ENGLISH_FIELDS)) delete this.inputs[field];
    if (fields.length === 0) return;
    const filled = fields.filter((field) => hasText(this.data[field]));
    this.englishSummary.setText(`English version${filled.length ? ` · ${filled.length} filled` : " · for papers in English"}`);
    if (fields.some((field) => this.sources[field] === "inferred")) this.englishDetails.open = true;
    for (const field of fields) {
      const definition = ENGLISH_FIELDS[field];
      let hint = definition.hint;
      if (field === "authors-en") {
        const authors = (Array.isArray(this.data.authors) ? this.data.authors : []).map(pinyinName);
        if (authors.length > 0) hint = `Left empty: ${authors.join("; ")}`;
      }
      this.addFieldRow(this.englishFieldsEl, field, { definition, label: `${fieldLabel(type, definition.field)} (English)`, hint });
    }
  }

  isChinese() {
    return isChineseReference({ language: this.data.language, title: this.data.title });
  }

  addFieldRow(parent, field, { definition, label: labelText, hint }) {
    const source = SOURCES[this.sources[field]];
    const row = parent.createDiv({ cls: `rca-editor-row${definition.list || definition.multiline || field === "title" || field === "title-en" ? " is-wide" : ""}${this.sources[field] === "inferred" ? " is-ai" : ""}` });
    const label = row.createEl("label", { text: labelText });
    const cell = row.createDiv({ cls: "rca-editor-cell" });
    const value = this.data[field];
    const input = definition.list || definition.multiline || field === "title" || field === "title-en"
      ? cell.createEl("textarea", { cls: definition.list || definition.multiline ? "rca-editor-list" : "rca-editor-title" })
      : cell.createEl("input", { type: "text" });
    input.value = Array.isArray(value) ? value.join("\n") : value === undefined || value === null ? "" : String(value);
    if (input.tagName === "TEXTAREA") input.rows = Math.max(definition.list ? 2 : 1, Math.min(8, input.value.split("\n").length));
    if (hint) input.setAttribute("placeholder", hint);
    if (source) {
      const badge = label.createSpan({ cls: `rca-editor-source is-${this.sources[field]}`, attr: { "aria-label": source.label } });
      setIcon(badge, source.icon);
    }
    this.inputs[field] = input;
    input.oninput = () => {
      this.data[field] = definition.list ? input.value.split("\n").map((line) => line.trim()).filter(Boolean) : input.value;
      if (input.tagName === "TEXTAREA") input.rows = Math.max(definition.list ? 2 : 1, Math.min(8, input.value.split("\n").length));
      // Checked by the user now: no longer the lookup's or Claude's.
      if (this.sources[field]) {
        delete this.sources[field];
        row.removeClass("is-ai");
        label.querySelector(".rca-editor-source")?.remove();
      }
      if (field === "title" && this.titleReview) {
        this.titleReview = null;
        this.titleReviewEl?.remove();
      }
      if (["authors", "editors", "year", "date", "title"].includes(field)) this.renderCitekey();
      // Whether the work is in Chinese, and the pinyin the English authors default to.
      if (["title", "language", "authors"].includes(field)) this.renderEnglish();
    };
    if (field === "title" && this.titleReview) {
      this.titleReviewEl = cell.createDiv({ cls: "rca-editor-title-review" });
      this.titleReviewEl.createDiv({ cls: "rca-editor-ai-heading", text: "Sentence case: click a highlighted word to keep it capitalized" });
      renderTitleReview(this.titleReviewEl.createDiv(), this.titleReview, {
        onChange: () => {
          if (!this.titleReview) return;
          this.data.title = reviewedTitle(this.titleReview);
          input.value = this.data.title;
          this.renderCitekey();
        }
      });
    }
  }

  renderCitekey() {
    const row = this.citekeyRow;
    row.empty();
    row.createEl("label", { text: "Citekey" });
    if (this.mode !== "create") {
      row.createDiv({ cls: "rca-editor-fixed", text: `${this.data.citekey} — fixed; Word citations and [@links] use it` });
      return;
    }
    if (this.customCitekey !== null) {
      const input = row.createEl("input", { type: "text" });
      input.value = this.customCitekey;
      input.oninput = () => {
        this.customCitekey = input.value;
      };
      const reset = row.createEl("a", { cls: "rca-editor-link", text: "Use the generated key" });
      reset.onclick = () => {
        this.customCitekey = null;
        this.renderCitekey();
      };
      return;
    }
    const line = row.createDiv({ cls: "rca-editor-fixed" });
    const data = this.formData();
    const hasSource = (data.authors?.length || data.editors?.length || data.title) && data.year;
    line.setText(hasSource
      ? `${generateCitekey(data, this.takenCitekeys)} — generated from the first author, year and title`
      : "Generated automatically from the first author, year and title");
    const customize = row.createEl("a", { cls: "rca-editor-link", text: "Customize" });
    customize.onclick = () => {
      this.customCitekey = generateCitekey(this.formData(), this.takenCitekeys);
      this.renderCitekey();
    };
  }

  // A proposal from the chat (see aiReference.js) → the form. Claude's fields replace the form's;
  // fields it left out keep what was there. Returns what changed, for the chat.
  applyProposal(proposal) {
    const before = this.formData();
    const beforeType = itemTypeById(before.type);
    const conversion = proposal.data.title ? toSentenceCase(proposal.data.title, this.keep) : null;
    this.titleReview = conversion?.converted ? titleReviewState(proposal.data.title, conversion) : null;
    for (const [field, value] of Object.entries(proposal.data)) this.data[field] = value;
    if (this.titleReview) this.data.title = reviewedTitle(this.titleReview);
    this.sources = { ...proposal.sources };
    const changed = [];
    const type = itemTypeById(this.data.type);
    if (type.id !== beforeType.id) changed.push(`Type: ${beforeType.label} → ${type.label}`);
    const shown = (value) => {
      const text = Array.isArray(value) ? value.join("; ") : String(value ?? "");
      return text.length > 60 ? `${text.slice(0, 60)}…` : text;
    };
    const after = this.formData();
    for (const field of [...type.fields, ...this.englishFields(type)]) {
      if (shown(before[field]) === shown(after[field])) continue;
      const label = ENGLISH_FIELDS[field] ? `${fieldLabel(type, ENGLISH_FIELDS[field].field)} (English)` : fieldLabel(type, field);
      changed.push(before[field] === "" || before[field] === undefined || (Array.isArray(before[field]) && before[field].length === 0)
        ? `${label}: ${shown(after[field])}`
        : `${label}: ${shown(before[field])} → ${shown(after[field])}`);
    }
    if (proposal.abstract && !this.abstract.trim()) {
      this.abstract = proposal.abstract;
      changed.push(`Abstract added (from ${proposal.abstractSource})`);
    }
    this.errorEl.setText("");
    this.renderAll();
    let duplicate = null;
    if (this.mode === "create" && this.ai.library) {
      const [found] = findDuplicates([{ data: after }], this.ai.library.entries());
      if (found.existing) duplicate = `Already in the library as @${found.existing.citekey} (${formatCreatorsShort(found.existing)} ${found.existing.year || ""}).`;
    }
    return { changed, duplicate };
  }

  // A value the user picked where the AI's sources disagree (see AiChatPanel.conflicts).
  chooseValue(field, value) {
    this.data[field] = conflictValue(field, value);
    this.sources[field] = "user";
    if (field === "title") this.titleReview = null;
    this.renderAll();
  }

  async fillFrom(text, button) {
    const [identifier] = parseIdentifiers(text);
    if (!identifier) {
      this.fillStatus.setText("Enter a DOI (10.xxxx/…) or a valid ISBN.");
      return;
    }
    const done = busyButton(button, "Looking up…");
    showBusy(this.fillStatus, `Looking up ${identifier.value}…`);
    const result = await lookupIdentifier(identifier, { email: this.email });
    done();
    if (!result.ok) {
      showDone(this.fillStatus, result.error);
      return;
    }
    // Found values replace the form's; fields the lookup did not return keep what was typed. A
    // record in English for a work in Chinese fills the English version and keeps the Chinese.
    const split = this.isChinese() ? englishFromRecord(result.data) : null;
    const found = split ? { ...split.rest, ...split.english } : result.data;
    for (const [field, value] of Object.entries(found)) {
      this.data[field] = value;
      if (field in ITEM_FIELDS || field in ENGLISH_FIELDS) this.sources[field] = this.pdf?.check(field, value) ? "verified" : "record";
    }
    if (split) this.englishDetails.open = true;
    if (result.abstract && !this.abstract.trim()) this.abstract = result.abstract;
    this.renderAll();
    const english = split ? " Its record is in English: the title, authors and journal went to English version, the Chinese stays." : "";
    showDone(this.fillStatus, result.note || `Filled from ${result.source}${result.abstractSource ? `, abstract from ${result.abstractSource}` : ""}.${english} Check the fields, then ${this.mode === "create" ? "create" : "save"}.`);
  }

  formData() {
    const type = itemTypeById(this.data.type);
    const data = { type: type.id };
    for (const field of type.fields) {
      const value = this.data[field];
      if (Array.isArray(value)) data[field] = value;
      else if (field === "year") data[field] = /^\d{4}$/.test(String(value ?? "").trim()) ? Number(String(value).trim()) : String(value ?? "").trim();
      else data[field] = String(value ?? "").trim();
    }
    for (const field of this.englishFields(type)) {
      const value = this.data[field];
      data[field] = Array.isArray(value) ? value : String(value ?? "").trim();
    }
    return withDateYear(data, type);
  }

  // The English fields the form shows (and saves): a reference in Chinese has them.
  englishFields(type = itemTypeById(this.data.type)) {
    return this.isChinese() ? englishFieldsFor(type) : [];
  }

  async submit() {
    const type = itemTypeById(this.data.type);
    const data = this.formData();
    const problems = [];
    if (!data.title) problems.push("Title is required.");
    if (type.fields.includes("year") && data.year !== "" && typeof data.year !== "number") problems.push("Year must be four digits.");
    if (type.fields.includes("date") && data.date && !parseDate(data.date)) problems.push("Date must look like 2024-05-23, 2024-05 or 2024-05-23/2024-05-26.");
    if (this.mode === "create") {
      const citekey = this.customCitekey !== null ? this.customCitekey.trim() : generateCitekey(data, this.takenCitekeys);
      if (!isValidCitekey(citekey)) problems.push("Citekey may only use letters, digits, - and _.");
      else if (this.takenCitekeys.has(citekey.toLowerCase())) problems.push(`Citekey "${citekey}" is already used.`);
      else if (this.customCitekey === null && citekey.startsWith("anon") && citekeyBase(data).startsWith("anon")) problems.push("Add at least one author (or a title) so a citekey can be generated.");
      data.citekey = citekey;
    }
    if (problems.length > 0) {
      this.errorEl.setText(problems.join(" "));
      return;
    }
    // Fields the new type doesn't have are removed (after one warning).
    const lost = this.mode === "create" ? [] : fieldsLostBy(this.data, type.id);
    if (lost.length > 0 && this.confirmedLoss !== lost.join()) {
      this.confirmedLoss = lost.join();
      this.errorEl.setText(`As a ${type.label.toLowerCase()}, this reference has no ${lost.map((field) => fieldLabel(type, field)).join(", ")}: saving removes ${lost.length === 1 ? "it" : "them"}. Click Save again to go ahead.`);
      return;
    }
    for (const field of lost) data[field] = "";
    const fields = [...type.fields, ...(type.fields.includes("date") ? ["year"] : []), ...lost, ...this.englishFields(type)];
    this.submitButton.disabled = true;
    try {
      await this.onSubmit({ data, fields, abstract: this.abstract.trim() });
      const learned = this.titleReview ? reviewedKeepWords(this.titleReview) : [];
      if (learned.length > 0) await this.onLearn(learned);
      this.close();
    } catch (error) {
      this.errorEl.setText(error.message || String(error));
      this.submitButton.disabled = false;
    }
  }
}

// Whether the chat starts open: as the user left it last time, else open when creating.
function storedAiOpen(app, mode) {
  const key = `rca-editor-ai-${mode === "create" ? "create" : "edit"}`;
  let stored = null;
  try {
    stored = app.loadLocalStorage?.(key);
  } catch {
    stored = null;
  }
  return stored ? stored === "open" : mode === "create";
}

function hasText(value) {
  return Array.isArray(value) ? value.length > 0 : String(value ?? "").trim() !== "";
}
