import { ItemView, Menu, Notice, debounce, setIcon } from "obsidian";
import { REFERENCES_FOLDER, REFERENCE_ITEMS_FOLDER, VIEW_TYPE_LITERATURE } from "../constants.js";
import { AddByIdentifierModal } from "./addByIdentifier.js";
import { AddFromPdfModal, onlyPdfs, pickPdfFiles } from "./addFromPdf.js";
import { ImportReferencesModal } from "./importModal.js";
import { descendantIds, isPathWithin } from "./collections.js";
import { addedTime, creatorsOf, filterLiteratureEntries, findDuplicatePaths, formatCreatorsShort, isRecentlyAdded } from "./entries.js";
import { itemTypeById } from "./itemTypes.js";
import { ABSTRACT_HEADING, readSection } from "./itemNote.js";
import { MATCH_ORDER, SEARCH_SCOPES, markedSnippet, searchLibrary, searchesTextIn } from "./librarySearch.js";
import { fulltextBody } from "./paperChat.js";
import { addActionButton } from "./referenceActions.js";
import { PROFILE_HEADING, hasCurrentProfile, hasProfile } from "./searchProfile.js";
import { isInsideFolder } from "../paths.js";
import { ConfirmModal, TextPromptModal } from "../ui/prompts.js";
import { RCA_ICON } from "../ui/logo.js";
import { showBusy } from "../ui/busy.js";

const ITEMS_MIME = "application/x-rca-items";
const COLLECTION_MIME = "application/x-rca-collection";

