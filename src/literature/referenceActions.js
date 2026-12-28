import { Menu, MenuItem, Notice, SuggestModal, prepareFuzzySearch, setIcon } from "obsidian";
import { ConfirmModal, TextPromptModal } from "../ui/prompts.js";
import { copyTextToClipboard } from "../util.js";
import { AnnotationCommentModal } from "./annotationModal.js";
import { attachmentKind } from "./attachments.js";
import { filterLiteratureEntries, formatCreatorsShort } from "./entries.js";
import { ItemEditorModal } from "./itemEditor.js";
import { referenceAi } from "./referenceAiEnv.js";
import { chapterFromBook } from "./itemTypes.js";
import { ABSTRACT_HEADING, readSection } from "./itemNote.js";
import { TitleCaseModal } from "./titleCaseModal.js";
import { hasProfile } from "./searchProfile.js";

// What can be done to references, shared by the library and the reference panel: open, edit,
// attach PDFs, collections, copy citekeys, trash, annotations, and the right-click menu. Views
// don't update themselves after these: they follow the vault and metadata-cache events.
export class ReferenceActions {
  constructor(plugin) {
    this.plugin = plugin;
  }

  get app() {
    return this.plugin.app;
  }

  get references() {
    return this.plugin.references;
  }

  get store() {
    return this.plugin.collections;
  }

  async openNote(entry, inNewLeaf = false) {
    await this.app.workspace.getLeaf(inNewLeaf ? "split" : "tab").openFile(entry.file);
  }

  async openFulltext(entry, inNewLeaf = false) {
    if (entry.fulltext) await this.app.workspace.getLeaf(inNewLeaf ? "split" : "tab").openFile(entry.fulltext);
  }

  async editReference(entry) {
    const frontmatter = this.app.metadataCache.getFileCache(entry.file)?.frontmatter || {};
    const abstract = readSection(await this.app.vault.cachedRead(entry.file), ABSTRACT_HEADING);
    new ItemEditorModal(this.app, {
      mode: "edit",
      email: this.plugin.settings.contactEmail,
      ai: referenceAi(this.plugin),
      keep: this.plugin.titleKeepSet(),
      onLearn: (words) => this.plugin.learnKeepCapitalized(words),
      data: { ...frontmatter },
      abstract,
      onSubmit: async ({ data, fields, abstract: newAbstract }) => {
        await this.references.updateItem(entry.file, data, fields, newAbstract);
        new Notice(`Saved ${entry.citekey}.`);
      }
    }).open();
  }

  // A new chapter with the book's title, editors, publisher… already filled in, in the book's
  // collections. The chapter is a reference of its own afterwards: editing the book doesn't change it.
  newChapterInBook(entry) {
    const book = this.app.metadataCache.getFileCache(entry.file)?.frontmatter || {};
    new ItemEditorModal(this.app, {
      mode: "create",
      email: this.plugin.settings.contactEmail,
      ai: referenceAi(this.plugin),
      takenCitekeys: this.references.takenCitekeys(),
      data: chapterFromBook(book),
      onSubmit: async ({ data, abstract }) => {
        await this.references.createItem(data, { abstract, collections: entry.collections });
        new Notice(`Created ${data.citekey}, a chapter in ${entry.title}.`);
      }
    }).open();
  }

  async copyCitekeys(entries) {
    const text = entries.map((entry) => `[@${entry.citekey}]`).join(" ");
    await copyTextToClipboard(text);
    new Notice(`Copied ${text}`);
  }

  // → true when the references were moved to trash.
  async trashEntries(entries) {
    const withPdfs = entries.filter((entry) => entry.pdf).length;
    const modal = new ConfirmModal(this.app, {
      title: entries.length > 1 ? `Move ${entries.length} references to trash?` : `Move “${entries[0].title}” to trash?`,
      message: "Their notes go to Obsidian's trash (recoverable). Word documents that cite them will show them as missing.",
      confirmText: "Move to trash",
      warning: true,
      checkbox: withPdfs ? { label: ` Also move their PDF${withPdfs > 1 ? "s" : ""} and Markdown to trash (${withPdfs})`, checked: false } : null
    });
    if (!await modal.openAndWait()) return false;
    for (const entry of entries) await this.references.trashItem(entry, { withPdf: modal.checked });
    new Notice(`Moved ${entries.length} reference(s) to trash.`);
    return true;
  }

