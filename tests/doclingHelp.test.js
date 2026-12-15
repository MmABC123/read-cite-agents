// Sample data: the paths and error messages here are made up (see tests/README.md). Tests are not
// shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { doclingCandidates, doclingEnv, doclingHint, explainDoclingError, normalizePythonPath } from "../src/pdf/doclingHelp.js";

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
  assert.equal(explainDoclingError(notInstalled, python), `Docling isn't installed in this Python. Install it in Terminal: "${python}" -m pip install docling`);
  const partial = "Traceback (most recent call last):\nModuleNotFoundError: No module named 'docling_core'";
  assert.match(explainDoclingError(partial, python), /incomplete \(no docling_core\).*pip install --upgrade docling/);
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
