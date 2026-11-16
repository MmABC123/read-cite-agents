import * as childProcess from "child_process";
import { parseStructuredOutput, runAiCli } from "../ai/cli.js";

// Spawns the bundled Docling converter.py and streams its newline-delimited JSON events
// (progress/success/error), mirroring how the standalone MD Squeezer app drives the same script.
// Resolves with the success event.
function runConverter({ pythonPath, args, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    const child = childProcess.spawn(pythonPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdoutBuffer = "";
    let stderrBuffer = "";
    let settled = false;

    // Stopped: ask Python to quit, and force it if it hasn't after 5 seconds.
    const onAbort = () => {
      child.kill("SIGTERM");
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      }, 5000);
      finish(reject, new DOMException("Conversion stopped", "AbortError"));
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => { if (signal) signal.removeEventListener("abort", onAbort); };
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };

    child.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk.toString();
      let newlineIndex;
      while ((newlineIndex = stdoutBuffer.indexOf("\n")) !== -1) {
        const line = stdoutBuffer.slice(0, newlineIndex).trim();
        stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
        if (!line) continue;
        let event = null;
        try { event = JSON.parse(line); } catch { continue; }
        if (event.type === "progress" && onProgress) onProgress(event.message || "");
        else if (event.type === "success") finish(resolve, event);
        else if (event.type === "error") finish(reject, new Error(event.message || "Docling conversion failed."));
      }
    });
    child.stderr.on("data", (chunk) => { stderrBuffer += chunk.toString(); });
    child.on("error", (error) => finish(reject, new Error(`Could not start Docling Python: ${error.message}`)));
    child.on("close", (code) => {
      if (settled) return;
      if (code === 0) finish(resolve, {});
      else finish(reject, new Error(stderrBuffer.trim().slice(-1600) || `Docling conversion exited with code ${code}.`));
    });
  });
}

export async function runDoclingConversion({ pythonPath, scriptPath, inputPath, outputDir, extractImages, recognizeFormulas, onProgress, signal }) {
  const args = [scriptPath, "--input", inputPath, "--output-dir", outputDir];
  if (extractImages) args.push("--extract-images");
  if (recognizeFormulas) args.push("--recognize-formulas");
  const event = await runConverter({ pythonPath, args, onProgress, signal });
  return event.output || null;
}

// A reference's full text: page-marked Markdown ("<!-- page N -->") written to outputPath. With
// ocr "auto" the converter checks each page and reads it the best way it allows, OCRing only the
// pages that need it; "always" OCRs every page. Resolves with { output, pages, ocr, ocr_pages,
// reread_pages (read with pypdfium2 instead of Docling's own reader), check_pages (still unusable) }.
export function runFulltextConversion({ pythonPath, scriptPath, inputPath, outputPath, ocr = "auto", formulas = true, onProgress, signal }) {
  const args = [scriptPath, "--input", inputPath, "--fulltext", outputPath, "--ocr", ocr];
  if (formulas) args.push("--recognize-formulas");
  return runConverter({ pythonPath, args, onProgress, signal });
}

export function testDoclingPython(pythonPath) {
  return new Promise((resolve, reject) => {
    const child = childProcess.spawn(pythonPath, [
      "-c",
      "import importlib.metadata as m; from docling.document_converter import DocumentConverter; print(m.version('docling'))"
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => reject(new Error(`Could not start Python: ${error.message}`)));
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim().slice(-800) || "Docling is not installed in this Python."));
        return;
      }
      const version = stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).pop() || "installed";
      resolve(version);
    });
  });
}

// Heuristic for "this filename tells you nothing about the paper" — numeric IDs, libgen/DOI
// hashes, download slugs. A name that already looks like a citation (has a year and spaces) is
// left alone so a paper you already renamed doesn't get re-shuffled on every rebuild.
export function looksLikeGarbageFilename(basename) {
  const name = String(basename || "").trim();
  if (!name) return true;
  if (/\d{4}/.test(name) && /\s/.test(name) && name.length > 8) return false;
  if (/^\d+$/.test(name)) return true;
  if (!/\s/.test(name) && name.length > 15) return true;
  if (name.length < 6) return true;
  return false;
}

// Asks Claude to name a paper "Author - Year - Title" from the converted Markdown's own text,
// instead of a separate first-page-only extraction pass.
export async function suggestPaperFilename(markdownExcerpt, settings, vaultPath) {
  const schema = {
    type: "object",
    properties: {
      author: { type: "string" },
      year: { type: "string" },
      title: { type: "string" }
    },
    required: ["author", "year", "title"],
    additionalProperties: false
  };
  const prompt = [
    "You are naming an academic paper file from its converted Markdown content.",
    "author: the first author's surname; use \"FirstAuthor & SecondAuthor\" for exactly two authors, or \"FirstAuthor et al.\" for three or more.",
    "year: the publication year only.",
    "title: a short title, max about 8 words, title case, drop subtitles after a colon if the full title is long.",
    "If a field is genuinely unknown from the text, use \"Unknown\" for that field only.",
    `Markdown excerpt:\n${markdownExcerpt}`,
    "Return JSON only."
  ].join("\n\n");
  const result = await runAiCli(prompt, settings, schema, vaultPath);
  const structured = result.structured_output || parseStructuredOutput(result.result);
  if (!structured || !structured.title) throw new Error("Could not determine a filename from the content.");
  return structured;
}

export function sanitizeFilenameComponent(text) {
  return String(text || "").replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim();
}

export function buildPaperFilename({ author, year, title }) {
  const parts = [author, year, title].map(sanitizeFilenameComponent).filter((part) => part && part.toLowerCase() !== "unknown");
  const name = parts.join(" - ").slice(0, 150).trim();
  return name || "Untitled";
}

export async function availableVaultPath(adapter, dirVaultPath, baseName, extension) {
  let candidate = `${dirVaultPath}/${baseName}${extension}`;
  let counter = 2;
  while (await adapter.exists(candidate)) {
    candidate = `${dirVaultPath}/${baseName} ${counter}${extension}`;
    counter += 1;
  }
  return candidate;
}
