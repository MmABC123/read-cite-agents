import { Notice, TFile } from "obsidian";
import { REFERENCE_ATTACHMENTS_FOLDER, REFERENCE_ITEMS_FOLDER, REFERENCE_PDFS_FOLDER, VIEW_TYPE_PDF_READER } from "../constants.js";
import { fulltextPath, fulltextSourceOf, supplementPath } from "./fulltext.js";
import { attachmentFolder, attachmentKind, linkTarget, pdfLink, safeFileName } from "./attachments.js";
import { generateCitekey, isValidCitekey } from "./citekeys.js";
import { readLiteratureEntry } from "./entries.js";
import { ABSTRACT_HEADING, itemByline, renderItemNote, replaceHeader, replaceSection } from "./itemNote.js";
import { ANNOTATION_ID, addAnnotationToNote, newAnnotationId, parseAnnotations, removeAnnotationFromNote, updateAnnotationInNote } from "./annotations.js";
import { filesInFolder, isInsideFolder } from "../paths.js";
import { localDateTime } from "../format.js";

// Every change to the reference library goes through here, so the views and the Word server never
// write notes or move PDFs themselves.
export class ReferenceLibrary {
  constructor(app) {
    this.app = app;
    // Whether PDFs open in the Read Cite + Agents reader (the reader module); otherwise in Obsidian's viewer.
    this.useReader = true;
  }

  itemFiles() {
    return filesInFolder(this.app.vault, REFERENCE_ITEMS_FOLDER, ["md"]);
  }

  entries() {
    return this.itemFiles().map((file) => {
      const cache = this.app.metadataCache.getFileCache(file);
      const entry = readLiteratureEntry(file, cache?.frontmatter);
      if (!entry) return null;
      entry.pdf = this.resolveLink(entry.pdfLink, file.path);
      // Annotations are the note's block IDs of the form ^h7f3a, counted live from the cache.
      entry.annotationCount = Object.keys(cache?.blocks || {}).filter((id) => ANNOTATION_ID.test(id)).length;
      entry.pdfMissing = Boolean(entry.pdfLink) && !entry.pdf;
      entry.attachmentFiles = entry.attachmentLinks.map((link) => this.resolveLink(link, file.path)).filter(Boolean);
      // The full text is References/Fulltext/<citekey>.md, from the PDF or else a Word attachment
      // (see fulltext.js). It is outdated when that file changed after it was converted, or when it
      // came from another file (a Word draft, before the PDF was attached).
      const fulltext = this.app.vault.getAbstractFileByPath(fulltextPath(entry.citekey));
      entry.fulltext = fulltext instanceof TFile ? fulltext : null;
      entry.fulltextSource = fulltextSourceOf(entry);
      const converted = entry.fulltext ? this.app.metadataCache.getFileCache(entry.fulltext)?.frontmatter || {} : {};
      const convertedPath = linkTarget(converted.source);
      const convertedModified = Number(converted["source-modified"] ?? converted["pdf-modified"]) || 0;
      entry.fulltextFrom = attachmentKind(convertedPath) || "pdf";
      entry.fulltextDocling = String(converted.docling || "");
      entry.fulltextOutdated = !entry.fulltext || !entry.fulltextSource ? null
        : convertedPath && !entry.fulltextSource.path.endsWith(convertedPath) && !convertedPath.endsWith(entry.fulltextSource.path) ? "replaced"
          : convertedModified && entry.fulltextSource.stat.mtime > convertedModified ? "changed" : null;
      // Word attachments indexed for search: attachment path → their Markdown.
      entry.supplements = new Map();
      for (const attachment of entry.attachmentFiles) {
        const markdown = this.app.vault.getAbstractFileByPath(supplementPath(entry.citekey, attachment));
        if (markdown instanceof TFile) entry.supplements.set(attachment.path, markdown);
      }
      // Evidence is a fact about the vault, so it is computed; the stored value says abstract or metadata.
      entry.evidence = entry.fulltextSource && entry.fulltext ? "fulltext" : entry.pdf ? "pdf" : entry.storedEvidence === "abstract" ? "abstract" : "metadata";
      return entry;
    }).filter(Boolean);
  }

  resolveLink(link, sourcePath) {
    const target = linkTarget(link);
    if (!target) return null;
    const file = this.app.metadataCache.getFirstLinkpathDest(target, sourcePath) || this.app.vault.getAbstractFileByPath(target);
    return file instanceof TFile ? file : null;
  }


  takenCitekeys() {
    const keys = new Set(this.entries().map((entry) => entry.citekey.toLowerCase()));
    for (const file of this.itemFiles()) keys.add(file.basename.toLowerCase());
    return keys;
  }