  // --- PDFs ---------------------------------------------------------------------------------

  async attachFromPicker(entry) {
    const picked = await pickFile();
    if (picked) await this.attachFiles(entry, [picked]);
  }

  // Files from outside the vault ({ name, data }): a PDF becomes the reference's PDF, a Word
  // document an attachment. A Word document of a reference without a PDF or full text is converted
  // right away, as its full text.
  async attachFiles(entry, files) {
    const old = files.filter((file) => attachmentKind(file.name) === "old-word");
    if (old.length > 0) new Notice(`${old.map((file) => file.name).join(", ")}: old Word format (.doc). Open it in Word, save it as .docx, then attach that.`, 10000);
    const others = files.filter((file) => !attachmentKind(file.name));
    if (others.length > 0) new Notice(`Only PDF and Word (.docx) files can be attached: ${others.map((file) => file.name).join(", ")}`, 8000);
    const pdf = files.find((file) => attachmentKind(file.name) === "pdf");
    if (pdf) await this.attachPdf(entry, { data: pdf.data }, pdf.name);
    const words = files.filter((file) => attachmentKind(file.name) === "word");
    for (const word of words) {
      try {
        await this.references.attachFile(entry, word);
        new Notice(`Attached ${word.name} to ${entry.citekey}.`);
      } catch (error) {
        new Notice(error.message || String(error), 8000);
      }
    }
    if (words.length > 0 && !pdf) {
      // Wait for the metadata cache to see the new attachment before converting.
      window.setTimeout(() => {
        const fresh = this.references.entryByCitekey(entry.citekey);
        if (fresh && !fresh.pdf && (!fresh.fulltext || fresh.fulltextOutdated)) this.plugin.fulltext.enqueue([fresh], { auto: true });
      }, 800);
    }
  }

  // Opens an attachment in its own application (Word for .docx).
  openAttachment(file) {
    const opener = this.app.openWithDefaultApp;
    if (typeof opener === "function") void opener.call(this.app, file.path);
    else void window.require?.("electron")?.shell?.openPath(this.app.vault.adapter.getFullPath(file.path));
  }

  async removeAttachment(entry, file) {
    const confirmed = await new ConfirmModal(this.app, {
      title: `Remove ${file.name}?`,
      message: `It moves to Obsidian's trash (recoverable)${entry.supplements.has(file.path) || entry.fulltextSource === file ? ", with the Markdown made from it" : ""}.`,
      confirmText: "Remove",
      warning: true
    }).openAndWait();
    if (confirmed) await this.references.removeAttachment(entry, file);
  }

  // → true when the PDF was attached.
  async attachPdf(entry, source, name) {
    if (entry.pdf && entry.pdf !== source.file) {
      const replace = await new ConfirmModal(this.app, {
        title: `Replace the PDF of ${entry.citekey}?`,
        message: `The current PDF (${entry.pdf.name}) moves to trash.`,
        confirmText: "Replace",
        warning: true
      }).openAndWait();
      if (!replace) return false;
    }
    try {
      await this.references.attachPdf(entry, source);
      new Notice(`Attached ${name || "the PDF"} to ${entry.citekey}.`);
      return true;
    } catch (error) {
      new Notice(error.message || String(error), 8000);
      return false;
    }
  }

  // PDFs and Word documents dragged in from Finder attach to the reference entryAt() returns.
  makePdfDropTarget(element, entryAt) {
    const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
    element.addEventListener("dragover", (event) => {
      if (!hasFiles(event) || !entryAt()) return;
      event.preventDefault();
      element.addClass("is-file-drop-target");
    });
    element.addEventListener("dragleave", () => element.removeClass("is-file-drop-target"));
    element.addEventListener("drop", (event) => {
      element.removeClass("is-file-drop-target");
      const entry = entryAt();
      if (!hasFiles(event) || !entry) return;
      event.preventDefault();
      event.stopPropagation();
      const files = Array.from(event.dataTransfer.files);
      void Promise.all(files.map(async (file) => ({ name: file.name, data: await file.arrayBuffer() })))
        .then((read) => this.attachFiles(entry, read));
    });
  }

  // --- collections --------------------------------------------------------------------------

