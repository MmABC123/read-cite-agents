// Whether a vault path is inside `folder` (below it, not the folder itself).
export function isInsideFolder(filePath, folder) {
  const normalized = String(filePath || "").replace(/\\/g, "/");
  return normalized.startsWith(`${folder}/`);
}
