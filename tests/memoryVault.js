import { parse, stringify } from "yaml";
import { TFile } from "obsidian";
import { folderNode } from "./helpers.js";

// A vault in memory, for ReferenceLibrary: { app, files, trashed, text(path) }.
export function memoryVault() {
  const files = new Map();
  const trashed = [];
  const makeFile = (path) => {
    const file = Object.assign(new TFile(), { path });
    file.name = path.split("/").pop();
    file.basename = file.name.replace(/\.[^.]+$/, "");
    file.extension = file.name.split(".").pop();
    file.stat = { size: 0, mtime: 1 };
    return file;
  };
  const frontmatterOf = (text) => {
    const match = text.match(/^---\n([\s\S]*?)\n---/);
    return match ? parse(match[1]) || {} : null;
  };
  const vault = {
    getMarkdownFiles: () => [...files.values()].filter((entry) => entry.file.extension === "md").map((entry) => entry.file),
    getFiles: () => [...files.values()].map((entry) => entry.file),
    getAbstractFileByPath: (path) => files.get(path)?.file || folderNode([...files.values()].map((entry) => entry.file), path),
    create: async (path, text) => {
      if (files.has(path)) throw new Error("exists");
      const file = makeFile(path);
      files.set(path, { file, text });
      return file;
    },
    createBinary: async (path, data) => {
      const file = makeFile(path);
      files.set(path, { file, data });
      return file;
    },
    modifyBinary: async (file, data) => {
      files.get(file.path).data = data;
    },
    createFolder: async () => {},
    adapter: { exists: async () => true },
    process: async (file, transform) => {
      const entry = files.get(file.path);
      entry.text = transform(entry.text);
    },
    cachedRead: async (file) => files.get(file.path).text
  };
  const app = {
    vault,
    metadataCache: {
      getFileCache: (file) => {
        const entry = files.get(file.path);
        if (!entry?.text) return null;
        // Body links only, like Obsidian (frontmatter links are reported separately).
        const body = entry.text.replace(/^---\n[\s\S]*?\n---/, "");
        const links = Array.from(body.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g), (match) => ({ link: match[1] }));
        const blocks = Object.fromEntries(Array.from(body.matchAll(/\^([A-Za-z0-9-]+)\s*$/gm), (match) => [match[1], {}]));
        return { frontmatter: frontmatterOf(entry.text), links, blocks };
      },
      getFirstLinkpathDest: (link) => files.get(link)?.file || null
    },
    fileManager: {
      processFrontMatter: async (file, mutate) => {
        const entry = files.get(file.path);
        const frontmatter = frontmatterOf(entry.text) || {};
        mutate(frontmatter);
        entry.text = entry.text.replace(/^---\n[\s\S]*?\n---/, `---\n${stringify(frontmatter, { lineWidth: 0 }).trimEnd()}\n---`);
      },
      trashFile: async (file) => {
        trashed.push(file.path);
        files.delete(file.path);
      },
      renameFile: async (file, newPath) => {
        const entry = files.get(file.path);
        files.delete(file.path);
        const moved = makeFile(newPath);
        files.set(newPath, { ...entry, file: moved });
        Object.assign(file, moved);
      }
    }
  };
  return { app, files, trashed, text: (path) => files.get(path)?.text };
}
