// esbuild plugins that let main.js carry the files of the plugin's own add-ons:
//
//   import files from "rca:word-addin"          integrations/word: the task pane, its scripts, CSL
//                                               styles and icons, served from memory by the Word
//                                               server (src/word/server.js)
//   import files from "rca:browser-extension"   integrations/browser/extension, saved to a folder for
//                                               the browser (src/connector/extensionFolder.js)
//
// Each gives { "path": Buffer-ready [encoding, data] }. A plugin installed from the community list
// gets only main.js, manifest.json and styles.css, so nothing may be read from the plugin folder.
// Used by esbuild.config.mjs and tests/run.mjs.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const TEXT = new Set([".html", ".js", ".css", ".csl", ".xml", ".json"]);

function filesIn(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".")) return [];
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesIn(full) : [full];
  });
}

function folderPlugin(name, folder) {
  const dir = path.join(root, folder);
  return {
    name: `rca-${name}`,
    setup(build) {
      build.onResolve({ filter: new RegExp(`^rca:${name}$`) }, () => ({ path: name, namespace: `rca-${name}` }));
      build.onLoad({ filter: /.*/, namespace: `rca-${name}` }, () => {
        const files = filesIn(dir);
        const entries = files.map((file) => {
          const relative = path.relative(dir, file).split(path.sep).join("/");
          const text = TEXT.has(path.extname(file).toLowerCase());
          return [relative, text ? ["utf8", readFileSync(file, "utf8")] : ["base64", readFileSync(file).toString("base64")]];
        });
        return {
          contents: `export default ${JSON.stringify(Object.fromEntries(entries))};`,
          loader: "js",
          watchFiles: files,
          watchDirs: [dir]
        };
      });
    }
  };
}

export const addinPlugins = () => [
  folderPlugin("word-addin", "integrations/word"),
  folderPlugin("browser-extension", "integrations/browser/extension")
];
