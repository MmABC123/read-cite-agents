import { ItemView, Notice, Scope, TFile, debounce, loadPdfJs, setIcon } from "obsidian";
import { VIEW_TYPE_PDF_READER } from "../constants.js";
import { ConfirmModal } from "../ui/prompts.js";
import { REVEAL_LABEL, revealInSystem } from "../util.js";
import { AnnotationCommentModal } from "./annotationModal.js";
import { ANNOTATION_COLORS, annotationColor, mergeRects, normalizeQuote, snapToWord } from "./annotations.js";
import { pdfResources } from "./pdfDocument.js";
import { buildPageIndex, findInPage, findQuote, normalizeQuery } from "./pdfSearch.js";
import { positionAt, readingState, scrollTopFor } from "./pdfPosition.js";
import { showBusy, showDone } from "../ui/busy.js";

// The Read Cite + Agents PDF reader: pages rendered with Obsidian's bundled pdf.js, a text layer for
// selecting, and the reference's highlights drawn on top.
//
// - The PDF is shown as it is, including anything other apps saved in it (their highlights and
//   notes). Read Cite + Agents neither imports nor changes those; its own highlights are drawn on top.
// - The toolbar holds the marking tools: Select, Highlight, Underline, and the colour. With
//   Highlight or Underline on, selecting text marks it straight away. With Select, selecting text
//   shows a small bar: highlight, underline (both in the toolbar colour), 💬 comment, ask. The
//   colour and the last style are remembered in the settings. Every mark is a
//   highlight; without a comment it goes to ## Highlights, with one to ## Annotations. Clicking a
//   mark lets you recolour it, switch it between highlight and underline, comment on or delete it.
// - Highlights live in the reference note (see annotations.js); the reader re-reads them whenever
//   that note changes, so edits made in the note or the library show up here too.
// - Zoom with the toolbar, a trackpad pinch (or Ctrl + mouse wheel), or ⌘/Ctrl + = / - / 0. A pinch
//   resizes the pages at once and redraws them sharply when the gesture pauses.
// - Find (⌘F / Ctrl+F) searches every page's text and marks the matches; Enter and Shift+Enter
//   step through them (see pdfSearch.js).
//
// Pages are rendered when they come near the viewport and released when they scroll far away,
// so long books stay light.
//
// The reading position (page and how far down it) and the zoom are kept in the view state, so they
// survive a reload of the view or of Obsidian. A tab in the background is display: none and
// measures 0 × 0: while hidden the reader leaves its layout alone and puts the last position back
// when it is shown again (laying the pages out at a zero width would lose the place).

const ZOOM_STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 5;
const SIDE_PADDING = 24;

