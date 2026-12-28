import { Notice } from "obsidian";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { REFERENCE_FULLTEXT_FOLDER } from "../constants.js";
import { runFulltextConversion } from "../pdf/conversion.js";
import { DoclingMissingError, doclingEnvironment, ensureConverterScript, rememberNewerDocling, resolveDoclingPython } from "../pdf/docling.js";
import { isNewerDocling } from "../pdf/doclingHelp.js";
import { attachmentKind, pdfLink } from "./attachments.js";
import { yamlFrontmatter } from "./itemNote.js";
import { updateCitationLinks } from "./citationLinks.js";
import { retidy, tidiedDate } from "./tidyFulltext.js";
import { elapsed, workNotice } from "../ui/busy.js";
import { offerFulltextSetup } from "../ui/fulltextSetup.js";
import { localDate } from "../format.js";

// A reference's full text: its PDF (or, without one, its Word attachment) converted to Markdown
// by Docling, stored as References/Fulltext/<citekey>.md. It is what the AI reads (the PDF stays
// what you read and cite), so it is generated, never edited, and can be converted again at any
// time. A Word attachment of a reference that has a PDF (supplementary material, a draft) can be
// indexed as well, as References/Fulltext/<citekey> - <file name>.md: search and the Ask tab of
// the whole library find it, but it is not the paper's full text.
//
//   ---
//   citekey: "lin2023"
//   source: "[[ReadCiteAgents/References/PDFs/lin2023.pdf]]"
//   pages: 10                  0 for a Word document, which has no pages
//   ocr: true                  some pages were read with OCR (scans, or text no reader got right)
//   ocr-pages: "1-3, 7"        which ones
//   check-pages: "7"           pages that still came out unusable: check them against the PDF
//   formulas: true             formulas were converted to LaTeX (else marked "[formula not converted]")
//   source-modified: 1758790000   the source's mtime when converted, to spot a replaced file
//   converted: "2026-09-25"
//   docling: "2.69.1"          the Docling that made it (not recorded before 2026-12-28)
//   tidied: "2026-11-14"       hyphens, page numbers and heading levels tidied with its AI search profile
//                              (tidyFulltext.js); tidied the same way when converted again
//   supplement: true           only for an indexed attachment
//   ---
//   %% … generated, don't edit … %%
//
//   <!-- page 1 -->            PDFs only
//   …

export function fulltextPath(citekey) {
  return `${REFERENCE_FULLTEXT_FOLDER}/${citekey}.md`;
}

export function supplementPath(citekey, attachment) {
  return `${REFERENCE_FULLTEXT_FOLDER}/${citekey} - ${attachment.basename}.md`;
}

// The file a reference's full text comes from: its PDF, else its first Word attachment.
export function fulltextSourceOf(entry) {
  return entry.pdf || (entry.attachmentFiles || []).find((file) => attachmentKind(file.name) === "word") || null;
}

// Whether numbers in this full text's tables may be run together: it was made from a PDF by a
// Docling newer than the checked version, or doesn't say by which and such a Docling was here
// (settings.doclingNewer).
export function mayHaveMergedNumbers(entry, settings) {
  if (!entry.fulltext || !entry.pdf || entry.fulltextFrom === "word") return false;
  return entry.fulltextDocling ? isNewerDocling(entry.fulltextDocling) : Boolean(settings.doclingNewer);
}

// [1, 2, 3, 7] → "1-3, 7" ("" for none).
export function pageList(pages) {
  const runs = [];
  for (const page of [...new Set(pages || [])].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && page === last[1] + 1) last[1] = page;
    else runs.push([page, page]);
  }
  return runs.map(([from, to]) => (from === to ? String(from) : `${from}-${to}`)).join(", ");
}

export function renderFulltextNote({ citekey, sourcePath, sourceModified, pages, ocr, ocrPages = [], checkPages = [], formulas, converted, docling = "", tidied = "", supplement = false }, body) {
  const frontmatter = yamlFrontmatter({
    citekey,
    source: pdfLink(sourcePath),
    pages,
    ocr: Boolean(ocr),
    "ocr-pages": pageList(ocrPages),
    "check-pages": pageList(checkPages),
    formulas: Boolean(formulas),
    "source-modified": sourceModified,
    converted,
    ...(docling ? { docling } : {}),
    ...(tidied ? { tidied } : {}),
    ...(supplement ? { supplement: true } : {})
  });
  const from = attachmentKind(sourcePath) === "word" ? "a Word document" : "its PDF";
  return [
    frontmatter,
    supplement
      ? `%% An attachment of ${citekey} (${sourcePath.split("/").pop()}), converted by Read Cite + Agents so that search finds it. Don't edit it: it is replaced when the file is converted again. %%`
      : `%% Full text of ${citekey}, converted by Read Cite + Agents from ${from}. Don't edit it: it is replaced when the file is converted again. %%`,
    "",
    String(body || "").trim(),
    ""
  ].join("\n");
}

