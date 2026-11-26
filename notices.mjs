// THIRD_PARTY_NOTICES.md as a comment, appended to every bundle that carries third-party code
// (main.js, the MCP server), so a copy installed from the community list keeps the notices too.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
export const NOTICES_PATH = path.join(root, "THIRD_PARTY_NOTICES.md");

export function noticesComment() {
  const text = readFileSync(NOTICES_PATH, "utf8").replaceAll("*/", "* /");
  return `/*!\n${text}*/`;
}
