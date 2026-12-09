import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { TFolder } from "obsidian";

export const FIXTURE_ITEMS = path.resolve("tests/fixtures/items");

// Parses the frontmatter Read Cite + Agents writes: scalars are JSON-quoted strings or numbers, lists are "  - ".
export function parseFrontmatter(text) {
  const lines = text.split("\n");
  const result = {};
  if (lines[0] !== "---") return result;
  let key = null;
  for (let i = 1; i < lines.length && lines[i] !== "---"; i += 1) {
    const item = lines[i].match(/^ {2}- (.*)$/);
    if (item) {
      result[key].push(JSON.parse(item[1]));
      continue;
    }
    const pair = lines[i].match(/^([\w-]+):(?: (.*))?$/);
    key = pair[1];
    result[key] = pair[2] === undefined ? [] : /^"/.test(pair[2]) ? JSON.parse(pair[2]) : Number(pair[2]);
  }
  return result;
}

// The folder at `folderPath` over a flat list of files, as Obsidian gives it (a TFolder with its
// children, files and folders), or null when no file is inside it.
export function folderNode(files, folderPath) {
  const prefix = `${folderPath}/`;
  const inside = files.filter((file) => file.path.startsWith(prefix));
  if (!inside.length) return null;
  const children = new Map();
  for (const file of inside) {
    const rest = file.path.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash < 0) children.set(rest, file);
    else if (!children.has(rest.slice(0, slash))) children.set(rest.slice(0, slash), folderNode(files, prefix + rest.slice(0, slash)));
  }
  return Object.assign(new TFolder(), { path: folderPath, children: [...children.values()] });
}

// An in-memory vault over the fixture notes, shaped like the parts of App the code touches.
export function fixtureVault(folder, vaultFolder) {
  const files = readdirSync(folder).filter((name) => name.endsWith(".md")).map((name) => {
    const text = readFileSync(path.join(folder, name), "utf8");
    return { path: `${vaultFolder}/${name}`, basename: name.slice(0, -3), extension: "md", text, frontmatter: parseFrontmatter(text) };
  });
  return {
    files,
    app: {
      vault: {
        getMarkdownFiles: () => files,
        getFiles: () => files,
        cachedRead: async (file) => file.text,
        getAbstractFileByPath: (filePath) => files.find((file) => file.path === filePath) || folderNode(files, filePath)
      },
      metadataCache: {
        getFileCache: (file) => ({ frontmatter: file.frontmatter }),
        getFirstLinkpathDest: () => null,
        resolvedLinks: {}
      }
    }
  };
}
