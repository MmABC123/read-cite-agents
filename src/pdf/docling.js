import { Notice } from "obsidian";
import { existsSync, promises as fs, readdirSync } from "fs";
import * as os from "os";
import * as path from "path";
import CONVERTER_SOURCE from "../../converter.py";
import { CONVERTER_SCRIPT_FILENAME } from "../constants.js";
import { testDoclingPython } from "./conversion.js";
import { doclingCandidates, doclingEnv, isNewerDocling, normalizePythonPath, venvPython } from "./doclingHelp.js";

// The Docling converter script. main.js carries it (converter.py), since a plugin installed from
// Obsidian's community list gets only main.js, manifest.json and styles.css; it is written to the
// plugin folder when missing or out of date. → its path.
export async function ensureConverterScript(plugin) {
  const file = path.join(plugin.pluginDirectory, CONVERTER_SCRIPT_FILENAME);
  let current = null;
  try {
    current = await fs.readFile(file, "utf8");
  } catch {
    // not written yet
  }
  if (current !== CONVERTER_SOURCE) await fs.writeFile(file, CONVERTER_SOURCE, "utf8");
  return file;
}

// The Python set in the settings, as a full path.
export function configuredDoclingPython(plugin) {
  return normalizePythonPath(plugin.settings.doclingPythonPath, os.homedir());
}

// The environment Docling's Python runs in (the model download address).
export function doclingEnvironment(plugin) {
  return doclingEnv(plugin.settings.doclingModelEndpoint);
}

// The version of Docling in ~/docling-env, "" for none: a look at its folders, without starting
// Python. While pip or uv is still installing there is none (or Docling doesn't load yet: test it
// to be sure).
export function venvDoclingVersion(home = os.homedir()) {
  const root = path.join(home, "docling-env");
  try {
    if (!existsSync(venvPython(home))) return "";
    const folders = process.platform === "win32"
      ? [path.join(root, "Lib", "site-packages")]
      : readdirSync(path.join(root, "lib")).map((name) => path.join(root, "lib", name, "site-packages"));
    const names = folders.filter((folder) => existsSync(folder)).flatMap((folder) => readdirSync(folder));
    return names.map((name) => name.match(/^docling-(\d.*)\.dist-info$/)?.[1]).find(Boolean) || "";
  } catch {
    return "";
  }
}

export function isDoclingInVenv(home = os.homedir()) {
  return Boolean(venvDoclingVersion(home));
}

// Whether this Python is the one in ~/docling-env.
export function isVenvPython(python, home = os.homedir()) {
  return path.normalize(python || "").startsWith(path.join(home, "docling-env") + path.sep);
}

// A Docling newer than the checked version is remembered, since full texts made before their
// Docling's version was recorded may come from it (fulltext.js, mayHaveMergedNumbers).
export async function rememberNewerDocling(plugin, version) {
  if (!isNewerDocling(version) || plugin.settings.doclingNewer === version) return;
  plugin.settings.doclingNewer = version;
  await plugin.saveSettings();
}

// Whether Full text is on but nobody has set up Docling: no Python set, and none in ~/docling-env.
export function needsDocling(plugin) {
  return plugin.isEnabled("fulltext") && !configuredDoclingPython(plugin) && !isDoclingInVenv();
}

// On a Mac without Apple's command line tools, /usr/bin/python3 only offers to install them.
function isPlaceholder(python) {
  return process.platform === "darwin" && python === "/usr/bin/python3"
    && !existsSync("/Library/Developer/CommandLineTools") && !existsSync("/Applications/Xcode.app");
}

// The first common install that has Docling (~/docling-env first) → its path and version, or null.
// onlyVenv: just ~/docling-env, for checks nobody asked for.
export async function findDoclingPython({ onlyVenv = false } = {}) {
  const candidates = doclingCandidates(os.homedir());
  for (const candidate of onlyVenv ? candidates.slice(0, 1) : candidates) {
    if (!existsSync(candidate) || isPlaceholder(candidate)) continue;
    try {
      return { path: candidate, version: await testDoclingPython(candidate) };
    } catch {
      // not here
    }
  }
  return null;
}

// No Docling on this computer: something to set up, not a failed conversion.
export class DoclingMissingError extends Error {
  constructor() {
    super("Docling isn't installed yet. Set it up under Full text in the Read Cite + Agents settings.");
    this.name = "DoclingMissingError";
  }
}

// The Python with Docling: the one set in the settings, else the first common install that has
// it (remembered in the settings). Without one, throws DoclingMissingError.
export async function resolveDoclingPython(plugin, { onlyVenv = false } = {}) {
  const configured = configuredDoclingPython(plugin);
  if (configured) return configured;
  const found = await findDoclingPython({ onlyVenv });
  if (!found) throw new DoclingMissingError();
  plugin.settings.doclingPythonPath = found.path;
  await plugin.saveSettings();
  new Notice(`Read Cite + Agents: using Docling from ${found.path}.`);
  return found.path;
}

// Whether Docling's Python works, for the settings' status: tested once per path while the
// plugin runs (loading Docling takes a few seconds), again after Test. When none is set, only
// ~/docling-env is looked in, unless everywhere (Test).
export function checkDoclingPython(plugin, { again = false, everywhere = false } = {}) {
  const python = configuredDoclingPython(plugin);
  const cache = plugin.doclingCheck;
  if (!again && cache?.python === python) return cache.result;
  const check = python
    ? testDoclingPython(python).then((version) => ({ python, version }), (error) => ({ python, error: error.message }))
    : findDoclingPython({ onlyVenv: !everywhere }).then((found) => (found ? { python: found.path, version: found.version, found: true } : { python: "", error: "not set" }));
  const result = check.then(async (found) => {
    await rememberNewerDocling(plugin, found.version);
    return found;
  });
  plugin.doclingCheck = { python, result };
  return result;
}

// A Python found with Docling (checkDoclingPython's found) is kept in the settings.
export async function keepFoundDocling(plugin, result) {
  plugin.settings.doclingPythonPath = result.python;
  await plugin.saveSettings();
  plugin.doclingCheck = { python: result.python, result: Promise.resolve({ python: result.python, version: result.version }) };
}