// A conversion taking longer than this is stopped (a long book with OCR takes about 10 minutes).
const CONVERSION_TIMEOUT_MS = 30 * 60 * 1000;

// Converts reference files one at a time. `status` (key → "queued" | "converting" | "failed"; the
// key is the citekey for a full text, the attachment's path for an indexed attachment) drives the
// library's Files column; views listen for the "rca:fulltext" workspace event.
export class FulltextConverter {
  constructor(plugin) {
    this.plugin = plugin;
    this.queue = [];
    this.status = new Map();
    this.running = false;
    this.controller = null;
    // Whether someone asked for what is queued, rather than it following from adding a PDF.
    this.asked = false;
  }

  // Stops the conversion that is running and drops the queue (the Stop button; unloading the plugin).
  stop() {
    for (const job of this.queue) this.status.delete(job.key);
    this.queue = [];
    this.controller?.abort("stopped");
    this.changed();
  }

  statusOf(key) {
    return this.status.get(key) || null;
  }

  changed() {
    this.plugin.app.workspace.trigger("rca:fulltext");
  }

  add(job) {
    if (this.queue.some((queued) => queued.key === job.key) || this.status.get(job.key) === "converting") return false;
    this.queue.push(job);
    this.status.set(job.key, "queued");
    return true;
  }

  start(added, { auto = false } = {}) {
    if (added === 0) return;
    if (!auto) this.asked = true;
    this.changed();
    if (!this.running) this.runPromise = this.run();
  }

  // Resolves when the queue is empty and the citation links update that follows a batch is done.
  whenIdle() {
    return this.running && this.runPromise ? this.runPromise.catch(() => {}) : Promise.resolve();
  }

  // The full texts of these references, from their PDF or Word attachment. ocr: "auto" (each page
  // read the best way it allows, OCR only where needed; converter.py) or "always" (every page).
  // auto: nobody asked for it, it follows from adding a file.
  enqueue(entries, { ocr = "auto", auto = false } = {}) {
    if (!this.plugin.isEnabled("fulltext")) return;
    let added = 0;
    for (const entry of entries) {
      if (fulltextSourceOf(entry) && this.add({ key: entry.citekey, citekey: entry.citekey, ocr })) added += 1;
    }
    this.start(added, { auto });
  }

  // A Word attachment of a reference that has a PDF, indexed for search.
  enqueueSupplement(entry, file) {
    if (!this.plugin.isEnabled("fulltext")) return;
    this.start(this.add({ key: file.path, citekey: entry.citekey, supplement: file.path }) ? 1 : 0);
  }

  // Whether Docling is there. If not, the queue is dropped and setting it up is offered once,
  // instead of every file failing.
  async ready() {
    try {
      await resolveDoclingPython(this.plugin, { onlyVenv: !this.asked });
      return true;
    } catch (error) {
      if (!(error instanceof DoclingMissingError)) throw error;
      for (const job of this.queue) this.status.delete(job.key);
      this.queue = [];
      this.changed();
      offerFulltextSetup(this.plugin, { asked: this.asked });
      return false;
    }
  }