  // data: flat frontmatter fields for the chosen type, plus an optional citekey.
  async createItem(data, { abstract = "", collection = null, collections = null } = {}) {
    const taken = this.takenCitekeys();
    const citekey = data.citekey || generateCitekey(data, taken);
    if (!isValidCitekey(citekey)) throw new Error(`"${citekey}" is not a valid citekey (letters, digits, - and _ only).`);
    if (taken.has(citekey.toLowerCase())) throw new Error(`The citekey "${citekey}" is already used.`);
    const frontmatter = {
      ...withoutEmpty(data),
      citekey,
      aliases: data.title ? [data.title] : [],
      collections: collections || (collection ? [collection] : []),
      evidence: String(abstract).trim() ? "abstract" : "metadata",
      "date-added": localDateTime()
    };
    await this.ensureFolder(REFERENCE_ITEMS_FOLDER);
    return this.app.vault.create(`${REFERENCE_ITEMS_FOLDER}/${citekey}.md`, renderItemNote(frontmatter, { abstract }));
  }

  // Writes the edited fields (only those the form showed) and regenerates the header and abstract.
  async updateItem(file, data, fields, abstract) {
    let merged = null;
    await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
      frontmatter.type = data.type;
      for (const field of fields) {
        const value = data[field];
        if (value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) delete frontmatter[field];
        else frontmatter[field] = value;
      }
      if (data.title) frontmatter.aliases = [data.title];
      frontmatter.evidence = String(abstract).trim() ? "abstract" : "metadata";
      merged = { ...frontmatter };
    });
    await this.app.vault.process(file, (text) => replaceSection(replaceHeader(text, merged), ABSTRACT_HEADING, abstract));
  }

  // Changes only the title (and the alias and header that repeat it).
  async setTitle(file, title) {
    let merged = null;
    await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
      frontmatter.title = title;
      frontmatter.aliases = [title];
      merged = { ...frontmatter };
    });
    await this.app.vault.process(file, (text) => replaceHeader(text, merged));
  }

  // Changes the fields that change(frontmatter) returns, and the line under the title that repeats
  // them (only while it is as written by the plugin); a note with nothing to change is not touched.
  // → those fields.
  async changeFields(file, change) {
    if (Object.keys(change(this.app.metadataCache.getFileCache(file)?.frontmatter || {})).length === 0) return {};
    let changes = {};
    let before = "";
    let after = "";
    await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
      changes = change(frontmatter);
      before = itemByline(frontmatter);
      Object.assign(frontmatter, changes);
      after = itemByline(frontmatter);
    });
    if (before && before !== after) await this.app.vault.process(file, (text) => text.replace(`\n${before}\n`, () => `\n${after}\n`));
    return changes;
  }

  // source is { file } for a PDF already in the vault, or { data } for bytes from outside it.
  // The PDF ends up as References/PDFs/<citekey>.pdf and the item links to it.
  async attachPdf(entry, source) {
    const target = `${REFERENCE_PDFS_FOLDER}/${entry.citekey}.pdf`;
    await this.ensureFolder(REFERENCE_PDFS_FOLDER);
    const previous = entry.pdf;
    const occupant = this.app.vault.getAbstractFileByPath(target);
    if (occupant && occupant !== source.file) {
      if (occupant !== previous) throw new Error(`${target} already exists. Link or remove that file first.`);
      await this.app.fileManager.trashFile(occupant);
    } else if (previous && previous !== source.file) {
      await this.app.fileManager.trashFile(previous);
    }
    let pdf;
    if (source.file) {
      if (source.file.path !== target) await this.app.fileManager.renameFile(source.file, target);
      pdf = this.app.vault.getAbstractFileByPath(target);
    } else {
      pdf = await this.app.vault.createBinary(target, source.data);
    }
    await this.app.fileManager.processFrontMatter(entry.file, (frontmatter) => {
      frontmatter.pdf = pdfLink(target);
    });
    return pdf;
  }

  // A Word document (bytes from outside the vault, and its name) becomes an attachment, stored as
  // References/Attachments/<citekey>/<name>. A file of the same name is replaced. → the file.
  async attachFile(entry, { data, name }) {
    const folder = attachmentFolder(entry.citekey);
    await this.ensureFolder(REFERENCE_ATTACHMENTS_FOLDER);
    await this.ensureFolder(folder);
    const target = `${folder}/${safeFileName(name)}`;
    const occupant = this.app.vault.getAbstractFileByPath(target);
    let file;
    if (occupant instanceof TFile) {
      await this.app.vault.modifyBinary(occupant, data);
      file = occupant;
    } else {
      file = await this.app.vault.createBinary(target, data);
    }
    await this.app.fileManager.processFrontMatter(entry.file, (frontmatter) => {
      const links = (Array.isArray(frontmatter.attachments) ? frontmatter.attachments : frontmatter.attachments ? [frontmatter.attachments] : [])
        .filter((link) => linkTarget(link) !== target);
      frontmatter.attachments = [...links, pdfLink(target)];
    });
    return file;
  }

  // Moves an attachment to trash, with its Markdown (and the full text, if it came from it).
  async removeAttachment(entry, file) {
    await this.app.fileManager.processFrontMatter(entry.file, (frontmatter) => {
      const links = (Array.isArray(frontmatter.attachments) ? frontmatter.attachments : frontmatter.attachments ? [frontmatter.attachments] : [])
        .filter((link) => linkTarget(link) !== file.path && !file.path.endsWith(linkTarget(link)));
      if (links.length > 0) frontmatter.attachments = links;
      else delete frontmatter.attachments;
    });
    const markdown = entry.supplements.get(file.path);
    if (markdown) await this.app.fileManager.trashFile(markdown);
    if (entry.fulltext && entry.fulltextSource === file) await this.app.fileManager.trashFile(entry.fulltext);
    await this.app.fileManager.trashFile(file);
  }

  // Removes an attachment's Markdown, so search no longer finds it; the attachment stays.
  async unindexAttachment(entry, file) {
    const markdown = entry.supplements.get(file.path);
    if (markdown) await this.app.fileManager.trashFile(markdown);
  }

  // The reference whose attached PDF is this file, if any.
  entryForPdf(file) {
    return this.entries().find((entry) => entry.pdf && entry.pdf.path === file.path) || null;
  }

  entryByCitekey(citekey) {
    const key = String(citekey || "").toLowerCase();
    return this.entries().find((entry) => entry.citekey.toLowerCase() === key) || null;
  }

  async annotations(entry) {
    return parseAnnotations(await this.app.vault.cachedRead(entry.file));
  }

  // { color, rects, quote, pageLabel, comment } → the new annotation's ID. With a comment it goes to
  // Annotations, without one to Highlights.
  async addAnnotation(entry, annotation) {
    let id = null;
    await this.app.vault.process(entry.file, (text) => {
      id = newAnnotationId(parseAnnotations(text).map((existing) => existing.id));
      return addAnnotationToNote(text, { ...annotation, id, citekey: entry.citekey });
    });
    return id;
  }

  // `changes` may set color and/or comment.
  async updateAnnotation(entry, id, changes) {
    await this.app.vault.process(entry.file, (text) => updateAnnotationInNote(text, id, changes, entry.citekey));
  }

  async deleteAnnotation(entry, id) {
    await this.app.vault.process(entry.file, (text) => removeAnnotationFromNote(text, id));
  }

  // Unlinks the PDF but keeps the file.
  async detachPdf(entry) {
    await this.app.fileManager.processFrontMatter(entry.file, (frontmatter) => {
      delete frontmatter.pdf;
    });
  }

  async trashItem(entry, { withPdf = false } = {}) {
    if (withPdf) {
      for (const file of [entry.pdf, entry.fulltext, ...entry.attachmentFiles, ...entry.supplements.values()].filter(Boolean)) await this.app.fileManager.trashFile(file);
    }
    await this.app.fileManager.trashFile(entry.file);
  }

  // Opens the PDF in the Read Cite + Agents reader, reusing a tab that already shows it; `annotation` (an ID)
  // or `page` scrolls to that spot.
  // `quote`: text on (or next to) `page` to find and mark there, from a research answer's citation.
  // Without the reader, Obsidian's PDF viewer opens it at `page`.
  async openPdf(entry, { page = null, annotation = null, quote = null, newLeaf = false } = {}) {
    if (!entry.pdf) return;
    const { workspace } = this.app;
    if (!this.useReader) {
      await workspace.openLinkText(`${entry.pdf.path}${page ? `#page=${page}` : ""}`, "", newLeaf ? "split" : "tab");
      return;
    }
    const existing = newLeaf ? null : workspace.getLeavesOfType(VIEW_TYPE_PDF_READER).find((leaf) => leaf.view?.file === entry.pdf);
    const leaf = existing || workspace.getLeaf(newLeaf ? "split" : "tab");
    await leaf.setViewState({ type: VIEW_TYPE_PDF_READER, active: true, state: { file: entry.pdf.path, page, annotation, quote } });
    await workspace.revealLeaf(leaf);
  }


  // A PDF dropped into References/PDFs whose name is a citekey links itself to that reference.
  async autoLinkByFilename(file) {
    if (!(file instanceof TFile) || file.extension.toLowerCase() !== "pdf" || !isInsideFolder(file.path, REFERENCE_PDFS_FOLDER)) return;
    const entry = this.entries().find((candidate) => candidate.citekey.toLowerCase() === file.basename.toLowerCase());
    if (!entry || entry.pdf) return;
    await this.app.fileManager.processFrontMatter(entry.file, (frontmatter) => {
      frontmatter.pdf = pdfLink(file.path);
    });
    new Notice(`Linked ${file.name} to ${entry.citekey}.`);
  }

  async ensureFolder(folder) {
    if (!await this.app.vault.adapter.exists(folder)) await this.app.vault.createFolder(folder);
  }
}

function withoutEmpty(data) {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => !(value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0))));
}