  // Asks for a name; → the new collection, or null.
  async createCollection(parentId = null) {
    const name = await new TextPromptModal(this.app, {
      title: parentId ? `New subcollection in “${this.store.pathOf(parentId)}”` : "New collection",
      placeholder: "Collection name",
      confirmText: "Create"
    }).openAndWait();
    if (name === null) return null;
    try {
      const collection = await this.store.create(name, parentId);
      this.app.workspace.trigger("rca:collections");
      return collection;
    } catch (error) {
      new Notice(error.message);
      return null;
    }
  }

  // Picks a collection to add the references to. Typing a name that isn't a collection yet offers
  // to create it ("Parent/Name" creates it inside Parent); "New collection…" asks for a name.
  chooseCollectionFor(entries) {
    new CollectionSuggestModal(this.app, this.store, async (choice) => {
      let target = choice.path;
      if (choice.create !== undefined) {
        const created = choice.create ? await this.createNamedCollection(choice.create) : await this.createCollection(null);
        if (!created) return;
        target = this.store.pathOf(created.id);
      }
      await this.addToCollection(entries, target);
    }).open();
  }

  // Creates the collection a typed path names: "Name", or "Parent/Name" inside an existing Parent.
  async createNamedCollection(typed) {
    const { parent, name } = splitCollectionPath(typed);
    const parentCollection = parent ? this.store.collections.find((collection) => this.store.pathOf(collection.id).toLowerCase() === parent.toLowerCase()) : null;
    if (parent && !parentCollection) {
      new Notice(`There is no collection “${parent}”.`);
      return null;
    }
    try {
      const collection = await this.store.create(name, parentCollection?.id || null);
      this.app.workspace.trigger("rca:collections");
      return collection;
    } catch (error) {
      new Notice(error.message);
      return null;
    }
  }

  async addToCollection(entries, collectionPath) {
    const added = await this.store.addItems(entries.map((entry) => entry.file), collectionPath);
    new Notice(added ? `Added ${added} reference(s) to “${collectionPath}”.` : `Already in “${collectionPath}”.`);
  }

  async removeFromCollection(entries, collectionPath) {
    const removed = await this.store.removeItems(entries.map((entry) => entry.file), collectionPath);
    new Notice(`Removed ${removed} reference(s) from “${collectionPath}”.`);
  }

  // --- annotations --------------------------------------------------------------------------

  async editAnnotation(entry, annotation) {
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
    if (!answer) return;
    try {
      await this.references.updateAnnotation(entry, annotation.id, answer);
    } catch (error) {
      new Notice(`Could not update the annotation: ${error.message}`);
    }
  }

