// Whether a vault path is inside `folder` (below it, not the folder itself).
export function isInsideFolder(filePath, folder) {
  const normalized = String(filePath || "").replace(/\\/g, "/");
  return normalized.startsWith(`${folder}/`);
}

// The files inside one vault folder, at any depth, optionally only those with one of `extensions`.
// The plugin keeps its references, styles and notes in its own folders, so it walks those rather than
// listing every file in the vault. A folder is a node with children (TFolder).
export function filesInFolder(vault, folder, extensions = null) {
  const files = [];
  const walk = (node) => {
    for (const child of node.children) {
      if (Array.isArray(child.children)) walk(child);
      else if (!extensions || extensions.includes(String(child.extension).toLowerCase())) files.push(child);
    }
  };
  const root = vault.getAbstractFileByPath(folder);
  if (Array.isArray(root?.children)) walk(root);
  return files;
}
