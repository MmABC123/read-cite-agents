// Sample data: the paths and error messages here are made up (see tests/README.md). Tests are not
// shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOCLING_VERSION, MODEL_MIRROR, PYPI_MIRROR, doclingAiInstructions, doclingCandidates, doclingEnv, doclingHint, doclingInstallCommand, explainDoclingError, isNewerDocling, normalizePythonPath } from "../src/pdf/doclingHelp.js";

test("a typed or pasted Python path is made a full path", () => {
  assert.equal(normalizePythonPath("  ~/docling-env/bin/python ", "/Users/sam"), "/Users/sam/docling-env/bin/python");
  assert.equal(normalizePythonPath("'/opt/py/bin/python3'", "/Users/sam"), "/opt/py/bin/python3");
  assert.equal(normalizePythonPath("\"~/env/bin/python\"", "/Users/sam"), "/Users/sam/env/bin/python");
  assert.equal(normalizePythonPath("/usr/bin/python3", "/Users/sam"), "/usr/bin/python3");
  assert.equal(normalizePythonPath("", "/Users/sam"), "");
  assert.equal(normalizePythonPath(undefined, "/Users/sam"), "");
});

test("Docling is looked for in ~/docling-env first", () => {
  const mac = doclingCandidates("/Users/sam", "darwin");
  assert.equal(mac[0], "/Users/sam/docling-env/bin/python");
  assert.ok(mac.includes("/usr/bin/python3"));
  assert.deepEqual(doclingCandidates("C:\\Users\\sam", "win32"), ["C:\\Users\\sam\\docling-env\\Scripts\\python.exe"]);
});

test("a Docling newer than the checked one is told apart", () => {
  for (const version of ["2.69.2", "2.70.0", "2.159.2", "3.0"]) assert.equal(isNewerDocling(version), true, version);
  for (const version of [DOCLING_VERSION, "2.69", "2.8.3", "1.200.0", "installed", "", undefined]) assert.equal(isNewerDocling(version), false, String(version));
});

test("a model download address becomes HF_ENDPOINT", () => {
  const base = { PATH: "/usr/bin" };
  assert.equal(doclingEnv("", base), base);
  assert.deepEqual(doclingEnv(" https://mirror.example.org/ ", base), { PATH: "/usr/bin", HF_ENDPOINT: "https://mirror.example.org" });
});

test("Docling's errors say what to do", () => {
  const python = "/Users/sam/docling-env/bin/python";
  assert.match(explainDoclingError("spawn /Users/sam/nope ENOENT", "/Users/sam/nope"), /There is no Python at \/Users\/sam\/nope/);
  assert.match(explainDoclingError("spawn /Users/sam/docling-env EACCES", "/Users/sam/docling-env"), /can't be run/);
  const notInstalled = "Traceback (most recent call last):\n  File \"<string>\", line 1, in <module>\nModuleNotFoundError: No module named 'docling'";
  assert.equal(explainDoclingError(notInstalled, python), `Docling isn't installed in this Python. Install it in Terminal: "${python}" -m pip install docling==${DOCLING_VERSION}`);
  const partial = "Traceback (most recent call last):\nModuleNotFoundError: No module named 'docling_core'";
  assert.match(explainDoclingError(partial, python), /incomplete \(no docling_core\).*pip install --upgrade docling==/);
  const submodule = "ModuleNotFoundError: No module named 'docling.models.stages'";
  assert.match(explainDoclingError(submodule, python), /incomplete \(no docling\.models\.stages\)/);
  const offline = "huggingface_hub.errors.LocalEntryNotFoundError: An error happened while trying to locate the files on the Hub";
  assert.match(explainDoclingError(offline, python), /couldn't download its models.*Model download address/);
  const crash = "Traceback (most recent call last):\n  File \"x.py\", line 3\nRuntimeError: something odd\n";
  assert.equal(explainDoclingError(crash, python), "RuntimeError: something odd");
});

test("the converter's own errors are kept unless they are known ones", () => {
  assert.equal(doclingHint("The PDF is password-protected."), null);
  assert.match(doclingHint("(MaxRetryError(\"HTTPSConnectionPool(host='huggingface.co', port=443): Max retries exceeded\"))"), /couldn't download its models/);
});

test("the install command fits the system, and installs where the plugin looks", () => {
  const mac = doclingInstallCommand({ platform: "darwin", arch: "arm64" });
  assert.match(mac, /uv venv --python 3\.12 ~\/docling-env/);
  assert.match(mac, /--python ~\/docling-env\/bin\/python docling==[\d.]+$/);
  assert.doesNotMatch(mac, /\n/, "one line, so that pasting runs it once");
  assert.match(doclingInstallCommand({ platform: "darwin", arch: "x64" }), / docling==[\d.]+ 'numpy<2'$/, "its last PyTorch needs NumPy 1");
  const windows = doclingInstallCommand({ platform: "win32", arch: "x64" });
  assert.match(windows, /"\$HOME\\docling-env\\Scripts\\python\.exe" docling==[\d.]+$/);
  assert.doesNotMatch(windows, /&&|~\//, "PowerShell, not a Unix shell");
  // With mirrors, nothing comes from the addresses that may be blocked.
  for (const platform of ["darwin", "linux", "win32"]) {
    const command = doclingInstallCommand({ platform, arch: "arm64", mirror: true });
    assert.ok(command.includes(PYPI_MIRROR));
    assert.ok(command.includes(`docling==${DOCLING_VERSION} `), "the checked version, not the latest");
    assert.doesNotMatch(command, /astral\.sh|github/);
  }
  assert.match(MODEL_MIRROR, /^https:/);
});

test("the instructions for an AI hold the command and keep it away from everything else", () => {
  const text = doclingAiInstructions({ platform: "darwin", arch: "arm64" });
  assert.ok(text.includes(doclingInstallCommand({ platform: "darwin", arch: "arm64" })));
  assert.match(text, new RegExp(`Keep to Docling ${DOCLING_VERSION}`));
  assert.match(text, /don't touch my Obsidian vault/);
  assert.match(doclingAiInstructions({ platform: "win32", arch: "x64", mirror: true }), /PowerShell.*\n.*mainland China/);
});

test("the guides install the same version as the command", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const file of ["docs/getting-started.md", "docs/getting-started.zh-CN.md", "docs/features.md", "docs/features.zh-CN.md"]) {
    const versions = [...(await readFile(file, "utf8")).matchAll(/pip install docling(\S*?)[`\s]/g)].map((match) => match[1]);
    assert.ok(versions.length > 0, file);
    for (const version of versions) assert.equal(version, `==${DOCLING_VERSION}`, file);
  }
});
