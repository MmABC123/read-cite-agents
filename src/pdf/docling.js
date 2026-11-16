import { Notice } from "obsidian";
import { promises as fs } from "fs";
import * as path from "path";
import CONVERTER_SOURCE from "../../converter.py";
import { CONVERTER_SCRIPT_FILENAME } from "../constants.js";
import { testDoclingPython } from "./conversion.js";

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

// The Python with Docling: the one set in the settings, else the first common install that has
// it (remembered in the settings).
export async function resolveDoclingPython(plugin) {
  const configured = String(plugin.settings.doclingPythonPath || "").trim();
  if (configured) return configured;
  for (const candidate of ["/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"]) {
    try {
      await testDoclingPython(candidate);
    } catch {
      continue;
    }
    plugin.settings.doclingPythonPath = candidate;
    await plugin.saveSettings();
    new Notice(`Read Cite + Agents: using Docling from ${candidate}.`);
    return candidate;
  }
  throw new Error("Docling was not found. Install it (pip install docling) and set its Python in the Read Cite + Agents settings.");
}