  async deleteAnnotation(entry, annotation) {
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
      await this.references.deleteAnnotation(entry, annotation.id);
    } catch (error) {
      new Notice(`Could not delete the annotation: ${error.message}`);
    }
  }

  // --- menu ---------------------------------------------------------------------------------

  // The right-click menu for one or more references. `collectionPath` is the collection the
  // references are shown in, if any (offers "Remove from …").
  // The right-click (and ⋯) menu. The common actions come first; the rest sit in submenus, one per
  // area: Collection, Edit, Files and Full text (the full-text module; gone when it's off). Actions
  // for one reference only (open, Ask, files) don't show for a selection.
  // The top-level labels are short and fixed (no counts, no collection names; those are in the
  // submenus and the confirmations), so the menu is the same width whatever is selected: macOS's
  // native menus are as wide as their longest item.
  showMenu(event, entries, { collectionPath = null } = {}) {
    event.preventDefault();
    if (entries.length === 0) return;
    const menu = new Menu();
    const single = entries.length === 1 ? entries[0] : null;
    const count = entries.length > 1 ? ` (${entries.length})` : "";
    const add = (target, [title, icon, onClick]) => target.addItem((item) => item.setTitle(title).setIcon(icon).onClick(onClick));
    // A submenu, even for one item; its items go in the menu itself only if submenus aren't supported.
    const submenu = (title, icon, items) => {
      if (items.length === 0) return;
      if (typeof MenuItem?.prototype?.setSubmenu !== "function") {
        for (const entry of items) add(menu, entry);
        return;
      }
      menu.addItem((item) => {
        item.setTitle(title).setIcon(icon);
        const sub = item.setSubmenu();
        for (const entry of items) add(sub, entry);
      });
    };

    if (single) {
      add(menu, ["Open note", "file-text", () => void this.openNote(single)]);
      if (single.pdf) add(menu, ["Open PDF", "book-open", () => void this.references.openPdf(single)]);
      if (this.plugin.isEnabled("paperChat")) add(menu, ["Ask this paper", "sparkles", () => void this.plugin.paperChats.open(single)]);
      menu.addSeparator();
    }

    const collection = [[`Add to collection…${count}`, "folder-plus", () => this.chooseCollectionFor(entries)]];
    if (collectionPath) collection.push([`Remove from “${collectionPath.split("/").pop()}”${count}`, "folder-minus", () => void this.removeFromCollection(entries, collectionPath)]);
    submenu("Collection", "folder", collection);
    add(menu, [entries.length > 1 ? "Copy citekeys" : "Copy citekey", "quote", () => void this.copyCitekeys(entries)]);
    menu.addSeparator();

    const edit = [];
    if (single) edit.push(["Fields…", "pencil", () => void this.editReference(single)]);
    edit.push([`Title case…${count}`, "case-sensitive", () => new TitleCaseModal(this.plugin.app, {
      entries,
      library: this.references,
      keep: this.plugin.titleKeepSet(),
      onLearn: (words) => this.plugin.learnKeepCapitalized(words)
    }).open()]);
    if (single?.type === "book") edit.push(["New chapter in this book…", "file-plus", () => this.newChapterInBook(single)]);
    submenu("Edit", "pencil", edit);

    if (single) {
      const files = [];
      if (single.pdf) files.push(["Replace PDF…", "replace", () => void pickFile(".pdf,application/pdf").then((picked) => picked && this.attachFiles(single, [picked]))]);
      files.push([single.pdf ? "Attach Word file…" : "Attach PDF or Word file…", "paperclip",
        () => void pickFile(single.pdf ? WORD_TYPES : undefined).then((picked) => picked && this.attachFiles(single, [picked]))]);
      if (single.pdf) files.push(["Unlink PDF (keep the file)", "unlink", () => void this.references.detachPdf(single)]);
      submenu("Files", "paperclip", files);
    }

    const fulltext = [];
    const withSource = entries.filter((entry) => entry.fulltextSource);
    if (withSource.length > 0 && this.plugin.isEnabled("fulltext")) {
      const again = withSource.every((entry) => entry.fulltext);
      const sourceCount = withSource.length > 1 ? ` (${withSource.length})` : "";
      const withPdf = withSource.filter((entry) => entry.pdf);
      // One conversion: each page is read the best way it allows, with OCR only where needed. OCR
      // of every page is only offered to redo a full text that came out wrong.
      fulltext.push([`${again ? "Convert to Markdown again" : "Convert to Markdown"}${sourceCount}`, "file-code-2", () => this.plugin.fulltext.enqueue(withSource)]);
      const redo = withPdf.filter((entry) => entry.fulltext);
      if (redo.length > 0 && redo.length === withPdf.length) {
        fulltext.push([`Convert again with OCR on every page${redo.length > 1 ? ` (${redo.length})` : ""}`, "scan-text", () => this.plugin.fulltext.enqueue(redo, { ocr: "always" })]);
      }
    }
    // AI search profiles are made from the full text.
    const withFulltext = entries.filter((entry) => entry.fulltext);
    if (withFulltext.length > 0 && this.plugin.isEnabled("searchProfiles")) {
      const made = withFulltext.every((entry) => hasProfile(this.app.metadataCache.getFileCache(entry.file)?.frontmatter));
      fulltext.push([`${made ? "Make AI search profile again" : "Make AI search profile"}${withFulltext.length > 1 ? ` (${withFulltext.length})` : ""}`, "layout-list", () => this.plugin.searchProfiles.enqueue(withFulltext)]);
    }
    submenu("Full text", "file-code-2", fulltext);

    menu.addSeparator();
    menu.addItem((item) => {
      item.setTitle("Move to trash…")
        .setIcon("trash-2").onClick(() => void this.trashEntries(entries));
      if (typeof item.setWarning === "function") item.setWarning(true);
    });
    menu.showAtMouseEvent(event);
  }
}

// "Parent/Sub/Name" → { parent: "Parent/Sub", name: "Name" }; slashes at the ends and spaces around
// the parts don't count.
export function splitCollectionPath(typed) {
  const parts = String(typed || "").split("/").map((part) => part.trim()).filter(Boolean);
  return { parent: parts.slice(0, -1).join("/"), name: parts[parts.length - 1] || "" };
}