// Views that are not collections. Collections use their registry id instead.
const SPECIAL_VIEWS = [
  { id: "__all__", label: "All references", icon: "library-big", includes: () => true },
  { id: "__unfiled__", label: "Unfiled", icon: "inbox", includes: (entry) => entry.collections.length === 0 },
  { id: "__recent__", label: "Recently added", icon: "clock", includes: (entry) => isRecentlyAdded(entry.dateAdded) },
  { id: "__missing-pdf__", label: "Missing PDF", icon: "file-x", includes: (entry) => !entry.pdf },
  { id: "__duplicates__", label: "Duplicates", icon: "copy", includes: (entry, context) => context.duplicates.has(entry.file.path) }
];
// Lists PDFs instead of references, so it is handled apart from SPECIAL_VIEWS.
const EVIDENCE_ORDER = ["fulltext", "pdf", "abstract", "metadata"];
const EVIDENCE_LABELS = { fulltext: "Full text", pdf: "PDF only", abstract: "Abstract", metadata: "Metadata" };
// The Text column's filter.
const EVIDENCE_FILTER_LABELS = {
  __any__: "All references",
  fulltext: "Full text only (PDF + Markdown)",
  pdf: "PDF only, not converted",
  abstract: "No PDF: abstract only",
  metadata: "No PDF: details only"
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Table columns. The title is always shown; the others can be hidden from the header's menu, and
// narrow tables drop them on their own (see the container queries in styles.css). The journal is
// always the title's second line; the author and year join it when their columns are gone.
const COLUMNS = [
  { key: "title", label: "Title", fixed: true },
  { key: "authors", label: "Author" },
  { key: "year", label: "Year" },
  { key: "dateAdded", label: "Added" },
  { key: "evidence", label: "Text" }
];

// The library tab: collections and the reference list. What is selected shows in the reference
// panel in the right sidebar (Info, Annotations, Ask), and the actions live in ReferenceActions.
// The notes' frontmatter is the data source (read from Obsidian's metadata cache); the collection
// tree comes from References/collections.json (plugin.collections).
export class LiteratureLibraryView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.store = plugin.collections;
    this.actions = plugin.actions;
    this.entries = [];
    this.viewId = "__all__";
    this.query = "";
    // The search's results (librarySearch.js) and the query they are for; the texts it searches,
    // read once and again only when a file changes: citekey → { stamp, abstract, body }.
    this.matches = null;
    this.matchesQuery = null;
    this.texts = new Map();
    this.runSearch = debounce(() => void this.search(), 200, true);
    this.evidence = "__any__";
    this.sort = { key: "year", direction: -1 };
    this.selected = new Set();
    this.anchorPath = null;
    this.primaryPath = null;
    this.expanded = new Set();
    this.scheduleRefresh = debounce(() => void this.refresh(), 250, true);
  }

  getViewType() {
    return VIEW_TYPE_LITERATURE;
  }

  getDisplayText() {
    return "Literature";
  }

  getIcon() {
    return RCA_ICON;
  }

  async onOpen() {
    this.registerEvent(this.app.metadataCache.on("changed", (file) => {
      if (isInsideFolder(file.path, REFERENCES_FOLDER)) this.scheduleRefresh();
    }));
    for (const event of ["create", "delete"]) {
      this.registerEvent(this.app.vault.on(event, (file) => {
        if (isInsideFolder(file.path, REFERENCES_FOLDER)) this.scheduleRefresh();
      }));
    }
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      if (isInsideFolder(file.path, REFERENCES_FOLDER) || isInsideFolder(oldPath, REFERENCES_FOLDER)) this.scheduleRefresh();
    }));
    this.registerEvent(this.app.metadataCache.on("resolved", () => this.scheduleRefresh()));
    this.registerEvent(this.app.workspace.on("rca:fulltext", () => this.scheduleRefresh()));
    this.registerEvent(this.app.workspace.on("rca:profiles", () => this.scheduleRefresh()));
    this.registerEvent(this.app.workspace.on("rca:collections", () => this.renderCollections()));
    await this.plugin.collectionsReady;
    for (const collection of this.store.children(null)) this.expanded.add(collection.id);
    this.render();
    void this.plugin.ensureReferencePanel({ reveal: false });
    this.plugin.issueChecker.schedule();
  }

  async refresh() {
    this.entries = this.plugin.getLiteratureEntries();
    const memberships = this.entries.flatMap((entry) => entry.collections);
    await this.store.reconcile(memberships);
    this.duplicates = findDuplicatePaths(this.entries);
    const livePaths = new Set(this.entries.map((entry) => entry.file.path));
    for (const selectedPath of this.selected) if (!livePaths.has(selectedPath)) this.selected.delete(selectedPath);
    if (this.primaryPath && !livePaths.has(this.primaryPath)) this.primaryPath = null;
    this.renderCollections();
    this.renderTable();
    if (this.query) this.runSearch();
    // New references are selected once the metadata cache knows them.
    if (this.publishAfterRefresh && this.entries.some((entry) => entry.file.path === this.primaryPath)) {
      this.publishAfterRefresh = false;
      this.publishSelection();
    }
  }

  render() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("rca-lib");

    const toolbar = contentEl.createDiv({ cls: "rca-lib-toolbar" });
    // One Add button: import a file, look up a DOI or ISBN, or enter a reference by hand.
    const add = addActionButton(toolbar, "plus", "Add", (event) => {
      const menu = new Menu();
      menu.addItem((item) => item.setTitle("Add from PDF…").setIcon("file-search").onClick(() => void this.addFromPdf()));
      menu.addItem((item) => item.setTitle("Add by DOI / ISBN…").setIcon("wand-2").onClick(() => this.addByIdentifier()));
      const ai = this.plugin.isEnabled("referenceAi");
      menu.addItem((item) => item.setTitle(ai ? "Find with AI or enter by hand…" : "Enter by hand…").setIcon(ai ? "sparkles" : "file-plus").onClick(() => this.newReference()));
      menu.addItem((item) => item.setTitle("Import RIS, BibTeX, CSL-JSON or EndNote file…").setIcon("file-input").onClick(() => this.importReferences()));
      menu.showAtMouseEvent(event);
    }, { tooltip: "Add references" });
    add.addClass("rca-lib-add");
    const search = toolbar.createEl("input", { type: "search", cls: "rca-lib-search" });
    search.value = this.query;
    // All, or the details a citation has: then "Smith" or "2020" doesn't find papers that cite them.
    const scopes = toolbar.createDiv({ cls: "rca-lib-scope", attr: { role: "group", "aria-label": "Search in" } });
    const scopeButtons = SEARCH_SCOPES.map((scope) => {
      const button = scopes.createEl("button", { text: scope === "all" ? "All" : "Citation info" });
      button.setAttribute("aria-label", scope === "all" ? "Search everything: details, abstracts and full texts" : "Search only the citation details: authors, year, journal, title, DOI, keywords");
      button.onclick = () => void this.setSearchScope(scope);
      return button;
    });
    this.showScope = () => {
      const scope = this.searchScope();
      scopeButtons.forEach((button, index) => {
        button.toggleClass("is-active", SEARCH_SCOPES[index] === scope);
        button.setAttribute("aria-pressed", String(SEARCH_SCOPES[index] === scope));
      });
      search.placeholder = scope === "citation" ? "Search authors, years, journals, titles…" : "Search titles, authors, abstracts, full texts…";
    };
    this.showScope();
    search.addEventListener("input", () => {
      this.query = search.value;
      if (this.query.trim()) {
        this.runSearch();
      } else {
        this.matches = null;
        this.renderTable();
      }
    });
    // The Text column's filter, set from its header: shown here while on, with a button to clear it.
    this.filterChipEl = toolbar.createDiv({ cls: "rca-lib-filter-chip" });
    this.countEl = toolbar.createSpan({ cls: "rca-lib-count" });
    addActionButton(toolbar, "panel-right", "", () => void this.plugin.ensureReferencePanel({ reveal: true }), { tooltip: "Show the reference panel" });

    const panes = contentEl.createDiv({ cls: "rca-lib-panes" });
    this.collectionsEl = panes.createDiv({ cls: "rca-lib-collections" });
    this.tableEl = panes.createDiv({ cls: "rca-lib-table" });
    this.tableEl.tabIndex = 0;
    this.tableEl.addEventListener("keydown", (event) => this.onTableKeydown(event));
    this.makeAddFromPdfDropTarget(this.tableEl);
    void this.refresh();
  }

  // The selection shows in the reference panel.
  publishSelection() {
    const primary = this.entries.find((entry) => entry.file.path === this.primaryPath);
    const selected = this.entriesForPaths(Array.from(this.selected));
    const ordered = primary ? [primary, ...selected.filter((entry) => entry !== primary)] : selected;
    const collection = this.currentCollection();
    this.plugin.setReferenceSelection(ordered, { collectionPath: collection ? this.store.pathOf(collection.id) : null, source: "library" });
  }

  // --- Collections pane -------------------------------------------------------------------

  currentCollection() {
    return this.store.collections.find((collection) => collection.id === this.viewId) || null;
  }

  entryInCollection(entry, collectionPathValue) {
    return this.plugin.settings.showSubcollectionItems
      ? entry.collections.some((membership) => isPathWithin(membership, collectionPathValue))
      : entry.collections.includes(collectionPathValue);
  }

  setCollectionsCollapsed(collapsed) {
    this.plugin.settings.libraryCollectionsCollapsed = collapsed;
    void this.plugin.saveSettings();
    this.renderCollections();
  }

  renderCollections() {
    const el = this.collectionsEl;
    if (!el) return;
    el.empty();
    const known = SPECIAL_VIEWS.some((view) => view.id === this.viewId) || this.currentCollection();
    if (!known) this.viewId = "__all__";

    // Collapsed: a narrow rail with the fixed views, and the button to open the pane again.
    const collapsed = Boolean(this.plugin.settings.libraryCollectionsCollapsed);
    el.toggleClass("is-collapsed", collapsed);
    el.parentElement?.toggleClass("is-collections-collapsed", collapsed);
    if (collapsed) {
      const expand = el.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Show collections" } });
      setIcon(expand, "panel-left-open");
      expand.onclick = () => this.setCollectionsCollapsed(false);
      for (const view of SPECIAL_VIEWS) {
        const button = el.createEl("button", { cls: `clickable-icon${this.viewId === view.id ? " is-active" : ""}`, attr: { "aria-label": view.label } });
        setIcon(button, view.icon);
        button.onclick = () => {
          this.viewId = view.id;
          this.renderCollections();
          this.renderTable();
        };
      }
      const current = this.currentCollection();
      if (current) {
        const active = el.createEl("button", { cls: "clickable-icon is-active", attr: { "aria-label": this.store.pathOf(current.id) } });
        setIcon(active, "folder-open");
      }
      return;
    }

    // The fixed views under "Library", then the collections under their own header and tools. The
    // chevron column only takes space when some collection has subcollections.
    el.toggleClass("has-tree", this.store.collections.some((collection) => this.store.children(collection.id).length > 0));
    el.createDiv({ cls: "rca-lib-collections-header", text: "Library" });
    const context = { duplicates: this.duplicates || new Set() };
    for (const view of SPECIAL_VIEWS) {
      const row = this.renderCollectionRow(el, {
        id: view.id,
        label: view.label,
        icon: view.icon,
        depth: 0,
        count: this.entries.filter((entry) => view.includes(entry, context)).length
      });
      // Dropping a collection on "All references" moves it to the top level.
      if (view.id === "__all__") this.makeDropTarget(row, { acceptItems: false, onCollection: (id) => this.moveCollection(id, null) });
    }

    const header = el.createDiv({ cls: "rca-lib-collections-header is-collections" });
    header.createSpan({ text: "Collections" });
    const showNested = this.plugin.settings.showSubcollectionItems;
    const nested = header.createEl("button", {
      cls: `clickable-icon${showNested ? " is-active" : ""}`,
      attr: { "aria-label": showNested ? "Showing items from subcollections (click to hide them)" : "Show items from subcollections" }
    });
    setIcon(nested, "list-tree");
    nested.onclick = async () => {
      this.plugin.settings.showSubcollectionItems = !showNested;
      await this.plugin.saveSettings();
      this.renderCollections();
      this.renderTable();
    };
    const addButton = header.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "New collection" } });
    setIcon(addButton, "folder-plus");
    addButton.onclick = () => void this.createCollection(null);
    const collapse = header.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Hide collections" } });
    setIcon(collapse, "panel-left-close");
    collapse.onclick = () => this.setCollectionsCollapsed(true);

    const renderLevel = (parentId, depth) => {
      for (const collection of this.store.children(parentId)) {
        const collectionPathValue = this.store.pathOf(collection.id);
        const hasChildren = this.store.children(collection.id).length > 0;
        const row = this.renderCollectionRow(el, {
          id: collection.id,
          label: collection.name,
          icon: "folder",
          depth,
          count: this.entries.filter((entry) => this.entryInCollection(entry, collectionPathValue)).length,
          hasChildren,
          title: collectionPathValue
        });
        row.draggable = true;
        row.addEventListener("dragstart", (event) => {
          event.dataTransfer.setData(COLLECTION_MIME, collection.id);
          event.dataTransfer.effectAllowed = "move";
        });
        row.addEventListener("contextmenu", (event) => this.openCollectionMenu(event, collection));
        row.addEventListener("dblclick", () => void this.renameCollection(collection));
        this.makeDropTarget(row, {
          acceptItems: true,
          onItems: (paths) => this.addPathsToCollection(paths, collectionPathValue),
          onCollection: (id) => this.moveCollection(id, collection.id)
        });
        if (hasChildren && this.expanded.has(collection.id)) renderLevel(collection.id, depth + 1);
      }
    };
    renderLevel(null, 1);
    if (this.store.collections.length === 0) {
      el.createDiv({ cls: "rca-lib-muted rca-lib-collections-empty", text: "No collections yet. Use + to create one, then drag references onto it." });
    }
  }

  renderCollectionRow(container, { id, label, icon, depth, count, hasChildren = false, title = label }) {
    const row = container.createDiv({ cls: `rca-lib-collection${id === this.viewId ? " is-active" : ""}` });
    // Top-level collections line up with the fixed views; each level below indents by 12px.
    row.setCssStyles({ paddingLeft: `${8 + Math.max(0, depth - 1) * 12}px` });
    const chevron = row.createSpan({ cls: "rca-lib-collection-chevron" });
    if (hasChildren) {
      setIcon(chevron, this.expanded.has(id) ? "chevron-down" : "chevron-right");
      chevron.onclick = (event) => {
        event.stopPropagation();
        if (this.expanded.has(id)) this.expanded.delete(id);
        else this.expanded.add(id);
        this.renderCollections();
      };
    }
    setIcon(row.createSpan({ cls: "rca-lib-collection-icon" }), icon);
    row.createSpan({ cls: "rca-lib-collection-name", text: label });
    row.createSpan({ cls: "rca-lib-collection-count", text: String(count) });
    row.setAttribute("title", title);
    row.onclick = () => {
      this.viewId = id;
      this.renderCollections();
      this.renderTable();
      this.publishSelection();
    };
    return row;
  }

  makeDropTarget(row, { acceptItems, onItems, onCollection }) {
    const accepts = (event) => {
      const types = Array.from(event.dataTransfer?.types || []);
      return (acceptItems && types.includes(ITEMS_MIME)) || (onCollection && types.includes(COLLECTION_MIME));
    };
    row.addEventListener("dragover", (event) => {
      if (!accepts(event)) return;
      event.preventDefault();
      row.addClass("is-drop-target");
    });
    row.addEventListener("dragleave", () => row.removeClass("is-drop-target"));
    row.addEventListener("drop", (event) => {
      row.removeClass("is-drop-target");
      if (!accepts(event)) return;
      event.preventDefault();
      const items = event.dataTransfer.getData(ITEMS_MIME);
      const collectionId = event.dataTransfer.getData(COLLECTION_MIME);
      if (items && acceptItems) void onItems(JSON.parse(items));
      else if (collectionId && onCollection) void onCollection(collectionId);
    });
  }

  openCollectionMenu(event, collection) {
    event.preventDefault();
    const menu = new Menu();
    const run = (action) => () => void action().catch((error) => new Notice(`Read Cite + Agents: ${error.message}`, 10000));
    if (this.plugin.isEnabled("agent")) menu.addItem((item) => item.setTitle("Ask this collection").setIcon("bot-message-square").onClick(run(() => this.plugin.agent.askCollection(collection.id))));
    menu.addSeparator();
    menu.addItem((item) => item.setTitle("New subcollection…").setIcon("folder-plus").onClick(() => void this.createCollection(collection.id)));
    menu.addItem((item) => item.setTitle("Rename…").setIcon("pencil").onClick(() => void this.renameCollection(collection)));
    menu.addSeparator();
    menu.addItem((item) => item.setTitle("Delete collection…").setIcon("trash-2").onClick(() => void this.deleteCollection(collection)));
    menu.showAtMouseEvent(event);
  }

  async createCollection(parentId) {
    const collection = await this.actions.createCollection(parentId);
    if (!collection) return null;
    if (parentId) this.expanded.add(parentId);
    this.expanded.add(collection.id);
    this.renderCollections();
    return collection;
  }

  async renameCollection(collection) {
    const name = await new TextPromptModal(this.app, { title: "Rename collection", value: collection.name, confirmText: "Rename" }).openAndWait();
    if (name === null || name.trim() === collection.name) return;
    try {
      const updated = await this.store.rename(collection.id, name);
      new Notice(`Renamed to “${this.store.pathOf(collection.id)}”${updated ? ` · updated ${updated} references` : ""}.`);
      await this.refresh();
    } catch (error) {
      new Notice(error.message);
    }
  }

  async moveCollection(id, newParentId) {
    try {
      const updated = await this.store.move(id, newParentId);
      if (newParentId) this.expanded.add(newParentId);
      if (updated) new Notice(`Moved “${this.store.pathOf(id)}” · updated ${updated} references.`);
      await this.refresh();
    } catch (error) {
      new Notice(error.message);
    }
  }

  async deleteCollection(collection) {
    const collectionPathValue = this.store.pathOf(collection.id);
    const affected = this.entries.filter((entry) => entry.collections.some((membership) => isPathWithin(membership, collectionPathValue))).length;
    const subcollections = descendantIds(this.store.collections, collection.id).size - 1;
    const confirmed = await new ConfirmModal(this.app, {
      title: `Delete “${collectionPathValue}”?`,
      message: [
        subcollections ? `Its ${subcollections} subcollection(s) are deleted too.` : "",
        affected ? `${affected} reference(s) are only taken out of it — no reference, note or PDF is deleted.` : "No references are in it."
      ].filter(Boolean).join(" "),
      confirmText: "Delete collection",
      warning: true
    }).openAndWait();
    if (!confirmed) return;
    await this.store.remove(collection.id);
    if (this.viewId === collection.id) this.viewId = "__all__";
    await this.refresh();
  }

  async addPathsToCollection(paths, collectionPathValue) {
    await this.actions.addToCollection(this.entriesForPaths(paths), collectionPathValue);
  }

  // --- Search -------------------------------------------------------------------------------

  // Searches the metadata, abstracts and full texts, then shows what matched. The texts are read
  // first (only those that changed since the last search).
  async search() {
    const query = this.query;
    const scope = this.searchScope();
    if (!query.trim()) return;
    if (searchesTextIn(scope, query)) await this.loadTexts();
    if (query !== this.query || scope !== this.searchScope()) return;
    this.matches = searchLibrary(this.entries, query, this.texts, scope);
    this.matchesQuery = query;
    this.renderTable();
  }

  searchScope() {
    return SEARCH_SCOPES.includes(this.plugin.settings.librarySearchScope) ? this.plugin.settings.librarySearchScope : "all";
  }

  // The switch next to the search box, kept for next time.
  async setSearchScope(scope) {
    if (scope === this.searchScope()) return;
    this.plugin.settings.librarySearchScope = scope;
    this.showScope?.();
    this.matches = null;
    this.matchesQuery = null;
    this.renderTable();
    if (this.query.trim()) void this.search();
    await this.plugin.saveSettings();
  }

  async loadTexts() {
    const { vault } = this.app;
    await Promise.all(this.entries.map(async (entry) => {
      const stamp = `${entry.file.stat.mtime}:${entry.fulltext?.path || ""}:${entry.fulltext?.stat.mtime || 0}`;
      if (this.texts.get(entry.citekey)?.stamp === stamp) return;
      const [note, raw] = await Promise.all([vault.cachedRead(entry.file), entry.fulltext ? vault.cachedRead(entry.fulltext) : ""]);
      this.texts.set(entry.citekey, { stamp, abstract: readSection(note, ABSTRACT_HEADING).trim(), body: fulltextBody(raw) });
    }));
  }

  // --- Item table ---------------------------------------------------------------------------

  visibleEntries() {
    const special = SPECIAL_VIEWS.find((view) => view.id === this.viewId);
    const collection = special ? null : this.currentCollection();
    const collectionPathValue = collection ? this.store.pathOf(collection.id) : null;
    const context = { duplicates: this.duplicates || new Set() };
    const inView = (entry) => special ? special.includes(entry, context) : this.entryInCollection(entry, collectionPathValue);
    const sortKey = this.viewId === "__duplicates__" && this.sort.key === "year" ? "title" : this.sort.key;
    const direction = sortKey === this.sort.key ? this.sort.direction : 1;
    const value = (entry) => sortKey === "authors" ? (creatorsOf(entry).names[0] || "")
      : sortKey === "evidence" ? EVIDENCE_ORDER.indexOf(entry.evidence)
        : sortKey === "dateAdded" ? addedTime(entry)
          : (entry[sortKey] ?? "");
    // While a new query is still being searched, its metadata matches stand in.
    const matches = this.query.trim() && this.matchesQuery === this.query ? this.matches : null;
    const found = matches ? this.entries.filter((entry) => matches.has(entry.file.path)) : filterLiteratureEntries(this.entries, this.query);
    // Metadata matches first, then abstract, then full text; each in the chosen order.
    const rank = (entry) => (matches ? MATCH_ORDER[matches.get(entry.file.path).where] : 0);
    return found.filter(inView)
      .filter((entry) => this.evidence === "__any__" || entry.evidence === this.evidence)
      .sort((a, b) => {
        const left = value(a);
        const right = value(b);
        const order = typeof left === "number" && typeof right === "number"
          ? left - right
          : String(left).localeCompare(String(right));
        return rank(a) - rank(b) || order * direction || a.citekey.localeCompare(b.citekey);
      });
  }

  renderTable() {
    if (!this.tableEl) return;
    const el = this.tableEl;
    el.empty();
    this.visible = this.visibleEntries();
    // Say so when a collection's count includes its subcollections, since the toggle is only an icon.
    const current = this.currentCollection();
    const nested = current && this.plugin.settings.showSubcollectionItems && this.store.children(current.id).length > 0;
    this.countEl.setText(`${this.visible.length} / ${this.entries.length}${nested ? " · incl. subcollections" : ""}`);
    this.renderFilterChip();
    if (this.entries.length === 0) {
      el.createDiv({ cls: "rca-lib-empty", text: `No references yet. Import references into ${REFERENCE_ITEMS_FOLDER} first.` });
      return;
    }
    const hidden = new Set(this.plugin.settings.libraryHiddenColumns || []);
    const table = el.createEl("table", { cls: [...hidden].map((key) => `hide-${key}`).join(" ") });
    const headRow = table.createEl("thead").createEl("tr");
    headRow.addEventListener("contextmenu", (event) => this.openColumnsMenu(event));
    for (const { key, label } of COLUMNS) {
      const th = headRow.createEl("th", { text: label, cls: `rca-lib-col-${key}` });
      if (this.sort.key === key) th.createSpan({ cls: "rca-lib-sort", text: this.sort.direction > 0 ? " ▲" : " ▼" });
      if (key === "evidence") this.renderEvidenceFilterButton(th);
      th.onclick = () => {
        // Years and dates start with the newest.
        this.sort = this.sort.key === key ? { key, direction: -this.sort.direction } : { key, direction: key === "year" || key === "dateAdded" ? -1 : 1 };
        this.renderTable();
      };
    }
    const body = table.createEl("tbody");
    for (const entry of this.visible) {
      const row = body.createEl("tr", { cls: this.selected.has(entry.file.path) ? "is-selected" : "" });
      row.dataset.path = entry.file.path;
      row.draggable = true;
      const title = row.createEl("td", { cls: "rca-lib-col-title" });
      title.createDiv({ cls: "rca-lib-row-title", text: entry.title || entry.citekey });
      // Every row has two lines. The second is the journal or book, or the item type when there is
      // none; the author and year join it when their columns are hidden or the list is narrow.
      const meta = title.createDiv({ cls: "rca-lib-row-meta" });
      const where = entry.container || (entry.type ? itemTypeById(entry.type).label : "");
      const who = [formatCreatorsShort(entry), entry.year].filter(Boolean).join(" · ");
      if (who) meta.createSpan({ cls: "rca-lib-row-who", text: where ? `${who} · ` : who });
      if (where) meta.createSpan({ cls: entry.container ? "" : "is-type", text: where });
      this.renderMatch(title, entry);
      row.createEl("td", { text: formatCreatorsShort(entry), cls: "rca-lib-col-authors" });
      row.createEl("td", { text: entry.year ? String(entry.year) : "", cls: "rca-lib-col-year" });
      this.renderDateAdded(row.createEl("td", { cls: "rca-lib-col-dateAdded" }), entry.dateAdded);
      this.renderFiles(row.createEl("td", { cls: "rca-lib-col-evidence" }), entry);
      row.onclick = (event) => this.selectRow(entry.file.path, event);
      row.ondblclick = () => void this.actions.openNote(entry);
      this.actions.makePdfDropTarget(row, () => entry);
      row.addEventListener("contextmenu", (event) => {
        if (!this.selected.has(entry.file.path)) this.selectRow(entry.file.path, {});
        const collection = this.currentCollection();
        this.actions.showMenu(event, this.entriesForPaths(Array.from(this.selected)), { collectionPath: collection ? this.store.pathOf(collection.id) : null });
      });
      row.addEventListener("dragstart", (event) => {
        if (!this.selected.has(entry.file.path)) this.selectRow(entry.file.path, {});
        const paths = Array.from(this.selected);
        event.dataTransfer.setData(ITEMS_MIME, JSON.stringify(paths));
        // Dropping into a note inserts Pandoc citations.
        event.dataTransfer.setData("text/plain", this.entriesForPaths(paths).map((selected) => `[@${selected.citekey}]`).join(" "));
        event.dataTransfer.effectAllowed = "copy";
        this.showDragChip(event, this.entriesForPaths(paths));
        for (const selectedRow of body.querySelectorAll("tr.is-selected")) selectedRow.addClass("is-dragging");
      });
      row.addEventListener("dragend", () => {
        for (const draggedRow of body.querySelectorAll("tr.is-dragging")) draggedRow.removeClass("is-dragging");
      });
    }
  }

  // Under a reference found by its abstract or full text: where, and the passage with the words
  // marked. The full text's label opens the PDF at that page (or else the Markdown).
  renderMatch(cell, entry) {
    const match = this.matchesQuery === this.query ? this.matches?.get(entry.file.path) : null;
    if (!match || match.where === "metadata") return;
    const line = cell.createDiv({ cls: "rca-lib-row-match", attr: { "aria-label": match.snippet } });
    const more = match.paragraphs > 1 ? ` · ${match.paragraphs} paragraphs` : "";
    const label = match.where === "abstract" ? "Abstract" : `Full text${match.page ? ` p. ${match.page}` : ""}${more}`;
    const parts = markedSnippet(match.snippet, this.query);
    // Start the line a little before the first match, so the match is seen.
    const first = parts.findIndex((part) => part.mark);
    if (first > 0 && parts[first - 1].text.length > 40) parts[first - 1] = { text: `…${parts[first - 1].text.slice(-40).replace(/^\S*\s/, "")}`, mark: false };
    if (match.where === "fulltext") {
      const open = line.createEl("a", { cls: "rca-lib-match-where is-openable", text: label, attr: { role: "button", "aria-label": entry.pdf ? "Open the PDF here" : "Open the full text" } });
      open.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        const newLeaf = event.metaKey || event.ctrlKey;
        const quote = first >= 0 ? parts[first].text : null;
        if (entry.pdf) void this.plugin.references.openPdf(entry, { page: match.page, quote, newLeaf });
        else void this.actions.openFulltext(entry, newLeaf);
      };
      open.ondblclick = (event) => event.stopPropagation();
    } else {
      line.createSpan({ cls: "rca-lib-match-where", text: label });
    }
    const text = line.createSpan({ cls: "rca-lib-match-text" });
    for (const part of parts) {
      if (part.mark) text.createEl("mark", { text: part.text });
      else text.appendText(part.text);
    }
  }

  // The drag image: a small chip by the pointer (the reference's title, or how many are dragged)
  // instead of the whole row. The browser copies it when the drag starts, so it is removed at once.
  showDragChip(event, entries) {
    // The library may be in its own window: the chip goes into that window's page.
    const chip = (event.target?.ownerDocument || activeDocument).body.createDiv({ cls: "rca-drag-chip" });
    setIcon(chip.createSpan({ cls: "rca-drag-chip-icon" }), entries.length > 1 ? "files" : "file-text");
    chip.createSpan({ cls: "rca-drag-chip-label", text: entries.length > 1 ? `${entries.length} references` : entries[0]?.title || entries[0]?.citekey || "Reference" });
    event.dataTransfer.setDragImage(chip, -12, -6);
    window.setTimeout(() => chip.remove(), 0);
  }

  // The filter icon in the Text column's header: which references to list by what can be read.
  renderEvidenceFilterButton(th) {
    const on = this.evidence !== "__any__";
    const button = th.createSpan({ cls: `rca-lib-filter-button${on ? " is-active" : ""}`, attr: { role: "button", "aria-label": on ? `Filtered: ${EVIDENCE_FILTER_LABELS[this.evidence]}` : "Filter by text" } });
    setIcon(button, "list-filter");
    button.onclick = (event) => {
      event.stopPropagation();
      const menu = new Menu();
      for (const [value, label] of Object.entries(EVIDENCE_FILTER_LABELS)) {
        menu.addItem((item) => item.setTitle(label).setChecked(this.evidence === value).onClick(() => this.setEvidenceFilter(value)));
      }
      menu.showAtMouseEvent(event);
    };
  }

  setEvidenceFilter(value) {
    this.evidence = value;
    this.renderTable();
  }

  // "Text: Full text ×" next to the count while the Text filter is on, even if the column is hidden.
  renderFilterChip() {
    const chip = this.filterChipEl;
    if (!chip) return;
    chip.empty();
    chip.toggle(this.evidence !== "__any__");
    if (this.evidence === "__any__") return;
    chip.createSpan({ text: `Text: ${EVIDENCE_LABELS[this.evidence] || this.evidence}` });
    chip.setAttribute("aria-label", `Filtered by the Text column: ${EVIDENCE_FILTER_LABELS[this.evidence]}`);
    const clear = chip.createSpan({ cls: "rca-lib-filter-clear", attr: { role: "button", "aria-label": "Show all references" } });
    setIcon(clear, "x");
    clear.onclick = () => this.setEvidenceFilter("__any__");
  }

  // Right-click on the header: choose the columns (the title is always shown).
  openColumnsMenu(event) {
    event.preventDefault();
    const hidden = new Set(this.plugin.settings.libraryHiddenColumns || []);
    const menu = new Menu();
    for (const { key, label, fixed } of COLUMNS) {
      if (fixed) continue;
      menu.addItem((item) => item.setTitle(label).setChecked(!hidden.has(key)).onClick(async () => {
        if (hidden.has(key)) hidden.delete(key);
        else hidden.add(key);
        this.plugin.settings.libraryHiddenColumns = [...hidden];
        await this.plugin.saveSettings();
        this.renderTable();
      }));
    }
    menu.showAtMouseEvent(event);
  }

  // Click: select one. Cmd/Ctrl-click: toggle. Shift-click: range from the last clicked row.
  selectRow(rowPath, event) {
    const order = (this.visible || []).map((entry) => entry.file.path);
    if (event.shiftKey && this.anchorPath && order.includes(this.anchorPath)) {
      const [from, to] = [order.indexOf(this.anchorPath), order.indexOf(rowPath)].sort((a, b) => a - b);
      if (!(event.metaKey || event.ctrlKey)) this.selected.clear();
      order.slice(from, to + 1).forEach((selectedPath) => this.selected.add(selectedPath));
    } else if (event.metaKey || event.ctrlKey) {
      if (this.selected.has(rowPath)) this.selected.delete(rowPath);
      else this.selected.add(rowPath);
      this.anchorPath = rowPath;
    } else {
      this.selected = new Set([rowPath]);
      this.anchorPath = rowPath;
    }
    this.primaryPath = this.selected.has(rowPath) ? rowPath : Array.from(this.selected)[0] || null;
    this.tableEl.querySelectorAll("tbody tr").forEach((row) => row.toggleClass("is-selected", this.selected.has(row.dataset.path)));
    this.publishSelection();
  }

  onTableKeydown(event) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      this.selected = new Set((this.visible || []).map((entry) => entry.file.path));
      this.primaryPath = Array.from(this.selected)[0] || null;
      this.renderTable();
      this.publishSelection();
    } else if (event.key === "Escape") {
      this.selected.clear();
      this.primaryPath = null;
      this.renderTable();
      this.publishSelection();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      // Arrow keys move the selection, so the reference panel can be browsed from the keyboard.
      event.preventDefault();
      const order = (this.visible || []).map((entry) => entry.file.path);
      if (order.length === 0) return;
      const index = order.indexOf(this.primaryPath);
      const next = order[Math.min(order.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))];
      this.selectRow(next, {});
      this.tableEl.querySelector(`tr[data-path="${CSS.escape(next)}"]`)?.scrollIntoView({ block: "nearest" });
    }
  }

  entriesForPaths(paths) {
    const wanted = new Set(paths);
    return this.entries.filter((entry) => wanted.has(entry.file.path));
  }

  // "Oct 22" over "2026": the full date never has to be cut off. The time, when known, is in the tooltip.
  renderDateAdded(cell, value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value || "");
    if (!match) {
      cell.setText(value || "");
      return;
    }
    const [, year, month, day, hour, minute] = match;
    cell.setAttribute("aria-label", `${year}-${month}-${day}${hour ? ` ${hour}:${minute}` : ""}`);
    cell.createDiv({ cls: "rca-lib-cell-main", text: `${MONTHS[Number(month) - 1] || month} ${Number(day)}` });
    cell.createDiv({ cls: "rca-lib-cell-sub", text: year });
  }

  // What can be read: "Full text", "PDF only", "Abstract" or "Metadata" on top, and under it the files
  // (PDF, DOCX, MD tags, each opening its file) or the conversion status.
  renderFiles(cell, entry) {
    const status = this.plugin.fulltext.statusOf(entry.citekey);
    cell.createDiv({ cls: `rca-lib-cell-main is-${entry.evidence}`, text: EVIDENCE_LABELS[entry.evidence] || entry.evidence });
    const files = cell.createDiv({ cls: "rca-lib-cell-sub rca-lib-cell-files" });
    // A tag that opens its file. It keeps the click (and double-click) from reaching the row.
    const tag = (cls, text, label, onOpen) => {
      const el = files.createEl("a", { cls: `rca-lib-file ${cls} is-openable`, text, attr: { "aria-label": label, role: "button" } });
      el.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        onOpen(event.metaKey || event.ctrlKey);
      };
      el.ondblclick = (event) => event.stopPropagation();
      return el;
    };
    if (entry.pdf) tag("is-pdf", "PDF", "Open PDF", (newLeaf) => void this.plugin.references.openPdf(entry, { newLeaf }));
    if (entry.attachmentFiles.length > 0) {
      const [first] = entry.attachmentFiles;
      const names = entry.attachmentFiles.map((file) => file.name).join("\n");
      tag("is-docx", "DOCX", `Open in Word\n${names}`, () => this.actions.openAttachment(first));
    }
    if (status === "queued" || status === "converting") {
      // Queued stays still; the ring turns only while the work is being done.
      const busy = files.createSpan({ cls: "rca-lib-file is-busy", attr: { "aria-label": status === "queued" ? "Queued for conversion to Markdown" : "Converting to Markdown" } });
      if (status === "queued") busy.setText("MD queued");
      else showBusy(busy, "MD");
    } else if (status === "failed") {
      files.createSpan({ cls: "rca-lib-file is-failed", text: "failed", attr: { "aria-label": "Conversion failed; right-click to try again" } });
    } else if (entry.fulltext) {
      const outdated = { changed: "The file changed after it was converted", replaced: "Converted from the Word file; a PDF is attached now" }[entry.fulltextOutdated];
      const label = outdated || `Open the full text (Markdown${entry.fulltextFrom === "word" ? ", from the Word file" : ""})`;
      tag(`is-md${outdated ? " is-outdated" : ""}`, "MD", label, (newLeaf) => void this.actions.openFulltext(entry, newLeaf));
      this.renderProfileTag(files, entry, tag);
    }
    if (!files.hasChildNodes()) files.setText("No PDF");
  }

  // After MD: "AI" when the paper has an AI search profile (searchProfiles.js), opening it in the
  // reference note; dashed when it is in an older format, faint while being made, red when it
  // failed. No tag: no profile yet.
  renderProfileTag(files, entry, tag) {
    if (!this.plugin.isEnabled("searchProfiles")) return;
    const making = this.plugin.searchProfiles.statusOf(entry.citekey);
    if (making === "queued" || making === "making") {
      const busy = files.createSpan({ cls: "rca-lib-file is-busy", attr: { "aria-label": making === "queued" ? "AI search profile queued" : "Making the AI search profile" } });
      if (making === "queued") busy.setText("AI queued");
      else showBusy(busy, "AI");
      return;
    }
    const frontmatter = this.app.metadataCache.getFileCache(entry.file)?.frontmatter;
    if (hasProfile(frontmatter)) {
      const current = hasCurrentProfile(frontmatter);
      const date = frontmatter["profile-date"] ? ` (${frontmatter["profile-date"]})` : "";
      const label = current ? `AI search profile${date}\nOpen it in the reference note` : `AI search profile in an older format${date}, which helps the Agent less\nMake it again from the reference menu`;
      tag(`is-profile${current ? "" : " is-outdated"}`, "AI", label, (newLeaf) => void this.app.workspace.openLinkText(`${entry.file.path}#${PROFILE_HEADING}`, "", newLeaf));
    } else if (making === "failed") {
      files.createSpan({ cls: "rca-lib-file is-failed", text: "AI", attr: { "aria-label": "The AI search profile failed; make it again from the reference menu" } });
    }
  }

  // --- Creating, editing, PDFs --------------------------------------------------------------

  addByIdentifier() {
    const collection = this.currentCollection();
    new AddByIdentifierModal(this.app, {
      library: this.plugin.references,
      email: this.plugin.settings.contactEmail,
      keep: this.plugin.titleKeepSet(),
      onLearn: (words) => this.plugin.learnKeepCapitalized(words),
      collection: collection ? this.store.pathOf(collection.id) : null,
      onAdded: (files) => {
        this.selected = new Set(files.map((file) => file.path));
        this.primaryPath = files[0]?.path || null;
        this.anchorPath = this.primaryPath;
        this.publishAfterRefresh = true;
      }
    }).open();
  }

  // PDFs (picked, or dropped on the table outside a row) → new references with those PDFs.
  async addFromPdf(files = null) {
    const pdfs = onlyPdfs(files || await pickPdfFiles());
    if (pdfs.length === 0) return;
    const collection = this.currentCollection();
    new AddFromPdfModal(this.app, {
      plugin: this.plugin,
      files: pdfs,
      collection: collection ? this.store.pathOf(collection.id) : null,
      onAdded: (created) => {
        this.selected = new Set(created.map((file) => file.path));
        this.primaryPath = created[0]?.path || null;
        this.anchorPath = this.primaryPath;
        this.publishAfterRefresh = true;
      }
    }).open();
  }

  // Files dropped on a row attach to that reference (makePdfDropTarget); dropped anywhere else on
  // the table, PDFs are added as new references.
  makeAddFromPdfDropTarget(element) {
    const applies = (event) => Array.from(event.dataTransfer?.types || []).includes("Files") && !event.target?.closest?.("tbody tr");
    element.addEventListener("dragover", (event) => {
      if (!applies(event)) {
        element.removeClass("is-pdf-drop-target");
        return;
      }
      event.preventDefault();
      element.addClass("is-pdf-drop-target");
    });
    element.addEventListener("dragleave", (event) => {
      if (!element.contains(event.relatedTarget)) element.removeClass("is-pdf-drop-target");
    });
    element.addEventListener("drop", (event) => {
      element.removeClass("is-pdf-drop-target");
      if (!applies(event)) return;
      event.preventDefault();
      const files = Array.from(event.dataTransfer.files);
      void Promise.all(files.map(async (file) => ({ name: file.name, data: await file.arrayBuffer() })))
        .then((read) => this.addFromPdf(read));
    });
  }

  importReferences() {
    const collection = this.currentCollection();
    new ImportReferencesModal(this.app, {
      library: this.plugin.references,
      collection: collection ? this.store.pathOf(collection.id) : null,
      keep: this.plugin.titleKeepSet(),
      onLearn: (words) => this.plugin.learnKeepCapitalized(words),
      onImported: (files) => {
        this.selected = new Set(files.map((file) => file.path));
        this.primaryPath = files[0]?.path || null;
        this.anchorPath = this.primaryPath;
        this.publishAfterRefresh = true;
        void this.plugin.issueChecker.imported(files);
      }
    }).open();
  }

  newReference() {
    const collection = this.currentCollection();
    const collectionPathValue = collection ? this.store.pathOf(collection.id) : null;
    this.plugin.newReference({
      ai: true,
      collection: collectionPathValue,
      onCreated: (file) => {
        this.selected = new Set([file.path]);
        this.primaryPath = file.path;
        this.anchorPath = file.path;
        this.publishAfterRefresh = true;
        new Notice(`Created ${file.basename}${collectionPathValue ? ` in “${collectionPathValue}”` : ""}.`);
      }
    });
  }

}
