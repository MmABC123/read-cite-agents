// An esbuild plugin that makes `import files from "rca:word-addin"` give the Word add-in's files
// (integrations/word: the task pane, its scripts, CSL styles and icons) as { "path": Buffer-ready
// [encoding, data] }, so main.js carries them and the Word server (src/word/server.js) serves them
// from memory. A plugin installed from the community list gets only main.js, manifest.json and
// styles.css, so nothing may be read from the plugin folder. Used by esbuild.config.mjs and
// tests/run.mjs.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const addinDir = path.join(root, "integrations/word");
const TEXT = new Set([".html", ".js", ".css", ".csl", ".xml", ".json"]);

function addinFiles(dir = addinDir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".")) return [];
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? addinFiles(full) : [full];
  });
}

export function wordAddinPlugin() {
  return {
    name: "rca-word-addin",
    setup(build) {
      build.onResolve({ filter: /^rca:word-addin$/ }, () => ({ path: "word-addin", namespace: "rca-word-addin" }));
      build.onLoad({ filter: /.*/, namespace: "rca-word-addin" }, () => {
        const files = addinFiles();
        const entries = files.map((file) => {
          const relative = path.relative(addinDir, file).split(path.sep).join("/");
          const text = TEXT.has(path.extname(file).toLowerCase());
          return [relative, text ? ["utf8", readFileSync(file, "utf8")] : ["base64", readFileSync(file).toString("base64")]];
        });
        return {
          contents: `export default ${JSON.stringify(Object.fromEntries(entries))};`,
          loader: "js",
          watchFiles: files,
          watchDirs: [addinDir]
        };
      });
    }
  };
}
