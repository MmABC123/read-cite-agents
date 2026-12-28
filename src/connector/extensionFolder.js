// The browser extension's folder. main.js carries the extension's files (esbuild.addins.mjs), and
// Show the extension folder in the settings saves them next to the certificate (word/certificate.js),
// for the user to load in Chrome or Edge (docs/browser.md). The browser runs the extension from that
// folder, so it stays in one place for every vault, and outside the plugin's folder, which Obsidian
// deletes with the plugin. Once it is there, the plugin brings it up to date after its own update;
// the extension then reloads itself when it is next clicked (popup.js). Nothing is downloaded.

import * as fs from "fs/promises";
import * as path from "path";
import extensionFiles from "rca:browser-extension";
import { certificateDirectory } from "../word/certificate.js";

const MANIFEST = "manifest.json";

export function extensionFolder(...where) {
  return path.join(certificateDirectory(...where), "browser-extension", "rca-browser");
}

// → the version in the folder, or null without one (or with a manifest that can't be read).
async function savedVersion(folder) {
  try {
    return JSON.parse(await fs.readFile(path.join(folder, MANIFEST), "utf8")).version || null;
  } catch {
    return null;
  }
}

// Whether version a ("2.5.1") is older than b.
function isOlder(a, b) {
  const [left, right] = [a, b].map((version) => String(version).split(".").map(Number));
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if ((left[i] || 0) !== (right[i] || 0)) return (left[i] || 0) < (right[i] || 0);
  }
  return false;
}

// Saves the extension, with the plugin's version → its folder. The manifest goes last: its version
// says that the other files are there, so an interrupted save is made good the next time.
export async function saveExtension(version, folder = extensionFolder()) {
  for (const [name, [encoding, data]] of Object.entries(extensionFiles)) {
    if (name === MANIFEST) continue;
    const file = path.join(folder, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, Buffer.from(data, encoding));
  }
  const manifest = { ...JSON.parse(extensionFiles[MANIFEST][1]), version };
  await fs.writeFile(path.join(folder, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return folder;
}

// Brings a folder the user made up to date → whether it did. Another vault may have a newer plugin:
// its extension is left alone.
export async function refreshExtension(version, folder = extensionFolder()) {
  const saved = await savedVersion(folder);
  if (!saved || !isOlder(saved, version)) return false;
  await saveExtension(version, folder);
  return true;
}