  async run() {
    this.running = true;
    let ready = false;
    try {
      ready = await this.ready();
    } finally {
      this.asked = false;
      if (!ready) this.running = false;
    }
    if (!ready) return;
    const notice = workNotice(() => this.stop());
    let done = 0;
    let failed = 0;
    let ocrPages = 0;
    let newer = false;
    // The notice shows the file, the step and the time it has taken, with a Stop button.
    let line = "";
    let started = Date.now();
    const render = () => notice.set(line);
    const tick = window.setInterval(() => {
      if (!line) return;
      line = line.replace(/ \(\d+:\d{2}\)$/, "") + ` (${elapsed(started)})`;
      render();
    }, 1000);
    try {
      while (this.queue.length > 0) {
        const job = this.queue.shift();
        const entry = this.plugin.references.entryByCitekey(job.citekey);
        const source = !entry ? null : job.supplement ? entry.attachmentFiles.find((file) => file.path === job.supplement) : fulltextSourceOf(entry);
        if (!source) {
          this.status.delete(job.key);
          continue;
        }
        this.status.set(job.key, "converting");
        this.changed();
        const left = this.queue.length;
        started = Date.now();
        const say = (message) => {
          line = `Read Cite + Agents: converting ${job.supplement ? source.name : job.citekey}${left ? ` (${left} more queued)` : ""}\n${message} (${elapsed(started)})`;
          render();
        };
        say("Starting…");
        this.controller = new AbortController();
        const timeout = window.setTimeout(() => this.controller.abort("timeout"), CONVERSION_TIMEOUT_MS);
        try {
          const result = await this.convert(entry, source, job, say, this.controller.signal);
          this.status.delete(job.key);
          done += 1;
          ocrPages += result.ocr_pages?.length || 0;
          newer ||= source.extension === "pdf" && isNewerDocling(result.docling);
          if (result.check_pages?.length) {
            const list = pageList(result.check_pages);
            new Notice(`Read Cite + Agents: in ${job.citekey}'s full text, page${result.check_pages.length > 1 ? "s" : ""} ${list} may not have been read well, even with OCR. Check ${result.check_pages.length > 1 ? "them" : "it"} against the PDF.`, 15000);
          }
        } catch (error) {
          const reason = this.controller.signal.aborted ? this.controller.signal.reason : null;
          if (reason === "stopped") {
            this.status.delete(job.key);
            new Notice(`Read Cite + Agents: stopped converting ${source.name}.`);
          } else {
            console.error(`Read Cite + Agents: converting ${source.path} failed`, error);
            this.status.set(job.key, "failed");
            new Notice(reason === "timeout"
              ? `Read Cite + Agents: converting ${source.name} took over ${CONVERSION_TIMEOUT_MS / 60000} minutes and was stopped.`
              : `Read Cite + Agents: could not convert ${source.name}: ${error.message}`, 10000);
            failed += 1;
          }
        } finally {
          window.clearTimeout(timeout);
          this.controller = null;
        }
        this.changed();
      }
    } finally {
      window.clearInterval(tick);
      this.running = false;
      notice.hide();
    }
    if (done > 0) {
      // New full texts may cite, or be cited by, other references.
      await updateCitationLinks(this.plugin).catch((error) => console.error("Read Cite + Agents: updating citation links failed", error));
      const ocr = ocrPages ? ` (${ocrPages} page${ocrPages > 1 ? "s" : ""} read with OCR)` : "";
      new Notice(`Read Cite + Agents: ${done} file${done > 1 ? "s" : ""} converted to Markdown${ocr}${failed ? `, ${failed} failed` : ""}.${this.newerNote(newer)}`, newer ? 15000 : undefined);
    }
  }

  // Said once per session after a conversion by a Docling newer than the checked version.
  newerNote(newer) {
    if (!newer || this.newerSaid) return "";
    this.newerSaid = true;
    return " Your version of Docling may run numbers in tables together: see Full text in the Read Cite + Agents settings.";
  }

  async convert(entry, source, job, onProgress, signal) {
    const { app } = this.plugin;
    const pythonPath = await resolveDoclingPython(this.plugin);
    const outputPath = path.join(os.tmpdir(), `rca-${entry.citekey}-${Date.now()}.md`);
    try {
      const result = await runFulltextConversion({
        pythonPath,
        scriptPath: await ensureConverterScript(this.plugin),
        inputPath: app.vault.adapter.getFullPath(source.path),
        outputPath,
        ocr: job.ocr || "auto",
        formulas: this.plugin.settings.recognizeFormulas !== false,
        env: doclingEnvironment(this.plugin),
        onProgress,
        signal
      });
      const target = job.supplement ? supplementPath(entry.citekey, source) : fulltextPath(entry.citekey);
      const existing = app.vault.getAbstractFileByPath(target);
      let body = await fs.readFile(outputPath, "utf8");
      // A full text tidied with its AI search profile is tidied again, its headings as before.
      const old = existing && !job.supplement ? await app.vault.read(existing) : "";
      const tidied = tidiedDate(old);
      if (tidied) body = retidy(old, body);
      const text = renderFulltextNote({
        citekey: entry.citekey,
        sourcePath: source.path,
        sourceModified: source.stat.mtime,
        pages: result.pages,
        ocr: result.ocr,
        ocrPages: result.ocr_pages,
        checkPages: result.check_pages,
        formulas: result.formulas,
        converted: localDate(),
        docling: result.docling,
        tidied,
        supplement: Boolean(job.supplement)
      }, body);
      if (existing) {
        await app.vault.modify(existing, text);
      } else {
        await this.plugin.references.ensureFolder(REFERENCE_FULLTEXT_FOLDER);
        await app.vault.create(target, text);
      }
      await rememberNewerDocling(this.plugin, result.docling);
      return result;
    } finally {
      await fs.rm(outputPath, { force: true });
    }
  }
}
