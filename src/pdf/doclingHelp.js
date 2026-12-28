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

// The Python of the virtual environment the guide and the install command make: ~/docling-env.
export function venvPython(home, platform = process.platform) {
  return platform === "win32" ? path.win32.join(home, "docling-env", "Scripts", "python.exe") : path.posix.join(home, "docling-env", "bin", "python");
}

// Where Docling's Python may be when none is set: first the virtual environment the guide makes
// (~/docling-env), then the usual Python installs.
export function doclingCandidates(home, platform = process.platform) {
  const venv = home ? [venvPython(home, platform)] : [];
  if (platform === "win32") return venv;
  return [...venv, "/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"];
}

// The environment for Docling's Python: with a model download address, Docling (through Hugging
// Face's library) downloads its models from there.
export function doclingEnv(endpoint, base = process.env) {
  const address = String(endpoint || "").trim().replace(/\/+$/, "");
  return address ? { ...base, HF_ENDPOINT: address } : base;
}

// Mirrors for mainland China, where PyPI, GitHub and Hugging Face are slow or blocked: Tsinghua
// University's for the packages, and one of Hugging Face for the models.
export const PYPI_MIRROR = "https://pypi.tuna.tsinghua.edu.cn/simple";
export const MODEL_MIRROR = "https://hf-mirror.com";

// The version of Docling to install, one whose full texts were checked. A newer one isn't better by
// itself: 2.159.2, with docling-parse 7, ran numbers in tables together ("12.95 6 1.05" became
// "12.9561.05"), which the AI would then read as other numbers. Before raising it, convert papers
// with numeric tables with both versions and compare them.
export const DOCLING_VERSION = "2.69.1";

// Whether a Docling is newer than the checked version, and so may run numbers in tables together.
export function isNewerDocling(version) {
  const parts = (value) => String(value || "").split(".").map((part) => parseInt(part, 10) || 0);
  const checked = parts(DOCLING_VERSION);
  const other = parts(version);
  const differs = checked.findIndex((part, index) => part !== (other[index] || 0));
  return differs !== -1 && (other[differs] || 0) > checked[differs];
}

// What to install, as pip and uv take it. Intel Macs get the last PyTorch made for them, 2.2,
// which needs NumPy 1.
function doclingPackages(platform, arch) {
  return `docling==${DOCLING_VERSION}${platform === "darwin" && arch === "x64" ? " 'numpy<2'" : ""}`;
}

// The command that installs Docling in ~/docling-env, for the user to paste into a terminal (on
// Windows, PowerShell). Obsidian's policies don't let a plugin install its own dependencies, so the
// user always runs it. Normally uv (https://docs.astral.sh/uv/) does it: it needs no Python on the
// computer and brings a version that suits Docling. With mirrors, pip does it, with the Python
// that is there, since uv itself comes from GitHub. Running it again after it was interrupted
// carries on with the same environment.
export function doclingInstallCommand({ platform = process.platform, arch = process.arch, mirror = false } = {}) {
  const docling = doclingPackages(platform, arch);
  if (platform === "win32") {
    const python = '"$HOME\\docling-env\\Scripts\\python.exe"';
    if (mirror) return `py -m venv "$HOME\\docling-env"; & ${python} -m pip install --upgrade pip -i ${PYPI_MIRROR}; & ${python} -m pip install ${docling} -i ${PYPI_MIRROR}`;
    const uv = '& "$HOME\\.local\\bin\\uv.exe"';
    return [
      '$env:UV_INSTALL_DIR="$HOME\\.local\\bin"',
      "$env:UV_NO_MODIFY_PATH=1",
      "powershell -ExecutionPolicy ByPass -c 'irm https://astral.sh/uv/install.ps1 | iex'",
      `if (!(Test-Path ${python})) { ${uv} venv --python 3.12 "$HOME\\docling-env" }`,
      `${uv} pip install --python ${python} ${docling}`
    ].join("; ");
  }
  const python = "~/docling-env/bin/python";
  if (mirror) return `python3 -m venv ~/docling-env && ${python} -m pip install --upgrade pip -i ${PYPI_MIRROR} && ${python} -m pip install ${docling} -i ${PYPI_MIRROR}`;
  return [
    'curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$HOME/.local/bin" UV_NO_MODIFY_PATH=1 sh',
    `{ [ -x ${python} ] || ~/.local/bin/uv venv --python 3.12 ~/docling-env; }`,
    `~/.local/bin/uv pip install --python ${python} ${docling}`
  ].join(" && ");
}

// The same as instructions for the user's coding AI, which can also deal with what goes wrong.
export function doclingAiInstructions({ platform = process.platform, arch = process.arch, mirror = false } = {}) {
  const windows = platform === "win32";
  const system = windows ? "Windows" : platform === "darwin" ? `macOS (${arch === "x64" ? "Intel" : "Apple silicon"})` : "Linux";
  const python = windows ? "%USERPROFILE%\\docling-env\\Scripts\\python.exe" : "~/docling-env/bin/python";
  return [
    "Please install Docling (https://github.com/docling-project/docling) on this computer, for the Obsidian plugin Read Cite + Agents, which uses it to turn PDFs into text.",
    "",
    `- System: ${system}.`,
    `- Put it in a virtual environment of its own, docling-env in my home folder, with Python 3.10 to 3.12: the plugin looks for ${python}.`,
    `- This command should do it${windows ? " (in PowerShell)" : ""}: ${doclingInstallCommand({ platform, arch, mirror })}`,
    ...(mirror ? [`- I'm in mainland China: use mirrors, such as ${PYPI_MIRROR} for PyPI.`] : []),
    `- Keep to Docling ${DOCLING_VERSION}, even if there is a newer version: the plugin was checked with it, and some newer ones run numbers in tables together.`,
    "- It takes a few gigabytes: check that there is room first. Don't change the system's Python or any other environment, and don't touch my Obsidian vault.",
    `- Check it with: ${python} -c "from docling.document_converter import DocumentConverter"`,
    "- If something fails, find out why and fix it. At the end, tell me whether it works. The plugin's settings find it by themselves.",
    ""
  ].join("\n");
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
    return `Docling isn't installed in this Python. Install it in Terminal: ${quoted} -m pip install docling==${DOCLING_VERSION}`;
  }
  const missing = text.match(/No module named ['"]?([\w.]+)/);
  if (missing) {
    return `Docling's install is incomplete (no ${missing[1]}). Reinstall it in Terminal: ${quoted} -m pip install --upgrade docling==${DOCLING_VERSION}`;
  }
  if (/(huggingface|hf_hub|HfHub|snapshot_download|LocalEntryNotFound|on the Hub|ConnectTimeout|ConnectionError|Max retries exceeded|SSLError)/i.test(text)) {
    return `Docling couldn't download its models. Check the internet connection; where huggingface.co is slow or blocked, set a Model download address in the Full text settings, under More options. (${lastErrorLine(text)})`;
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