// The picker's choices for what was typed: the matching collections, then "Create “…”" when the
// typed name is not a collection yet. With nothing typed: every collection, then "New collection…".
// Each choice is { path } or { create: name } ("" asks for the name).
export function collectionChoices(paths, query, matches) {
  const typed = String(query || "").trim();
  if (!typed) return [...paths.map((path) => ({ path })), { create: "" }];
  const found = paths.filter((path) => matches(path)).map((path) => ({ path }));
  const { parent, name } = splitCollectionPath(typed);
  const wanted = [parent, name].filter(Boolean).join("/").toLowerCase();
  const exists = paths.some((path) => path.toLowerCase() === wanted);
  return exists || !name ? found : [{ create: [parent, name].filter(Boolean).join("/") }, ...found];
}

class CollectionSuggestModal extends SuggestModal {
  constructor(app, store, onChoose) {
    super(app);
    this.store = store;
    this.onChoose = onChoose;
    this.setPlaceholder("Add to collection, or type a new name…");
    this.setInstructions([
      { command: "↵", purpose: "add" },
      { command: "Parent/Name", purpose: "create inside Parent" }
    ]);
  }

  getSuggestions(query) {
    const paths = this.store.collections.map((collection) => this.store.pathOf(collection.id)).sort((a, b) => a.localeCompare(b));
    const fuzzy = prepareFuzzySearch(query.trim());
    return collectionChoices(paths, query, (path) => Boolean(fuzzy(path)));
  }

  renderSuggestion(choice, el) {
    el.addClass("rca-collection-choice");
    if (choice.create === undefined) {
      setIcon(el.createSpan({ cls: "rca-collection-choice-icon" }), "folder");
      el.createSpan({ text: choice.path });
      return;
    }
    el.addClass("is-create");
    setIcon(el.createSpan({ cls: "rca-collection-choice-icon" }), "folder-plus");
    if (choice.create) {
      el.createSpan({ text: "Create " });
      el.createSpan({ cls: "rca-collection-choice-name", text: `“${choice.create}”` });
    } else {
      el.createSpan({ text: "New collection…" });
    }
  }

  onChooseSuggestion(choice) {
    void this.onChoose(choice);
  }
}

// Picks a reference by title, author, year or citekey.
class ReferenceSuggestModal extends SuggestModal {
  constructor(app, entries, onChoose, placeholder = "Search references by title, author, year or citekey…") {
    super(app);
    this.entries = entries;
    this.onChoose = onChoose;
    this.setPlaceholder(placeholder);
  }

  getSuggestions(query) {
    return filterLiteratureEntries(this.entries, query).slice(0, 50);
  }

  renderSuggestion(entry, el) {
    el.createDiv({ text: entry.title || entry.citekey });
    el.createEl("small", { cls: "rca-lib-muted", text: [formatCreatorsShort(entry), entry.year, entry.container, `@${entry.citekey}`].filter(Boolean).join(" · ") });
  }

  onChooseSuggestion(entry) {
    this.onChoose(entry);
  }
}

// Inserts a Pandoc-style [@citekey] at the cursor.
export class CitationSuggestModal extends ReferenceSuggestModal {
  constructor(app, plugin, editor) {
    super(app, plugin.getLiteratureEntries(), (entry) => editor.replaceSelection(`[@${entry.citekey}]`));
  }
}

// Icon + label button; with an empty label it is an icon button labelled for screen readers.
export function addActionButton(container, icon, label, onClick, { tooltip = "" } = {}) {
  const button = container.createEl("button", { cls: "rca-lib-action" });
  setIcon(button.createSpan(), icon);
  if (label) button.createSpan({ text: label });
  if (tooltip || !label) button.setAttribute("aria-label", tooltip || label);
  button.onclick = onClick;
  return button;
}

const WORD_TYPES = ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// Resolves with { name, data } for a file chosen in the system file dialog (a PDF or Word file
// unless `accept` says otherwise), or null.
function pickFile(accept = `.pdf,application/pdf,${WORD_TYPES}`) {
  return new Promise((resolve) => {
    const input = activeDocument.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { name: file.name, data: await file.arrayBuffer() } : null);
    };
    input.click();
  });
}
