import { Notice } from "obsidian";
import { existsSync, promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import CONVERTER_SOURCE from "../../converter.py";
import { CONVERTER_SCRIPT_FILENAME } from "../constants.js";
import { testDoclingPython } from "./conversion.js";
import { doclingCandidates, doclingEnv, normalizePythonPath } from "./doclingHelp.js";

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

// The first common install that has Docling (~/docling-env first) → its path and version, or null.
// onlyVenv: just ~/docling-env, without starting the system's Python (on a Mac without Apple's
// command line tools, /usr/bin/python3 offers to install them), for checks nobody asked for.
export async function findDoclingPython({ onlyVenv = false } = {}) {
  const candidates = doclingCandidates(os.homedir());
  for (const candidate of onlyVenv ? candidates.slice(0, 1) : candidates) {
    if (!existsSync(candidate)) continue;
    try {
      return { path: candidate, version: await testDoclingPython(candidate) };
    } catch {
      // not here
    }
  }
  return null;
}

// The Python with Docling: the one set in the settings, else the first common install that has
// it (remembered in the settings).
export async function resolveDoclingPython(plugin) {
  const configured = configuredDoclingPython(plugin);
  if (configured) return configured;
  const found = await findDoclingPython();
  if (!found) throw new Error(`Docling was not found. Install it (see "How to install Docling" in the Read Cite + Agents settings) and set its Python there.`);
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
  const result = python
    ? testDoclingPython(python).then((version) => ({ python, version }), (error) => ({ python, error: error.message }))
    : findDoclingPython({ onlyVenv: !everywhere }).then((found) => (found ? { python: found.path, version: found.version, found: true } : { python: "", error: "not set" }));
  plugin.doclingCheck = { python, result };
  return result;
}

// A Python found with Docling (checkDoclingPython's found) is kept in the settings.
export async function keepFoundDocling(plugin, result) {
  plugin.settings.doclingPythonPath = result.python;
  await plugin.saveSettings();
  plugin.doclingCheck = { python: result.python, result: Promise.resolve({ python: result.python, version: result.version }) };
}