export class PdfReaderView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.file = null;
    this.entry = null;
    this.doc = null;
    this.pdfjs = null;
    this.pages = [];
    this.pageLabels = null;
    this.annotations = [];
    this.zoom = null; // null = fit width
    this.lastPosition = null; // { page, offset } at the top of the scroller, kept while hidden
    this.hidden = false; // the tab is in the background (display: none)
    this.target = null;
    this.pending = null;
    this.flashId = null;
    this.loadToken = 0;
    this.lastColor = plugin.settings.readerPenColor || "yellow";
    this.lastStyle = plugin.settings.readerPenStyle === "underline" ? "underline" : "highlight";
    this.tool = "select"; // "select" | "highlight" | "underline"; per tab, starts on Select
    // Find: each page's searchable text (by page number) and the current search's matches.
    this.textIndexes = new Map();
    this.search = { query: "", matches: [], current: -1, token: 0, done: true };
  }

  getViewType() {
    return VIEW_TYPE_PDF_READER;
  }

  getDisplayText() {
    return this.entry ? `${this.entry.citekey} · PDF` : this.file?.name || "PDF reader";
  }

  getIcon() {
    return "book-open-text";
  }

  getState() {
    return { ...super.getState(), file: this.file?.path ?? null, scroll: this.currentPosition(), zoom: this.zoom };
  }

  async setState(state, result) {
    await super.setState(state, result);
    const file = state?.file ? this.app.vault.getAbstractFileByPath(state.file) : null;
    if (file instanceof TFile && file !== this.file) {
      // A restored workspace brings back the zoom and place it was left at; a link to a page,
      // highlight or quote goes there instead.
      const saved = readingState(state, MAX_ZOOM, MIN_ZOOM);
      if (state && "zoom" in state) this.zoom = saved.zoom;
      const jump = state?.annotation || state?.page || state?.quote;
      await this.openFile(file, false, jump ? null : saved.position);
    }
    if (state?.annotation) this.goTo({ annotation: state.annotation });
    else if (state?.page || state?.quote) this.goTo({ page: Number(state.page) || null, quote: state.quote || null });
  }

  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("rca-pdf");

    const bar = root.createDiv({ cls: "rca-pdf-toolbar" });
    this.pageInput = bar.createEl("input", { type: "text", cls: "rca-pdf-page-input", attr: { "aria-label": "Page" } });
    this.pageInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const page = parseInt(this.pageInput.value, 10);
      if (page >= 1 && page <= this.pages.length) this.goTo({ page });
      this.pageInput.blur();
    });
    this.pageCountEl = bar.createSpan({ cls: "rca-pdf-muted" });
    bar.createDiv({ cls: "rca-pdf-spacer" });
    // One pill: the marking tools and colour, then zoom out, the zoom level (click: fit width), zoom in.
    const tools = bar.createDiv({ cls: "rca-pdf-group" });
    this.renderMarkTools(tools.createDiv({ cls: "rca-pdf-marktools" }));
    tools.createDiv({ cls: "rca-pdf-group-sep" });
    this.toolbarButton(tools, "minus", "Zoom out", () => this.stepZoom(-1));
    this.zoomLabel = tools.createEl("button", { cls: "rca-pdf-zoom", attr: { "aria-label": "Fit width" } });
    this.zoomLabel.onclick = () => this.setZoom(null);
    this.toolbarButton(tools, "plus", "Zoom in", () => this.stepZoom(1));
    bar.createDiv({ cls: "rca-pdf-spacer" });
    this.toolbarButton(bar, "search", "Find in PDF (⌘F)", () => this.openSearch());
    // Ask is the AI's way in, marked as in the reference panel: sparkles and the accent colour.
    if (this.plugin.isEnabled("paperChat")) this.toolbarButton(bar, "sparkles", "Ask this paper", () => {
      if (this.entry) void this.plugin.paperChats.open(this.entry);
    }).addClass("rca-pdf-ask");
    this.toolbarButton(bar, "file-text", "Open the reference note", () => {
      if (this.entry) void this.app.workspace.getLeaf("split").openFile(this.entry.file);
    });
    this.toolbarButton(bar, "folder-open", REVEAL_LABEL, () => {
      if (this.file) revealInSystem(this.app, this.file);
    });

    this.searchBar = root.createDiv({ cls: "rca-pdf-searchbar" });
    this.searchBar.hide();
    this.searchInput = this.searchBar.createEl("input", { type: "search", attr: { placeholder: "Find in PDF", "aria-label": "Find in PDF" } });
    this.searchCount = this.searchBar.createSpan({ cls: "rca-pdf-muted" });
    this.toolbarButton(this.searchBar, "chevron-up", "Previous match (Shift+Enter)", () => this.stepMatch(-1));
    this.toolbarButton(this.searchBar, "chevron-down", "Next match (Enter)", () => this.stepMatch(1));
    this.toolbarButton(this.searchBar, "x", "Close (Esc)", () => this.closeSearch());
    const runSearch = debounce(() => void this.runSearch(this.searchInput.value), 250, true);
    this.searchInput.addEventListener("input", runSearch);
    this.searchInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        // A query still waiting for the debounce runs now; otherwise Enter steps.
        if (normalizeQuery(this.searchInput.value) !== this.search.query) void this.runSearch(this.searchInput.value);
        else this.stepMatch(event.shiftKey ? -1 : 1);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.closeSearch();
      }
    });
    this.scope = new Scope(this.app.scope);
    this.scope.register(["Mod"], "f", () => {
      this.openSearch();
      return false;
    });
    this.scope.register(["Mod"], "g", () => {
      this.stepMatch(1);
      return false;
    });
    this.scope.register(["Mod", "Shift"], "g", () => {
      this.stepMatch(-1);
      return false;
    });
    for (const [key, action] of [["=", () => this.stepZoom(1)], ["+", () => this.stepZoom(1)], ["-", () => this.stepZoom(-1)], ["0", () => this.setZoom(null)]]) {
      this.scope.register(["Mod"], key, () => {
        action();
        return false;
      });
    }

    this.scroller = root.createDiv({ cls: "rca-pdf-scroller" });
    this.popover = root.createDiv({ cls: "rca-pdf-popover" });
    this.popover.hide();

    this.observer = new IntersectionObserver((records) => {
      for (const record of records) {
        const page = this.pages[Number(record.target.dataset.page) - 1];
        if (!page || page.el !== record.target) continue;
        if (record.isIntersecting) void this.renderPage(page);
        else this.releasePage(page);
      }
    }, { root: this.scroller, rootMargin: "1200px 0px" });
    const relayout = debounce(() => {
      if (this.hidden || this.zoom !== null || this.pages.length === 0) return;
      if (Math.abs(this.scroller.clientWidth - (this.laidOutWidth || 0)) > 4) this.layout(this.currentPosition());
    }, 150, true);
    this.resizeObserver = new ResizeObserver(() => {
      // Another tab was brought to the front: this one is display: none until it comes back.
      if (this.scroller.clientWidth === 0 || this.scroller.clientHeight === 0) {
        this.hidden = true;
        return;
      }
      if (this.hidden) {
        this.hidden = false;
        this.restorePosition();
      }
      relayout();
    });
    this.resizeObserver.observe(this.scroller);

    this.registerDomEvent(this.scroller, "scroll", () => {
      if (!this.hidden) {
        this.lastPosition = this.position() ?? this.lastPosition;
        this.app.workspace.requestSaveLayout?.();
        this.updatePageInput();
      }
      if (!this.pending) this.hidePopover();
    });
    // A trackpad pinch arrives as a wheel event with ctrlKey set (so does Ctrl + mouse wheel).
    this.registerDomEvent(this.scroller, "wheel", (event) => {
      if (!event.ctrlKey || this.pages.length === 0) return;
      event.preventDefault();
      const delta = Math.max(-50, Math.min(50, event.deltaY));
      this.applyScale(this.scale() * Math.exp(-delta * 0.01), { x: event.clientX, y: event.clientY });
    }, { passive: false });
    this.redrawPages = debounce(() => {
      for (const page of this.pages) if (page.key !== null) void this.renderPage(page);
    }, 180, true);
    this.registerDomEvent(this.scroller, "mouseup", (event) => window.setTimeout(() => this.onPointerUp(event), 0));
    this.registerDomEvent(root, "keydown", (event) => {
      if (event.key === "Escape") {
        this.hidePopover();
        this.colorMenu?.hide();
      }
    });
    this.registerDomEvent(this.containerEl.ownerDocument, "mousedown", (event) => {
      if (this.colorMenu?.isShown() && !this.colorMenu.contains(event.target) && !this.colorButton.contains(event.target)) this.colorMenu.hide();
    });
    this.registerEvent(this.app.metadataCache.on("changed", (file) => {
      if (this.entry && file === this.entry.file) void this.reloadAnnotations();
    }));
    this.registerEvent(this.app.vault.on("modify", (file) => {
      if (file === this.file) void this.openFile(file, true);
    }));
  }

  async onClose() {
    this.teardown();
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
  }

  toolbarButton(bar, icon, label, onClick) {
    const button = bar.createEl("button", { cls: "clickable-icon", attr: label ? { "aria-label": label } : {} });
    setIcon(button, icon);
    button.onclick = onClick;
    return button;
  }

  // --- loading and layout -------------------------------------------------------------------

  // `initial`: where to open a new file ({ page, offset }, e.g. from a restored workspace).
  async openFile(file, reload = false, initial = null) {
    const token = ++this.loadToken;
    const position = reload ? this.currentPosition() : initial;
    this.lastPosition = position;
    this.file = file;
    this.entry = this.plugin.references.entryForPdf(file);
    this.leaf.updateHeader?.();
    if (this.entry && !reload) this.plugin.setReferenceSelection([this.entry], { source: "reader" });
    this.teardown();
    this.textIndexes = new Map();
    this.search = { ...this.search, matches: [], current: -1, token: this.search.token + 1, done: true };
    this.scroller.empty();
    showBusy(this.scroller.createDiv({ cls: "rca-pdf-message" }), "Loading…");
    try {
      this.pdfjs ??= await loadPdfJs();
      const data = new Uint8Array(await this.app.vault.readBinary(file));
      const doc = await this.pdfjs.getDocument({ data, ...pdfResources() }).promise;
      if (token !== this.loadToken) {
        void doc.destroy();
        return;
      }
      this.doc = doc;
      this.pageLabels = await doc.getPageLabels().catch(() => null);
      const pages = [];
      for (let number = 1; number <= doc.numPages; number += 1) {
        const page = await doc.getPage(number);
        if (token !== this.loadToken) return;
        const { width, height } = page.getViewport({ scale: 1 });
        pages.push({ number, page, width, height, el: null, key: null });
      }
      this.pages = pages;
      await this.reloadAnnotations(false);
      this.layout(position);
      if (this.search.query) void this.runSearch(this.search.query, { reveal: false });
    } catch (error) {
      if (token !== this.loadToken) return;
      console.error("Read Cite + Agents: could not open the PDF", error);
      this.scroller.empty();
      this.scroller.createDiv({ cls: "rca-pdf-message", text: `Could not open this PDF: ${error.message || error}` });
    }
  }

  teardown() {
    this.observer?.disconnect();
    for (const page of this.pages) this.releasePage(page);
    this.pages = [];
    if (this.doc) void this.doc.destroy();
    this.doc = null;
    this.hidePopover();
  }

  scale() {
    if (this.zoom !== null) return this.zoom;
    const widest = Math.max(...this.pages.map((page) => page.width), 1);
    // Hidden (0 wide): the width last laid out at, not a zero one.
    const width = this.scroller.clientWidth || this.laidOutWidth || 0;
    return Math.min(4, Math.max(0.3, (width - SIDE_PADDING * 2) / widest));
  }

  layout(position = null) {
    const scale = this.scale();
    this.laidOutWidth = this.scroller.clientWidth || this.laidOutWidth;
    this.observer.disconnect();
    for (const page of this.pages) this.releasePage(page);
    this.scroller.empty();
    if (!this.entry) {
      this.scroller.createDiv({ cls: "rca-pdf-banner", text: "This PDF isn't attached to a reference, so highlights can't be saved. Attach it from the literature library." });
    }
    for (const page of this.pages) {
      const el = this.scroller.createDiv({ cls: "rca-pdf-page" });
      el.dataset.page = String(page.number);
      el.setCssStyles({ width: `${page.width * scale}px`, height: `${page.height * scale}px` });
      el.setCssProps({ "--total-scale-factor": String(scale) });
      page.el = el;
      page.key = null;
      this.observer.observe(el);
    }
    this.pageCountEl.setText(`/ ${this.pages.length}`);
    this.zoomLabel.setText(this.zoom === null ? `${Math.round(scale * 100)}% · fit` : `${Math.round(scale * 100)}%`);
    this.scrollToPosition(position);
    // Laid out while hidden (at a zero width): measuring now would lose the place, so keep it.
    this.lastPosition = this.hidden ? position : this.position();
    this.updatePageInput();
    if (this.target) this.goTo(this.target);
  }

  pageBoxes() {
    return this.pages.filter((page) => page.el).map((page) => ({ number: page.number, top: page.el.offsetTop, height: page.el.offsetHeight }));
  }

  // Where the reader is scrolled to, as a page and a fraction of it (kept across zoom and reload).
  position() {
    return positionAt(this.pageBoxes(), this.scroller.scrollTop);
  }

  // The position to keep: measured while the tab is shown, the last one seen while it is hidden.
  currentPosition() {
    return this.hidden ? this.lastPosition : this.position() ?? this.lastPosition;
  }

  scrollToPosition(position) {
    const top = scrollTopFor(this.pageBoxes(), position);
    if (top !== null) this.scroller.scrollTop = top;
  }

  // The tab is shown again: lay the pages out anew if the width changed meanwhile (fit width),
  // otherwise go back to where the reader was, or to a page or highlight asked for while hidden.
  restorePosition() {
    if (this.pages.length === 0 || !this.pages[0].el) return;
    if (this.zoom === null && Math.abs(this.scroller.clientWidth - (this.laidOutWidth || 0)) > 4) {
      this.layout(this.lastPosition);
      return;
    }
    if (this.target) this.goTo(this.target);
    else this.scrollToPosition(this.lastPosition);
    this.updatePageInput();
  }

  async renderPage(page) {
    const scale = this.scale();
    const key = String(scale);
    if (page.key === key) return;
    // On a redraw after zooming, the old (stretched) picture stays underneath until the new one is drawn.
    const stale = page.el.querySelector("canvas");
    this.releasePage(page);
    page.key = key;
    const el = page.el;
    if (stale) el.appendChild(stale);
    const viewport = page.page.getViewport({ scale });
    const ratio = window.devicePixelRatio || 1;
    const canvas = el.createEl("canvas");
    canvas.width = Math.floor(viewport.width * ratio);
    canvas.height = Math.floor(viewport.height * ratio);
    page.hl = el.createDiv({ cls: "rca-pdf-highlights" });
    page.found = el.createDiv({ cls: "rca-pdf-found" });
    const textDiv = el.createDiv({ cls: "textLayer" });
    this.renderHighlights(page);
    page.task = page.page.render({
      canvasContext: canvas.getContext("2d"),
      viewport,
      transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
      annotationMode: this.pdfjs.AnnotationMode.ENABLE
    });
    try {
      await page.task.promise;
    } catch (error) {
      if (error?.name !== "RenderingCancelledException") console.error("Read Cite + Agents: page render failed", error);
      return;
    } finally {
      if (page.key === key) stale?.remove();
    }
    if (page.key !== key) return;
    try {
      const textContent = await page.page.getTextContent();
      if (page.key !== key) return;
      // Lay the text layer out in the PDF's own embedded fonts (loaded by pdf.js when it drew the
      // page, under their internal names), so each letter sits where it is drawn and selections
      // match the words. The generic family stays as the fallback for fonts that weren't loaded.
      for (const [name, style] of Object.entries(textContent.styles || {})) {
        if (/^g_/.test(name) && style.fontFamily && !style.fontFamily.includes(name)) style.fontFamily = `"${name}", ${style.fontFamily}`;
      }
      page.textLayer = new this.pdfjs.TextLayer({ textContentSource: textContent, container: textDiv, viewport });
      await page.textLayer.render();
    } catch (error) {
      if (page.key === key) console.error("Read Cite + Agents: text layer failed", error);
      return;
    }
    if (page.key !== key) return;
    this.renderMatches(page);
    if (this.search.revealPending && this.search.matches[this.search.current]?.page === page.number) this.revealMatch();
  }

  releasePage(page) {
    page.task?.cancel();
    page.textLayer?.cancel?.();
    page.task = null;
    page.textLayer = null;
    page.hl = null;
    page.found = null;
    page.key = null;
    page.el?.empty();
  }

  // --- highlights ---------------------------------------------------------------------------

  async reloadAnnotations(render = true) {
    this.annotations = this.entry ? await this.plugin.references.annotations(this.entry) : [];
    if (render) for (const page of this.pages) this.renderHighlights(page);
  }

  renderHighlights(page) {
    if (!page.hl) return;
    page.hl.empty();
    for (const annotation of this.annotations) {
      const hex = annotationColor(annotation.color)?.hex || "#9e9e9e";
      annotation.rects.filter((rect) => rect.page === page.number).forEach((rect, index) => {
        const box = page.hl.createDiv({ cls: `rca-pdf-hl${annotation.style === "underline" ? " is-underline" : ""}` });
        box.setCssStyles({ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` });
        box.setCssProps({ "--hl": hex });
        if (annotation.id === this.flashId) box.addClass("is-flash");
        if (annotation.kind === "comment" && index === 0) box.addClass("has-comment");
      });
    }
  }

  onPointerUp(event) {
    const selection = this.contentEl.win?.getSelection?.() || window.getSelection();
    if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
      this.onSelection(selection, { snap: !event.altKey });
      return;
    }
    this.pending = null;
    const pageEl = event.target instanceof Element ? event.target.closest(".rca-pdf-page") : null;
    const page = pageEl ? this.pages[Number(pageEl.dataset.page) - 1] : null;
    if (!page) {
      this.hidePopover();
      return;
    }
    const box = pageEl.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    const pad = 0.003;
    const hit = this.annotations.find((annotation) => annotation.rects.some((rect) => rect.page === page.number
      && x >= rect.x - pad && x <= rect.x + rect.w + pad && y >= rect.y - pad && y <= rect.y + rect.h + pad));
    if (hit) this.showAnnotationPopover(hit, event.clientX, event.clientY);
    else this.hidePopover();
  }

  // `snap`: a selection that starts or ends inside a word takes in the whole word (hold Alt/Option
  // while selecting to keep the exact selection).
  onSelection(selection, { snap = true } = {}) {
    const range = selection.getRangeAt(0);
    if (!this.scroller.contains(range.commonAncestorContainer)) return;
    if (snap && this.snapRange(range)) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    const quote = normalizeQuote(selection.toString());
    const rects = this.rangeRects(range);
    if (!quote || rects.length === 0) return;
    if (!this.entry) {
      new Notice("Attach this PDF to a reference to save highlights.");
      return;
    }
    this.pending = { quote, rects };
    if (this.tool !== "select") {
      void this.createAnnotation(this.lastColor, "", this.tool);
      return;
    }
    const clientRects = Array.from(range.getClientRects()).filter((rect) => rect.width > 1 && rect.height > 1);
    const anchor = clientRects[clientRects.length - 1] || range.getBoundingClientRect();
    this.showSelectionPopover(anchor);
  }

  // Moves the range's ends to word edges (within their text nodes); true when it changed.
  snapRange(range) {
    let changed = false;
    if (range.startContainer.nodeType === Node.TEXT_NODE) {
      const offset = snapToWord(range.startContainer.data, range.startOffset, -1);
      if (offset !== range.startOffset) {
        range.setStart(range.startContainer, offset);
        changed = true;
      }
    }
    if (range.endContainer.nodeType === Node.TEXT_NODE) {
      const offset = snapToWord(range.endContainer.data, range.endOffset, 1);
      if (offset !== range.endOffset) {
        range.setEnd(range.endContainer, offset);
        changed = true;
      }
    }
    return changed;
  }

  // Client rectangles of a selection → page-relative fractions, one per line.
  rangeRects(range) {
    const boxes = this.pages.filter((page) => page.key).map((page) => ({ page, box: page.el.getBoundingClientRect() }));
    const rects = [];
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width < 1 || rect.height < 1) continue;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const hit = boxes.find(({ box }) => cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom);
      // Skip what isn't a line of text (pdf.js's end-of-content filler spans the whole page).
      if (!hit || rect.height > hit.box.height * 0.08) continue;
      const { box } = hit;
      rects.push({
        page: hit.page.number,
        x: Math.max(0, (rect.left - box.left) / box.width),
        y: Math.max(0, (rect.top - box.top) / box.height),
        w: Math.min(1, rect.width / box.width),
        h: Math.min(1, rect.height / box.height)
      });
    }
    return mergeRects(rects);
  }

  showSelectionPopover(anchor) {
    const popover = this.popover;
    popover.empty();
    popover.addClass("is-selection");
    popover.setCssProps({ "--pen": annotationColor(this.lastColor)?.hex || "#ffd000" });
    for (const [style, icon, label] of [["highlight", "highlighter", "Highlight"], ["underline", "underline", "Underline"]]) {
      const button = popover.createEl("button", { cls: "clickable-icon rca-pdf-pen", attr: { "aria-label": label } });
      setIcon(button, icon);
      button.onclick = () => void this.createAnnotation(this.lastColor, "", style);
    }
    popover.createDiv({ cls: "rca-pdf-popover-sep" });
    const comment = popover.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Highlight and comment" } });
    setIcon(comment, "message-square-plus");
    comment.onclick = () => void this.createWithComment();
    if (this.plugin.isEnabled("paperChat")) {
      const ask = popover.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Ask about this passage" } });
      setIcon(ask, "message-circle-question");
      ask.onclick = () => {
        const quote = this.pending?.quote;
        const page = this.pending?.rects[0]?.page ?? null;
        this.pending = null;
        this.hidePopover();
        if (quote) void this.plugin.paperChats.open(this.entry, { quote, page });
      };
    }
    this.placePopover(anchor.left, anchor.bottom + 6);
  }

  async createWithComment() {
    const pending = this.pending;
    if (!pending) return;
    this.hidePopover();
    const modal = new AnnotationCommentModal(this.app, {
      quote: pending.quote,
      color: this.lastColor,
      style: this.lastStyle,
      pageLabel: this.pageLabel(pending.rects[0].page),
      title: "Highlight and comment",
      cancelLabel: "Cancel"
    });
    modal.open();
    const answer = await modal.result;
    if (!answer) return;
    this.pending = pending;
    await this.createAnnotation(answer.color || this.lastColor, answer.comment, answer.style);
  }

  // --- marking tools (toolbar) ----------------------------------------------------------------

  renderMarkTools(el) {
    this.toolButtons = {};
    for (const [tool, icon, label] of [
      ["select", "mouse-pointer-2", "Select text"],
      ["highlight", "highlighter", "Highlight: selecting text highlights it"],
      ["underline", "underline", "Underline: selecting text underlines it"]
    ]) {
      const button = el.createEl("button", { cls: "clickable-icon rca-pdf-tool", attr: { "aria-label": label } });
      setIcon(button, icon);
      button.onclick = () => this.setTool(this.tool === tool ? "select" : tool);
      this.toolButtons[tool] = button;
    }
    this.colorButton = el.createEl("button", { cls: "clickable-icon rca-pdf-color-button", attr: { "aria-label": "Colour" } });
    this.colorButton.createSpan({ cls: "rca-pdf-color-dot" });
    setIcon(this.colorButton.createSpan({ cls: "rca-pdf-color-chevron" }), "chevron-down");
    this.colorButton.onclick = () => this.toggleColorMenu();
    this.colorMenu = el.createDiv({ cls: "rca-pdf-color-menu" });
    this.colorMenu.hide();
    this.updateMarkTools();
  }

  setTool(tool) {
    this.tool = tool;
    if (tool !== "select") this.rememberPen(this.lastColor, tool);
    this.hidePopover();
    this.updateMarkTools();
  }

  // Reflects the tool and colour in the toolbar, and tints the text selection while marking.
  updateMarkTools() {
    if (!this.toolButtons) return;
    const hex = annotationColor(this.lastColor)?.hex || "#ffd000";
    for (const [tool, button] of Object.entries(this.toolButtons)) button.toggleClass("is-active", this.tool === tool);
    this.colorButton.setCssProps({ "--pen": hex });
    this.contentEl.setCssProps({ "--pen": hex });
    this.contentEl.toggleClass("is-marking", this.tool !== "select");
  }

  toggleColorMenu() {
    const menu = this.colorMenu;
    if (menu.isShown()) {
      menu.hide();
      return;
    }
    menu.empty();
    const row = menu.createDiv({ cls: "rca-pdf-popover-row" });
    for (const color of ANNOTATION_COLORS) {
      const swatch = row.createEl("button", { cls: `rca-pdf-swatch${color.id === this.lastColor ? " is-active" : ""}`, attr: { "aria-label": color.label } });
      swatch.setCssProps({ "--swatch": color.hex });
      swatch.onclick = () => {
        this.rememberPen(color.id, this.lastStyle);
        menu.hide();
      };
    }
    const customize = menu.createEl("button", { cls: "rca-pdf-color-customize", text: "Customize colours…" });
    customize.onclick = () => {
      menu.hide();
      this.app.setting?.open();
      this.app.setting?.openTabById(this.plugin.manifest.id);
    };
    menu.show();
  }

  // The pen follows the last mark made or changed, and is kept for the next session.
  rememberPen(color, style) {
    this.lastColor = color;
    this.lastStyle = style === "underline" ? "underline" : "highlight";
    this.updateMarkTools();
    const { settings } = this.plugin;
    if (settings.readerPenColor === this.lastColor && settings.readerPenStyle === this.lastStyle) return;
    settings.readerPenColor = this.lastColor;
    settings.readerPenStyle = this.lastStyle;
    void this.plugin.saveSettings();
  }

  async createAnnotation(color, comment, style = this.lastStyle) {
    const pending = this.pending;
    this.pending = null;
    this.hidePopover();
    (this.contentEl.win?.getSelection?.() || window.getSelection())?.removeAllRanges();
    if (!pending || !this.entry) return;
    try {
      await this.plugin.references.addAnnotation(this.entry, {
        color,
        style,
        rects: pending.rects,
        quote: pending.quote,
        pageLabel: this.pageLabel(pending.rects[0].page),
        comment
      });
      this.rememberPen(color || this.lastColor, style);
      await this.reloadAnnotations();
    } catch (error) {
      new Notice(`Could not save the highlight: ${error.message}`, 8000);
    }
  }

  showAnnotationPopover(annotation, x, y) {
    const popover = this.popover;
    popover.empty();
    popover.removeClass("is-selection");
    const colors = popover.createDiv({ cls: "rca-pdf-popover-row" });
    for (const color of ANNOTATION_COLORS) {
      const swatch = colors.createEl("button", { cls: `rca-pdf-swatch${annotation.color === color.id ? " is-active" : ""}`, attr: { "aria-label": color.label } });
      swatch.setCssProps({ "--swatch": color.hex });
      swatch.onclick = () => void this.changeAnnotation(annotation, { color: color.id });
    }
    colors.createDiv({ cls: "rca-pdf-popover-sep" });
    const underlined = annotation.style === "underline";
    const restyle = colors.createEl("button", { cls: `clickable-icon${underlined ? " is-active" : ""}`, attr: { "aria-label": underlined ? "Switch to highlight" : "Switch to underline" } });
    setIcon(restyle, underlined ? "highlighter" : "underline");
    restyle.onclick = () => void this.changeAnnotation(annotation, { style: underlined ? "highlight" : "underline" });
    const edit = colors.createEl("button", { cls: "clickable-icon", attr: { "aria-label": annotation.comment ? "Edit comment" : "Add comment" } });
    setIcon(edit, annotation.comment ? "message-square-text" : "message-square-plus");
    edit.onclick = () => void this.editComment(annotation);
    // Ask about the highlighted passage, as for a fresh selection.
    if (this.plugin.isEnabled("paperChat") && annotation.quote) {
      const ask = colors.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Ask about this passage" } });
      setIcon(ask, "message-circle-question");
      ask.onclick = () => {
        this.hidePopover();
        void this.plugin.paperChats.open(this.entry, { quote: annotation.quote, page: annotation.page });
      };
    }
    const note = colors.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Show in note" } });
    setIcon(note, "file-text");
    note.onclick = () => {
      this.hidePopover();
      void this.app.workspace.openLinkText(`${this.entry.file.path}#^${annotation.id}`, "", "split");
    };
    const remove = colors.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Delete highlight" } });
    setIcon(remove, "trash-2");
    remove.onclick = () => void this.removeAnnotation(annotation);
    // The comment as in the reference panel's annotation cards: a line icon, then the text.
    if (annotation.comment) {
      const comment = popover.createDiv({ cls: "rca-pdf-popover-comment" });
      setIcon(comment.createSpan({ cls: "rca-annotation-comment-icon" }), "message-square-text");
      comment.createSpan({ text: annotation.comment });
    }
    this.placePopover(x, y + 10);
  }

  async changeAnnotation(annotation, changes) {
    this.hidePopover();
    try {
      await this.plugin.references.updateAnnotation(this.entry, annotation.id, changes);
      this.rememberPen(changes.color || this.lastColor, changes.style || this.lastStyle);
      await this.reloadAnnotations();
    } catch (error) {
      new Notice(`Could not update the highlight: ${error.message}`);
    }
  }

  async editComment(annotation) {
    this.hidePopover();
    const modal = new AnnotationCommentModal(this.app, {
      quote: annotation.quote,
      comment: annotation.comment,
      color: annotation.color,
      style: annotation.style,
      pageLabel: annotation.pageLabel,
      title: annotation.comment ? "Edit comment" : "Add a comment",
      cancelLabel: "Cancel"
    });
    modal.open();
    const answer = await modal.result;
    if (answer) await this.changeAnnotation(annotation, answer);
  }

  async removeAnnotation(annotation) {
    this.hidePopover();
    if (annotation.comment) {
      const confirmed = await new ConfirmModal(this.app, {
        title: "Delete this highlight and its comment?",
        message: `💬 ${annotation.comment.slice(0, 160)}${annotation.comment.length > 160 ? "…" : ""}`,
        confirmText: "Delete",
        warning: true
      }).openAndWait();
      if (!confirmed) return;
    }
    try {
      await this.plugin.references.deleteAnnotation(this.entry, annotation.id);
      await this.reloadAnnotations();
    } catch (error) {
      new Notice(`Could not delete the highlight: ${error.message}`);
    }
  }

  placePopover(clientX, clientY) {
    const popover = this.popover;
    popover.show();
    const box = this.contentEl.getBoundingClientRect();
    const width = popover.offsetWidth;
    const height = popover.offsetHeight;
    let left = clientX - box.left;
    let top = clientY - box.top;
    left = Math.max(8, Math.min(left, box.width - width - 8));
    if (top + height > box.height - 8) top = Math.max(8, top - height - 40);
    popover.setCssStyles({ left: `${left}px`, top: `${top}px` });
  }

  hidePopover() {
    this.popover?.hide();
  }

  // --- find ---------------------------------------------------------------------------------

  openSearch() {
    this.searchBar.show();
    // Selected text in the PDF becomes the query, as in other readers.
    const selection = this.contentEl.win?.getSelection?.() || window.getSelection();
    const selected = selection?.anchorNode && this.scroller.contains(selection.anchorNode) ? selection.toString().replace(/\s+/g, " ").trim() : "";
    if (selected && selected.length <= 200) {
      this.searchInput.value = selected;
      void this.runSearch(selected);
    }
    this.searchInput.focus();
    this.searchInput.select();
  }

  closeSearch() {
    this.searchBar.hide();
    this.search = { query: "", matches: [], current: -1, token: this.search.token + 1, done: true };
    for (const page of this.pages) this.renderMatches(page);
    this.scroller.focus?.();
  }

  async pageText(page) {
    let index = this.textIndexes.get(page.number);
    if (!index) {
      const content = await page.page.getTextContent();
      index = buildPageIndex(content.items.filter((item) => item.str !== undefined));
      this.textIndexes.set(page.number, index);
    }
    return index;
  }

  // Searches page by page, showing matches as they are found, and jumps to the first match from
  // the page being read on (wrapping to the start).
  async runSearch(rawQuery, { reveal = true } = {}) {
    const query = normalizeQuery(rawQuery);
    const token = this.search.token + 1;
    const pages = this.pages;
    this.search = { query, matches: [], current: -1, token, done: !query };
    for (const page of pages) this.renderMatches(page);
    this.updateSearchCount();
    if (!query) return;
    const from = Number(this.pageInput.value) || 1;
    for (const page of pages) {
      let found;
      try {
        found = findInPage(await this.pageText(page), query);
      } catch (error) {
        console.error(`Read Cite + Agents: could not read the text of page ${page.number}`, error);
        continue;
      }
      if (token !== this.search.token) return;
      if (found.length === 0) continue;
      this.search.matches.push(...found.map((match) => ({ ...match, page: page.number, rects: null })));
      this.renderMatches(page);
      if (reveal && this.search.current === -1 && page.number >= from) {
        this.search.current = this.search.matches.length - found.length;
        this.revealMatch();
      }
      this.updateSearchCount();
    }
    this.search.done = true;
    if (reveal && this.search.current === -1 && this.search.matches.length > 0) {
      this.search.current = 0;
      this.revealMatch();
    }
    this.updateSearchCount();
  }

  updateSearchCount() {
    const { query, matches, current, done } = this.search;
    // The ring turns while the pages are still being searched.
    const text = !query ? "" : matches.length === 0 ? (done ? "No matches" : "Searching…") : `${current + 1 || "–"} / ${matches.length}`;
    if (query && !done) showBusy(this.searchCount, text);
    else showDone(this.searchCount, text);
    this.searchBar.toggleClass("is-empty", Boolean(query) && done && matches.length === 0);
  }

  stepMatch(direction) {
    const { matches } = this.search;
    if (matches.length === 0) return;
    this.search.current = (this.search.current + direction + matches.length) % matches.length;
    this.revealMatch();
    this.updateSearchCount();
  }

  // Scrolls the current match to a third of the way down. A page that isn't drawn yet is scrolled
  // to first; the match is centred once its text layer exists.
  revealMatch() {
    const match = this.search.matches[this.search.current];
    const page = match ? this.pages[match.page - 1] : null;
    if (!page?.el) return;
    for (const other of this.pages) if (other.found) this.renderMatches(other);
    const rect = match.rects?.[0];
    // Rects are measured once the page's text layer exists; until then go to the page.
    this.search.revealPending = match.rects === null;
    this.scroller.scrollTop = rect
      ? page.el.offsetTop + rect.y * page.el.offsetHeight - this.scroller.clientHeight / 3
      : page.el.offsetTop - 8;
  }

  renderMatches(page) {
    if (!page.found) return;
    page.found.empty();
    if (!page.textLayer) return;
    const current = this.search.matches[this.search.current];
    for (const match of this.search.matches) {
      if (match.page !== page.number) continue;
      match.rects ??= this.matchRects(page, match);
      for (const rect of match.rects) {
        const box = page.found.createDiv({ cls: `rca-pdf-found-hit${match === current ? " is-current" : ""}${match.cited ? " is-cited" : ""}` });
        // A cited passage is shown for a moment (the animation), then cleared.
        if (match.cited) box.addEventListener("animationend", () => this.clearCitedMatch(match), { once: true });
        box.setCssStyles({ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` });
      }
    }
  }

  // The match's text in the text layer → page-relative fractions, one per line.
  matchRects(page, match) {
    const divs = page.textLayer.textDivs || [];
    const startNode = divs[match.start.item]?.firstChild;
    const endNode = divs[match.end.item]?.firstChild;
    if (!startNode || !endNode) return [];
    const range = page.el.ownerDocument.createRange();
    range.setStart(startNode, Math.min(match.start.offset, startNode.length));
    range.setEnd(endNode, Math.min(match.end.offset, endNode.length));
    const box = page.el.getBoundingClientRect();
    const rects = Array.from(range.getClientRects())
      .filter((rect) => rect.width >= 1 && rect.height >= 1 && rect.height < box.height * 0.08)
      .map((rect) => ({
        page: page.number,
        x: Math.max(0, (rect.left - box.left) / box.width),
        y: Math.max(0, (rect.top - box.top) / box.height),
        w: Math.min(1, rect.width / box.width),
        h: Math.min(1, rect.height / box.height)
      }));
    return mergeRects(rects);
  }

  // --- navigation ---------------------------------------------------------------------------

  pageLabel(number) {
    return this.pageLabels?.[number - 1] || String(number);
  }

  goTo(target) {
    if (this.pages.length === 0 || !this.pages[0].el || this.hidden) {
      this.target = target;
      return;
    }
    this.target = null;
    if (target.annotation) {
      const annotation = this.annotations.find((candidate) => candidate.id === target.annotation);
      const rect = annotation?.rects[0];
      const page = rect ? this.pages[rect.page - 1] : null;
      if (!page) {
        new Notice("That highlight is no longer in the note.");
        return;
      }
      this.scroller.scrollTop = page.el.offsetTop + rect.y * page.el.offsetHeight - this.scroller.clientHeight / 3;
      this.flashId = annotation.id;
      this.renderHighlights(page);
      window.setTimeout(() => {
        this.flashId = null;
        this.renderHighlights(page);
      }, 1600);
      return;
    }
    if (!target.page) {
      void this.revealQuote(null, target.quote);
      return;
    }
    const page = this.pages[Math.min(Math.max(target.page, 1), this.pages.length) - 1];
    this.scroller.scrollTop = page.el.offsetTop - 8;
    if (target.quote) void this.revealQuote(page.number, target.quote);
  }

  // The cited passage's highlight has played: clear it, unless a search has replaced it since.
  clearCitedMatch(match) {
    if (!this.search.matches.includes(match)) return;
    this.search = { ...this.search, matches: [], current: -1 };
    const page = this.pages[match.page - 1];
    if (page) this.renderMatches(page);
  }

  // A research answer's citation: highlights the quoted passage for a moment and scrolls to it.
  // The page cited first, then the pages either side (the converted text's page markers can be
  // one off), or every page for a citation without one. Without a match the reader stays put.
  async revealQuote(number, quote) {
    const token = this.search.token + 1;
    this.search = { query: "", matches: [], current: -1, token, done: true };
    for (const page of this.pages) this.renderMatches(page);
    const candidates = number ? [number, number + 1, number - 1] : this.pages.map((page) => page.number);
    for (const candidate of candidates) {
      const page = this.pages[candidate - 1];
      if (!page) continue;
      let match;
      try {
        match = findQuote(await this.pageText(page), quote);
      } catch (error) {
        console.error(`Read Cite + Agents: could not read the text of page ${candidate}`, error);
        continue;
      }
      if (token !== this.search.token) return;
      if (!match) continue;
      const cited = { ...match, page: candidate, rects: null, cited: true };
      this.search.matches = [cited];
      this.search.current = 0;
      this.revealMatch();
      // Also cleared after a while when the animation doesn't run (reduced motion).
      window.setTimeout(() => this.clearCitedMatch(cited), 8000);
      return;
    }
    new Notice(number ? "Couldn't find the quoted passage on this page." : "Couldn't find the quoted passage in this PDF.");
  }

  updatePageInput() {
    if (!this.pageInput || this.pageInput.ownerDocument.activeElement === this.pageInput) return;
    const middle = this.scroller.scrollTop + this.scroller.clientHeight / 3;
    let current = this.pages[0];
    for (const page of this.pages) {
      if (page.el && page.el.offsetTop <= middle) current = page;
      else break;
    }
    this.pageInput.value = current ? String(current.number) : "";
  }

  stepZoom(direction) {
    const current = this.scale();
    const next = direction > 0
      ? ZOOM_STEPS.find((step) => step > current + 0.01) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]
      : [...ZOOM_STEPS].reverse().find((step) => step < current - 0.01) ?? ZOOM_STEPS[0];
    this.setZoom(next);
  }

  setZoom(zoom) {
    if (this.pages.length === 0) return;
    const box = this.scroller.getBoundingClientRect();
    this.applyScale(zoom, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
  }

  // Resizes the pages in place (null = fit width), keeping the point under `anchor` (client
  // coordinates) where it is; the pages are redrawn at the new size once zooming pauses.
  applyScale(zoom, anchor) {
    if (this.pages.length === 0 || !this.pages[0].el || this.hidden) return;
    const before = this.scale();
    this.zoom = zoom === null ? null : Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    const scale = this.scale();
    if (Math.abs(scale - before) < 0.001) return;
    const box = this.scroller.getBoundingClientRect();
    const x = anchor.x - box.left;
    const y = anchor.y - box.top;
    const under = this.pages.find((page) => page.el.offsetTop + page.el.offsetHeight > this.scroller.scrollTop + y) || this.pages[this.pages.length - 1];
    const fy = (this.scroller.scrollTop + y - under.el.offsetTop) / under.el.offsetHeight;
    const fx = (this.scroller.scrollLeft + x - under.el.offsetLeft) / under.el.offsetWidth;
    for (const page of this.pages) {
      page.el.setCssStyles({ width: `${page.width * scale}px`, height: `${page.height * scale}px` });
      page.el.setCssProps({ "--total-scale-factor": String(scale) });
    }
    this.laidOutWidth = this.scroller.clientWidth;
    this.scroller.scrollTop = under.el.offsetTop + fy * under.el.offsetHeight - y;
    this.scroller.scrollLeft = under.el.offsetLeft + fx * under.el.offsetWidth - x;
    this.zoomLabel.setText(this.zoom === null ? `${Math.round(scale * 100)}% · fit` : `${Math.round(scale * 100)}%`);
    this.hidePopover();
    this.redrawPages();
  }
}
