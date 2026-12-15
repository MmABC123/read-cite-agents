import * as path from "path";

// Help for setting up Docling: where to look for it, and what its errors mean. No Obsidian here,
// so the tests can load it.

export const DOCLING_GUIDE_URL = "https://github.com/MmABC123/read-cite-agents/blob/main/docs/getting-started.md#3-full-text-docling";

// A path as typed or pasted: quotes taken off, and a leading ~ made the home folder (the plugin
// starts Python without a shell, which would expand it).
export function normalizePythonPath(value, home) {
  let text = String(value || "").trim();
  if (/^(["']).*\1$/.test(text)) text = text.slice(1, -1).trim();
  if (home && (text === "~" || text.startsWith("~/") || text.startsWith("~\\"))) text = path.join(home, text.slice(1));
  return text;
}

// Where Docling's Python may be when none is set: first the virtual environment the guide makes
// (~/docling-env), then the usual Python installs.
export function doclingCandidates(home, platform = process.platform) {
  if (platform === "win32") {
    return home ? [path.win32.join(home, "docling-env", "Scripts", "python.exe")] : [];
  }
  const venv = home ? [path.posix.join(home, "docling-env", "bin", "python")] : [];
  return [...venv, "/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"];
}

// The environment for Docling's Python: with a model download address, Docling (through Hugging
// Face's library) downloads its models from there.
export function doclingEnv(endpoint, base = process.env) {
  const address = String(endpoint || "").trim().replace(/\/+$/, "");
  return address ? { ...base, HF_ENDPOINT: address } : base;
}

// The last line of Python's error output that says what went wrong (a traceback ends with it).
function lastErrorLine(message) {
  const lines = String(message || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.reverse().find((line) => /^[\w.]+(Error|Exception)\b/.test(line)) || lines[0] || "";
}

// An error from starting Docling's Python or converting with it → what it means and what to do,
// in a sentence or two; null when it isn't one of the known ones.
export function doclingHint(message, pythonPath = "") {
  const text = String(message || "");
  const quoted = pythonPath ? `"${pythonPath}"` : "python3";
  if (/ENOENT/.test(text)) {
    return `There is no Python at ${pythonPath || "this path"}. Use the full path, such as …/docling-env/bin/python (on Windows, …\\docling-env\\Scripts\\python.exe).`;
  }
  if (/EACCES|EPERM/.test(text)) {
    return `${pythonPath || "This file"} can't be run. Choose the Python program itself, not its folder.`;
  }
  if (/No module named ['"]?docling['"]?(?![.\w])/.test(text)) {
    return `Docling isn't installed in this Python. Install it in Terminal: ${quoted} -m pip install docling`;
  }
  const missing = text.match(/No module named ['"]?([\w.]+)/);
  if (missing) {
    return `Docling's install is incomplete (no ${missing[1]}). Reinstall it in Terminal: ${quoted} -m pip install --upgrade docling`;
  }
  if (/(huggingface|hf_hub|HfHub|snapshot_download|LocalEntryNotFound|on the Hub|ConnectTimeout|ConnectionError|Max retries exceeded|SSLError)/i.test(text)) {
    return `Docling couldn't download its models. Check the internet connection; where huggingface.co is slow or blocked, set a Model download address under Advanced → Full text. (${lastErrorLine(text)})`;
  }
  if (/SyntaxError|requires Python|Python 3\.\d+ is not supported/i.test(text)) {
    return `This Python may be too old for Docling. Install a newer Python 3 and Docling in it. (${lastErrorLine(text)})`;
  }
  return null;
}

// The same for Python's own error output (a crash): the hint, else the line that names the error.
export function explainDoclingError(message, pythonPath = "") {
  return doclingHint(message, pythonPath) || lastErrorLine(message) || "Docling failed.";
}
