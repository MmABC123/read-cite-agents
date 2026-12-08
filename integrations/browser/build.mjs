// Packs the browser extension (integrations/browser/extension) as integrations/browser/rca-browser.zip,
// with the plugin's version, for the release. Users unzip it and load it unpacked in Chrome or Edge
// (docs/getting-started.md, "Browser extension").
import { zipSync } from "fflate";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.join(here, "extension");
const { version } = JSON.parse(readFileSync(path.join(here, "../../manifest.json"), "utf8"));

const files = {};
const walk = (folder, prefix = "") => {
  for (const name of readdirSync(folder).sort()) {
    if (name.startsWith(".")) continue;
    const full = path.join(folder, name);
    if (statSync(full).isDirectory()) walk(full, `${prefix}${name}/`);
    else files[`rca-browser/${prefix}${name}`] = readFileSync(full);
  }
};
walk(source);
const manifest = JSON.parse(readFileSync(path.join(source, "manifest.json"), "utf8"));
files["rca-browser/manifest.json"] = Buffer.from(`${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
writeFileSync(path.join(here, "rca-browser.zip"), zipSync(files, { level: 9 }));
console.log(`Browser extension built: integrations/browser/rca-browser.zip (${version})`);
