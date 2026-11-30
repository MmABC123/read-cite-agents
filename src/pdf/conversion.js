import * as childProcess from "child_process";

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
