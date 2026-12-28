import { ItemView, debounce, setIcon } from "obsidian";
import { REFERENCES_FOLDER, VIEW_TYPE_REFERENCE_PANEL } from "../constants.js";
import { isInsideFolder } from "../paths.js";
import { REVEAL_LABEL, revealInSystem } from "../util.js";
import { ANNOTATION_COLORS, annotationColor, parseAnnotations } from "./annotations.js";
import { attachmentKind } from "./attachments.js";
import { findNotesLinkingTo, formatAuthorsFull, formatCreatorsShort } from "./entries.js";
import { ABSTRACT_HEADING, readSection } from "./itemNote.js";
import { ITEM_FIELDS, fieldLabel, itemTypeById } from "./itemTypes.js";
import { PaperChatPane } from "./paperChatPane.js";
import { PROFILE_HEADING, hasCurrentProfile } from "./searchProfile.js";
import { needsDocling } from "../pdf/docling.js";
import { showBusy } from "../ui/busy.js";

const TABS = [
  { id: "info", label: "Info" },
  { id: "annotations", label: "Annotations" },
  { id: "ask", label: "Ask" }
];

// The reference panel (right sidebar): the selected reference's Info, Annotations and Ask tabs.
// It follows the selection: rows picked in the library, the PDF open in the reader, or the
// reference note being edited (plugin.setReferenceSelection). Several selected references show a
// summary with bulk actions.
export class ReferencePanelView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.tab = "info";
    this.chat = new PaperChatPane(this, plugin);
    this.annotationFilter = "__all__";
    this.annotationSort = "page";
    this.abstractExpanded = false;
    this.moreFieldsOpen = false;
    this.renderToken = 0;
    this.scheduleRender = debounce(() => this.render({ fromVault: true }), 200, true);
  }

  getViewType() {
    return VIEW_TYPE_REFERENCE_PANEL;
  }

  getDisplayText() {
    return "Reference";
  }

  getIcon() {
    return "file-text";
  }

  getState() {
    return { ...super.getState(), tab: this.tab };
  }

  // The saved tab, unless one was chosen meanwhile: a sidebar tab not shown since Obsidian started
  // loads when revealed, and its saved state can arrive after "Ask about this passage" chose Ask.
  async setState(state, result) {
    await super.setState(state, result);
    if (!this.tabChosen && TABS.some((tab) => tab.id === state?.tab)) this.tab = state.tab;
    this.render();
  }

  async onOpen() {
    this.contentEl.addClass("rca-panel");
    this.registerEvent(this.app.workspace.on("rca:selection", () => this.render()));
    this.registerEvent(this.app.workspace.on("rca:fulltext", () => this.scheduleRender()));
    this.registerEvent(this.app.workspace.on("rca:profiles", () => this.scheduleRender()));
    this.registerEvent(this.app.workspace.on("rca:collections", () => this.scheduleRender()));
    this.registerEvent(this.app.metadataCache.on("changed", (file) => {
      if (isInsideFolder(file.path, REFERENCES_FOLDER)) this.scheduleRender();
    }));
    this.plugin.actions.makePdfDropTarget(this.contentEl, () => {
      const entries = this.plugin.selectedReferences();
      return entries.length === 1 ? entries[0] : null;
    });
    this.render();
  }

  async onClose() {
    this.chat.abortAll();
  }

  // The tabs shown: Ask only with the Ask this paper module.
  tabs() {
    return TABS.filter((tab) => tab.id !== "ask" || this.plugin.isEnabled("paperChat"));
  }

  showTab(tab) {
    if (this.tabs().some((candidate) => candidate.id === tab)) {
      this.tab = tab;
      this.tabChosen = true;
    }
    this.render();
    if (tab === "ask") this.chat.focus();
  }

  // fromVault: a note changed. The Ask tab isn't redrawn then, so typing isn't interrupted.
  render({ fromVault = false } = {}) {
    if (fromVault && this.tab === "ask" && this.renderedCitekey) return;
    const token = ++this.renderToken;
    const root = this.contentEl;
    root.empty();
    const entries = this.plugin.selectedReferences();
    this.renderedCitekey = null;
    if (entries.length === 0) {
      root.createDiv({ cls: "rca-lib-empty", text: "Select a reference in the library, or open its PDF or note." });
      return;
    }
    if (entries.length > 1) {
      this.renderSelection(root, entries);
      return;
    }
    const [entry] = entries;
    this.renderedCitekey = entry.citekey;

    if (!this.tabs().some((tab) => tab.id === this.tab)) this.tab = "info";

    // Reading-card header, the same on every tab: type · journal · year, the title, every author.
    // More sits at its top right: Open note, Edit, Copy citekey and the rest.
    const head = root.createDiv({ cls: "rca-panel-head" });
    const top = head.createDiv({ cls: "rca-panel-head-top" });
    const kicker = [entry.type ? itemTypeById(entry.type).label : "", entry.container, entry.year].filter(Boolean).join(" · ");
    top.createDiv({ cls: "rca-panel-kicker", text: kicker });
    const tools = top.createDiv({ cls: "rca-panel-head-tools" });
    const tool = (icon, label, onClick) => {
      const button = tools.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
      setIcon(button, icon);
      button.onclick = onClick;
    };
    const { actions } = this.plugin;
    tool("more-horizontal", "More actions", (event) => actions.showMenu(event, [entry], { collectionPath: this.plugin.referenceSelection.collectionPath }));
    head.createDiv({ cls: "rca-lib-details-title rca-panel-title", text: entry.title || entry.citekey });
    const authors = formatAuthorsFull(entry.authors) || formatCreatorsShort(entry);
    if (authors) head.createDiv({ cls: "rca-lib-details-byline rca-panel-authors", text: authors });

    const tabs = root.createDiv({ cls: "rca-panel-tabs" });
    for (const tab of this.tabs()) {
      const count = tab.id === "annotations" && entry.annotationCount ? ` ${entry.annotationCount}` : "";
      const button = tabs.createEl("button", { cls: `rca-panel-tab${this.tab === tab.id ? " is-active" : ""}${tab.id === "ask" ? " is-ai" : ""}` });
      // Ask is the panel's one way into the AI: it carries an icon and the accent colour.
      if (tab.id === "ask") setIcon(button.createSpan({ cls: "rca-panel-tab-icon" }), "sparkles");
      button.createSpan({ text: `${tab.label}${count}` });
      button.onclick = () => this.showTab(tab.id);
    }

    const body = root.createDiv({ cls: `rca-panel-body is-${this.tab}` });
    if (this.tab === "ask") {
      this.chat.render(body, entry);
    } else if (this.tab === "annotations") {
      void this.app.vault.cachedRead(entry.file).then((content) => {
        if (token === this.renderToken) this.renderAnnotations(body, entry, parseAnnotations(content));
      });
    } else {
      this.renderInfo(body, entry, token);
    }
  }

  // --- Info -----------------------------------------------------------------------------------

  renderInfo(el, entry, token) {
    const askEnabled = this.plugin.isEnabled("paperChat");

    // The abstract, the page's main text, in a reading card.
    const card = el.createDiv({ cls: "rca-panel-abstract" });
    const abstractEl = card.createDiv({ cls: `rca-lib-abstract${this.abstractExpanded ? "" : " is-clamped"}` });
    const cardFoot = card.createDiv({ cls: "rca-panel-abstract-foot" });
    void this.app.vault.cachedRead(entry.file).then((content) => {
      if (token !== this.renderToken) return;
      const abstract = readSection(content, ABSTRACT_HEADING);
      if (!abstract) {
        card.addClass("is-empty");
        abstractEl.setText("No abstract.");
        return;
      }
      abstractEl.setText(abstract);
      if (abstract.length > 320) {
        const toggle = cardFoot.createEl("a", { cls: "rca-panel-toggle", text: this.abstractExpanded ? "Show less" : "Show more" });
        toggle.onclick = () => {
          this.abstractExpanded = !this.abstractExpanded;
          abstractEl.toggleClass("is-clamped", !this.abstractExpanded);
          toggle.setText(this.abstractExpanded ? "Show less" : "Show more");
        };
      }
      const words = abstract.split(/\s+/).filter(Boolean).length;
      cardFoot.createSpan({ cls: "rca-panel-abstract-count", text: `Abstract · ${words} words` });
    });

    // The annotation count, as a chip that opens the Annotations tab. The DOI is a link in Details;
    // what Ask can read shows in Files.
    const chips = el.createDiv({ cls: "rca-panel-chips" });
    if (entry.annotationCount > 0) {
      const chip = chips.createEl("a", { cls: "rca-panel-chip is-link", attr: { "aria-label": "Show annotations" } });
      setIcon(chip.createSpan({ cls: "rca-panel-chip-icon" }), "highlighter");
      chip.createSpan({ text: `${entry.annotationCount}` });
      chip.onclick = () => this.showTab("annotations");
    }

    const section = (title, count) => {
      const wrap = el.createDiv({ cls: "rca-panel-section" });
      const heading = wrap.createDiv({ cls: "rca-panel-section-title" });
      heading.createSpan({ text: title });
      if (count !== undefined) heading.createSpan({ cls: "rca-panel-section-count", text: String(count) });
      return wrap;
    };

    this.renderFileLinks(section("Files"), entry, askEnabled);
    this.renderMembershipChips(section("Collections"), entry);

    const citedBy = findNotesLinkingTo(this.app, entry.file);
    const cited = section("Linked notes", citedBy.length);
    if (citedBy.length === 0) {
      const hint = cited.createDiv({ cls: "rca-lib-muted" });
      hint.appendText("None yet. Link with ");
      hint.createEl("code", { text: `[[${entry.citekey}]]` });
    }
    for (const file of citedBy) {
      const link = cited.createEl("a", { cls: "internal-link rca-lib-backlink", text: file.basename });
      link.onclick = (event) => {
        event.preventDefault();
        void this.app.workspace.openLinkText(file.path, "", event.metaKey || event.ctrlKey);
      };
    }

    const more = el.createEl("details", { cls: "rca-panel-more" });
    more.open = this.moreFieldsOpen;
    more.addEventListener("toggle", () => {
      this.moreFieldsOpen = more.open;
    });
    const summary = more.createEl("summary", { text: "Details" });
    // Edit sits in the header, so it is there whether Details is open or not; a click on it must
    // not open or close Details.
    const edit = summary.createEl("a", { cls: "rca-panel-toggle rca-panel-edit", attr: { "aria-label": "Edit the reference's fields" } });
    setIcon(edit.createSpan({ cls: "rca-panel-edit-icon" }), "pencil");
    edit.createSpan({ text: "Edit" });
    edit.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      void this.plugin.actions.editReference(entry);
    };
    this.renderAllFields(more, entry);
  }

  // Every field of the reference's type, in the editor's order and with its labels for that type
  // (a book's "container-title" is not a journal). Empty fields show a dash, so what is missing can
  // be seen; fields the type has no place for but the note still holds come after.
  renderAllFields(container, entry) {
    const frontmatter = this.app.metadataCache.getFileCache(entry.file)?.frontmatter || {};
    const type = itemTypeById(entry.type);
    const list = container.createEl("dl", { cls: "rca-lib-fields rca-panel-fields" });
    const add = (label, value, render) => {
      list.createEl("dt", { text: label });
      const dd = list.createEl("dd");
      const values = (Array.isArray(value) ? value : [value]).map((item) => (item === undefined || item === null ? "" : String(item).trim())).filter(Boolean);
      if (values.length === 0) {
        dd.addClass("is-empty");
        dd.setText("—");
      } else if (render) {
        render(dd, values[0]);
      } else {
        dd.setText(values.join(Array.isArray(value) ? "\n" : ""));
      }
    };
    const link = (href) => (dd, value) => {
      const anchor = dd.createEl("a", { text: value, href: href(value) });
      anchor.setAttribute("target", "_blank");
    };
    const renderers = {
      doi: link((value) => `https://doi.org/${value}`),
      url: link((value) => value)
    };

    add("Item type", type.label);
    for (const field of type.fields) add(fieldLabel(type, field), frontmatter[field], renderers[field]);
    const shown = new Set(type.fields);
    for (const field of Object.keys(ITEM_FIELDS)) {
      if (shown.has(field) || frontmatter[field] === undefined || frontmatter[field] === null || String(frontmatter[field]).trim() === "") continue;
      add(fieldLabel(type, field), frontmatter[field], renderers[field]);
    }
    add("Citekey", entry.citekey);
    if (entry.keywords.length) add("Keywords", entry.keywords.join(", "));
    add("Added", String(entry.dateAdded || "").replace(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}).*$/, "$1 $2"));
  }

  // The PDF, the Word attachments and the Markdown made from them.
  renderFileLinks(section, entry, askEnabled = false) {
    const { actions } = this.plugin;
    const converter = this.plugin.fulltext;
    // The rows sit in one card; it is removed again below if no row was added.
    const dd = section.createDiv({ cls: "rca-panel-files" });
    // A file row: its icon and name open the file (the whole row is the button), the folder at the
    // end shows it in Finder. Rows for a file that doesn't exist yet (no Markdown) get no button.
    const line = (icon) => {
      const row = dd.createDiv({ cls: "rca-panel-file" });
      setIcon(row.createSpan({ cls: "rca-panel-file-icon", attr: { "aria-hidden": "true" } }), icon);
      return row;
    };
    const openable = (row, name, tooltip, onOpen) => {
      row.addClass("is-openable");
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");
      row.setAttribute("aria-label", tooltip);
      row.createSpan({ cls: "rca-panel-file-name", text: name });
      row.onclick = (event) => {
        if (event.target.closest(".rca-panel-file-action")) return;
        onOpen(event);
      };
      row.onkeydown = (event) => {
        if (event.target !== row || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        onOpen(event);
      };
    };
    const small = (row, text, onClick, cls = "") => {
      const anchor = row.createEl("a", { cls: `rca-panel-file-action ${cls}`.trim(), text });
      anchor.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      };
    };
    // Each file can be shown in its folder (Finder), as Obsidian's own "Reveal in Finder" does.
    const reveal = (row, file) => {
      const button = row.createEl("a", { cls: "rca-panel-file-action rca-panel-file-reveal", attr: { "aria-label": REVEAL_LABEL } });
      setIcon(button, "folder-open");
      button.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        revealInSystem(this.app, file);
      };
    };
    const newLeaf = (event) => event.metaKey || event.ctrlKey;
    const openMarkdown = (event) => void actions.openFulltext(entry, newLeaf(event));

    if (entry.pdf) {
      const row = line("file-text");
      row.addClass("is-pdf");
      openable(row, entry.pdf.name, "Open PDF", (event) => void this.plugin.references.openPdf(entry, { newLeaf: newLeaf(event) }));
      reveal(row, entry.pdf);
    } else if (entry.pdfMissing) {
      dd.createDiv({ cls: "rca-lib-warning", text: `Missing PDF: ${entry.pdfLink}` });
    }
    for (const file of entry.attachmentFiles) {
      const word = attachmentKind(file.name) === "word";
      const row = line(word ? "file-type" : "file");
      row.addClass("is-docx");
      openable(row, file.name, word ? "Open in Word" : "Open", () => actions.openAttachment(file));
      if (entry.pdf && word && this.plugin.isEnabled("fulltext")) {
        const status = converter.statusOf(file.path);
        if (status === "queued") row.createSpan({ cls: "rca-lib-muted", text: "Queued for indexing" });
        else if (status === "converting") showBusy(row.createSpan({ cls: "rca-lib-muted" }), "Indexing…");
        else if (entry.supplements.has(file.path)) small(row, "Remove from search", () => void this.plugin.references.unindexAttachment(entry, file));
        else small(row, status === "failed" ? "Failed; index again" : "Index for search", () => converter.enqueueSupplement(entry, file));
      }
      small(row, "Remove", () => void actions.removeAttachment(entry, file), "is-remove");
      reveal(row, file);
    }
    if (!entry.fulltextSource) {
      if (!dd.hasChildNodes()) dd.remove();
      const drop = section.createDiv({ cls: "rca-panel-drop", attr: { role: "button", tabindex: "0" } });
      setIcon(drop.createDiv({ cls: "rca-panel-drop-icon" }), "file-up");
      drop.createDiv({ text: "Drop a PDF or Word file, or choose one" });
      if (askEnabled) drop.createDiv({ cls: "rca-panel-drop-hint", text: "Ask uses the abstract until then." });
      drop.onclick = () => void actions.attachFromPicker(entry);
      drop.onkeydown = (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          void actions.attachFromPicker(entry);
        }
      };
      return;
    }

    const status = converter.statusOf(entry.citekey);
    // Without the full-text module, only an existing full text shows.
    const markdownRow = () => {
      const row = line("file-code-2");
      row.addClass("is-md");
      return row;
    };
    // The AI search profile, made by hand from the full text (searchProfiles.js): open it in the
    // reference note, or make it (again).
    const profileRow = () => {
      if (!this.plugin.isEnabled("searchProfiles") || !entry.fulltext) return;
      const row = line("file-search");
      row.addClass("is-profile");
      const making = this.plugin.searchProfiles.statusOf(entry.citekey);
      const frontmatter = this.app.metadataCache.getFileCache(entry.file)?.frontmatter;
      const date = frontmatter?.["profile-date"];
      const about = "Helps the Agent find this paper: what it studies and how, the questions it answers, its sections and what it mentions in passing.";
      if (making === "queued" || making === "making") {
        const busy = row.createSpan({ cls: "rca-panel-file-name rca-lib-muted" });
        if (making === "queued") busy.setText("AI search profile: queued");
        else showBusy(busy, "Making AI search profile…");
        return;
      }
      const make = (label) => small(row, label, () => this.plugin.searchProfiles.enqueue([entry]));
      if (date) {
        openable(row, "AI search profile", `${about}\nOpen it in the reference note`, (event) => void this.app.workspace.openLinkText(`${entry.file.path}#${PROFILE_HEADING}`, "", newLeaf(event)));
        const current = hasCurrentProfile(frontmatter);
        row.createSpan({ cls: current ? "rca-lib-muted" : "rca-lib-warning", text: current ? String(date) : `${date} · older format`, attr: current ? {} : { "aria-label": "Made in an older format, which helps the Agent less: make it again" } });
        make(current ? "Make again" : "Update");
      } else {
        row.createSpan({ cls: `rca-panel-file-name ${making === "failed" ? "rca-lib-warning" : "rca-lib-muted"}`, text: making === "failed" ? "AI search profile failed" : "No AI search profile", attr: { "aria-label": about } });
        make(making === "failed" ? "Try again" : "Make AI search profile");
      }
    };
    if (!this.plugin.isEnabled("fulltext")) {
      if (entry.fulltext) {
        const md = markdownRow();
        openable(md, entry.fulltext.name, "Open Markdown", openMarkdown);
        reveal(md, entry.fulltext);
      }
      profileRow();
      return;
    }
    const md = markdownRow();
    if (status === "queued" || status === "converting") {
      const busy = md.createSpan({ cls: "rca-panel-file-name rca-lib-muted" });
      if (status === "queued") busy.setText("Queued for conversion");
      else showBusy(busy, "Converting…");
    } else if (entry.fulltext) {
      openable(md, entry.fulltext.name, "Open Markdown", openMarkdown);
      if (entry.fulltextOutdated === "replaced") {
        md.addClass("is-outdated");
        small(md, entry.pdf ? "Convert the PDF instead" : "Convert again", () => converter.enqueue([entry]), "is-warning");
      } else if (entry.fulltextOutdated === "changed") {
        md.addClass("is-outdated");
        small(md, "Changed; convert again", () => converter.enqueue([entry]), "is-warning");
      } else if (entry.fulltextFrom === "word") {
        md.createSpan({ cls: "rca-lib-muted", text: "from Word" });
      }
      reveal(md, entry.fulltext);
    } else if (needsDocling(this.plugin)) {
      md.createSpan({ cls: "rca-panel-file-name rca-lib-muted", text: "No full text yet" });
      small(md, "Set up full text", () => this.plugin.openFeatureSettings("fulltext"));
    } else {
      md.createSpan({ cls: `rca-panel-file-name ${status === "failed" ? "rca-lib-warning" : "rca-lib-muted"}`, text: status === "failed" ? "Conversion failed" : "Not converted yet" });
      small(md, status === "failed" ? "Try again" : "Convert to Markdown", () => converter.enqueue([entry]));
    }
    profileRow();
  }

  renderMembershipChips(container, entry) {
    const { actions } = this.plugin;
    const chips = container.createDiv({ cls: "rca-lib-chips" });
    for (const membership of entry.collections) {
      const chip = chips.createSpan({ cls: "rca-lib-chip", attr: { title: membership } });
      chip.createSpan({ text: membership.split("/").pop() });
      const remove = chip.createSpan({ cls: "rca-lib-chip-remove", attr: { "aria-label": `Remove from ${membership}` } });
      setIcon(remove, "x");
      remove.onclick = () => void actions.removeFromCollection([entry], membership);
    }
    const add = chips.createEl("button", { cls: "rca-lib-chip-add", text: "+ Add" });
    add.onclick = () => actions.chooseCollectionFor([entry]);
  }

  // --- several references ---------------------------------------------------------------------

  // Same header as one reference: a kicker, the count as the title, and More (every bulk action:
  // convert, collections, title case, citekeys, trash). Then one card listing the references.
  renderSelection(el, entries) {
    const { actions } = this.plugin;
    const { collectionPath } = this.plugin.referenceSelection;
    const head = el.createDiv({ cls: "rca-panel-head" });
    const top = head.createDiv({ cls: "rca-panel-head-top" });
    top.createDiv({ cls: "rca-panel-kicker", text: collectionPath ? `Selection · ${collectionPath.split("/").pop()}` : "Selection" });
    const more = top.createDiv({ cls: "rca-panel-head-tools" }).createEl("button", { cls: "clickable-icon", attr: { "aria-label": "More actions" } });
    setIcon(more, "more-horizontal");
    more.onclick = (event) => actions.showMenu(event, entries, { collectionPath });
    head.createDiv({ cls: "rca-lib-details-title rca-panel-title", text: `${entries.length} references` });

    const body = el.createDiv({ cls: "rca-panel-body" });
    // What the selection holds, as chips, and the most common bulk action.
    const chips = body.createDiv({ cls: "rca-panel-chips rca-panel-selection-chips" });
    const counts = { fulltext: 0, pdf: 0, abstract: 0, metadata: 0 };
    for (const entry of entries) counts[entry.evidence] = (counts[entry.evidence] || 0) + 1;
    const labels = { fulltext: ["circle-check", "full text", "is-good"], pdf: ["circle-dashed", "PDF only", ""], abstract: ["circle-dashed", "abstract only", ""], metadata: ["circle-dashed", "metadata only", ""] };
    for (const [key, [icon, label, cls]] of Object.entries(labels)) {
      if (!counts[key]) continue;
      const chip = chips.createSpan({ cls: `rca-panel-chip ${cls}`.trim() });
      setIcon(chip.createSpan({ cls: "rca-panel-chip-icon" }), icon);
      chip.createSpan({ text: `${counts[key]} ${label}` });
    }
    const add = body.createEl("button", { cls: "rca-panel-pill-button" });
    setIcon(add.createSpan(), "folder-plus");
    add.createSpan({ text: "Add to collection…" });
    add.onclick = () => actions.chooseCollectionFor(entries);

    const section = body.createDiv({ cls: "rca-panel-section" });
    const heading = section.createDiv({ cls: "rca-panel-section-title" });
    heading.createSpan({ text: "References" });
    if (entries.length > 50) heading.createSpan({ cls: "rca-panel-section-count", text: "first 50" });
    const list = section.createDiv({ cls: "rca-panel-files rca-panel-selection" });
    for (const entry of entries.slice(0, 50)) {
      const row = list.createDiv({ cls: "rca-panel-selection-row" });
      row.createDiv({ cls: "rca-panel-selection-title", text: entry.title || entry.citekey });
      row.createDiv({ cls: "rca-panel-selection-meta", text: [formatCreatorsShort(entry), entry.year, entry.container].filter(Boolean).join(" · ") });
    }
  }

  // --- Annotations ------------------------------------------------------------------------------

  // The reference's highlights and comments ("## Annotations" and "## Highlights"): filter, sort,
  // jump to the passage in the reader, comment, delete.
  renderAnnotations(el, entry, annotations) {
    const { actions } = this.plugin;
    const comments = annotations.filter((annotation) => annotation.kind === "comment").length;
    if (annotations.length === 0) {
      el.createDiv({
        cls: "rca-lib-muted rca-panel-empty",
        text: entry.pdf ? "Open the PDF and select text to highlight it or comment on it." : "Attach a PDF, then highlight passages in it."
      });
      return;
    }
    const filter = this.annotationFilter;
    const bar = el.createDiv({ cls: "rca-annotations-bar" });
    const chip = (value, label, count, hex = "") => {
      if (count === 0 && value !== "__all__") return;
      const button = bar.createEl("button", { cls: `rca-annotations-filter${filter === value ? " is-active" : ""}${hex ? " has-swatch" : ""}`, text: label ? `${label} ${count}` : String(count) });
      if (hex) button.setCssProps({ "--swatch": hex });
      if (!label) button.setAttribute("aria-label", `${value.slice(6)} highlights`);
      button.onclick = () => {
        this.annotationFilter = value;
        this.render();
      };
    };
    chip("__all__", "All", annotations.length);
    chip("__comment__", "With comment", comments);
    chip("__highlight__", "No comment", annotations.length - comments);
    // One chip per highlight colour in use, shown as its swatch and count.
    for (const color of ANNOTATION_COLORS) {
      const count = annotations.filter((annotation) => annotation.color === color.id).length;
      const hex = annotationColor(color.id)?.hex || color.hex;
      if (count) chip(`color:${color.id}`, "", count, hex);
    }
    const sort = bar.createEl("select", { cls: "dropdown rca-annotations-sort" });
    sort.createEl("option", { value: "page", text: "By page" });
    sort.createEl("option", { value: "note", text: "Note order" });
    sort.value = this.annotationSort;
    sort.onchange = () => {
      this.annotationSort = sort.value;
      this.render();
    };

    const matches = (annotation) => filter === "__all__"
      || (filter === "__comment__" && annotation.kind === "comment")
      || (filter === "__highlight__" && annotation.kind === "highlight")
      || (filter.startsWith("color:") && annotation.color === filter.slice(6));
    let shown = annotations.filter(matches);
    if (sort.value === "page") {
      const top = (annotation) => (annotation.page ?? Infinity) * 10 + (annotation.rects[0]?.y ?? 0);
      shown = [...shown].sort((a, b) => top(a) - top(b));
    }
    if (shown.length === 0) el.createDiv({ cls: "rca-lib-muted", text: "Nothing matches this filter." });

    for (const annotation of shown) {
      const color = annotationColor(annotation.color);
      const card = el.createDiv({ cls: `rca-annotation-card is-${annotation.kind}` });
      if (color) card.setCssProps({ "--swatch": color.hex });
      const meta = card.createDiv({ cls: "rca-annotation-meta" });
      if (annotation.pageLabel) meta.createSpan({ cls: "rca-panel-chip rca-annotation-page", text: `p. ${annotation.pageLabel}` });
      if (annotation.style === "underline") meta.createSpan({ cls: "rca-annotation-style-tag", text: "Underline" });
      const buttons = meta.createDiv({ cls: "rca-annotation-actions" });
      const action = (icon, label, onClick) => {
        const button = buttons.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
        setIcon(button, icon);
        button.onclick = onClick;
      };
      action("arrow-up-right", "Show in PDF", (event) => void this.plugin.references.openPdf(entry, { annotation: annotation.id, newLeaf: event.metaKey || event.ctrlKey }));
      action(annotation.comment ? "message-square-text" : "message-square-plus", annotation.comment ? "Edit comment" : "Add comment", () => void actions.editAnnotation(entry, annotation));
      action("trash-2", "Delete", () => void actions.deleteAnnotation(entry, annotation));
      card.createDiv({ cls: "rca-annotation-text", text: annotation.quote || "(no text)" });
      if (annotation.comment) {
        const comment = card.createDiv({ cls: "rca-annotation-comment" });
        setIcon(comment.createSpan({ cls: "rca-annotation-comment-icon" }), "message-square-text");
        comment.createSpan({ text: annotation.comment });
      }
    }
  }
}
