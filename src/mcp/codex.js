import * as childProcess from "child_process";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import MCP_SERVER_SOURCE from "rca:mcp-server";

// Codex (the app, the CLI and the IDE extension) reads the library through the same MCP server as
// Claude (server.js). Codex has no extension package like Claude's .mcpb: its MCP servers are
// listed in ~/.codex/config.toml (or $CODEX_HOME/config.toml), which all three share. So the plugin
// writes the server, carried in main.js (esbuild.mcp.mjs), to its own folder as mcp-server.cjs, and
// adds it to that file as [mcp_servers.rca]: `node mcp-server.cjs --vault <vault>`. The server file
// is rewritten when the plugin loads after an update, so Codex always runs the current server.

export const CODEX_SERVER_NAME = "rca";
export const SERVER_FILENAME = "mcp-server.cjs";
const MIN_NODE_MAJOR = 18;

// --- config.toml (pure) --------------------------------------------------------------------------

// A table header's key ("mcp_servers.rca" for [mcp_servers.rca] or [mcp_servers."rca"]), or null.
function tableKey(line) {
  const match = line.match(/^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/);
  return match ? match[1].split(".").map((part) => part.trim().replace(/^"(.*)"$|^'(.*)'$/, "$1$2")).join(".") : null;
}

function isServerTable(key, name) {
  return key === `mcp_servers.${name}` || key.startsWith(`mcp_servers.${name}.`);
}

// The config's lines, each with the table it is in (header lines carry their own key). Lines inside
// a multi-line string are never headers.
function linesWithTables(toml) {
  let table = "";
  let inString = false;
  return String(toml || "").split("\n").map((line) => {
    if (!inString) {
      const key = tableKey(line);
      if (key !== null) table = key;
    }
    if ((line.match(/"""|'''/g) || []).length % 2 === 1) inString = !inString;
    return { line, table };
  });
}

// The config without the server's tables ([mcp_servers.rca] and [mcp_servers.rca.*]).
export function withoutCodexServer(toml, name = CODEX_SERVER_NAME) {
  const kept = linesWithTables(toml).filter(({ table }) => !isServerTable(table, name)).map(({ line }) => line);
  const text = kept.join("\n").replace(/\n{3,}/g, "\n\n").replace(/\s+$/, "");
  return text ? `${text}\n` : "";
}

// A TOML basic string (JSON's escapes are valid TOML).
function tomlString(value) {
  return JSON.stringify(String(value));
}

// The config with the server set to run `command args…` (replacing any earlier entry of that name).
export function withCodexServer(toml, { command, args }, name = CODEX_SERVER_NAME) {
  const rest = withoutCodexServer(toml, name);
  const table = [
    `[mcp_servers.${name}]`,
    `command = ${tomlString(command)}`,
    `args = [${args.map(tomlString).join(", ")}]`
  ].join("\n");
  return `${rest}${rest ? "\n" : ""}${table}\n`;
}

// The server's entry in the config → { command, args } (null where a value isn't a plain string or
// list of strings), or null when there is none.
export function codexServerEntry(toml, name = CODEX_SERVER_NAME) {
  const lines = linesWithTables(toml).filter(({ table }) => table === `mcp_servers.${name}`);
  if (lines.length === 0) return null;
  const value = (key) => {
    for (const { line } of lines) {
      const match = line.match(new RegExp(`^\\s*${key}\\s*=\\s*(.+?)\\s*$`));
      if (!match) continue;
      try {
        return JSON.parse(match[1]);
      } catch {
        return null;
      }
    }
    return null;
  };
  const command = value("command");
  const args = value("args");
  return {
    command: typeof command === "string" ? command : null,
    args: Array.isArray(args) && args.every((arg) => typeof arg === "string") ? args : null
  };
}

// The args that run this plugin's server on this vault.
export function serverArgs(serverPath, vault) {
  return [serverPath, "--vault", vault];
}

// Whether an entry runs this plugin's server on this vault.
export function isCurrentEntry(entry, serverPath, vault) {
  const want = serverArgs(serverPath, vault);
  return Boolean(entry?.command && entry.args && entry.args.length === want.length && entry.args.every((arg, i) => arg === want[i]));
}

// --- files and Node ------------------------------------------------------------------------------

export function codexConfigPath(env = process.env, home = os.homedir()) {
  return path.join(env.CODEX_HOME || path.join(home, ".codex"), "config.toml");
}

export function serverPath(plugin) {
  return path.join(plugin.pluginDirectory, SERVER_FILENAME);
}

function vaultPath(plugin) {
  return plugin.app.vault.adapter.basePath;
}

async function readText(file) {
  try {
    return await fs.readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

// Writes the server to the plugin folder when it is missing or differs. → its path.
export async function writeServerFile(plugin) {
  const file = serverPath(plugin);
  if (await readText(file) !== MCP_SERVER_SOURCE) await fs.writeFile(file, MCP_SERVER_SOURCE, "utf8");
  return file;
}

// After the plugin is updated: brings an existing server file up to date (nothing when there is none).
export async function refreshServerFile(plugin) {
  if (await readText(serverPath(plugin)) === null) return;
  await writeServerFile(plugin);
}

// "v22.3.0" → 22, or null.
export function nodeMajor(version) {
  const match = String(version || "").trim().match(/^v?(\d+)\./);
  return match ? Number(match[1]) : null;
}

function run(command, args, { timeout = 8000, shell = false } = {}) {
  return new Promise((resolve) => {
    childProcess.execFile(command, args, { timeout, shell, windowsHide: true }, (error, stdout) => {
      resolve(error ? null : String(stdout || "").trim());
    });
  });
}

// Places Node is usually installed. Obsidian started from the Dock doesn't have the user's PATH, so
// the user's login shell is asked too.
async function nodeCandidates() {
  const home = os.homedir();
  if (process.platform === "win32") {
    const found = (await run("where", ["node"])) || "";
    return [...found.split(/\r?\n/), path.join(process.env.ProgramFiles || "C:\\Program Files", "nodejs", "node.exe")];
  }
  const fromShell = (await run(process.env.SHELL || "/bin/zsh", ["-lc", "command -v node"])) || "";
  let nvm = [];
  try {
    const versions = await fs.readdir(path.join(home, ".nvm/versions/node"));
    nvm = versions.sort((a, b) => (nodeMajor(b) || 0) - (nodeMajor(a) || 0)).map((version) => path.join(home, ".nvm/versions/node", version, "bin/node"));
  } catch {
    // no nvm
  }
  return [fromShell.split("\n").pop(), "/opt/homebrew/bin/node", "/usr/local/bin/node", path.join(home, ".local/bin/node"), path.join(home, ".volta/bin/node"), ...nvm, "/usr/bin/node"];
}

// The first Node 18 or later found, as an absolute path → { command, version } or null.
export async function findNode() {
  for (const candidate of [...new Set((await nodeCandidates()).filter((entry) => entry && path.isAbsolute(entry)))]) {
    const version = await run(candidate, ["--version"]);
    if ((nodeMajor(version) || 0) >= MIN_NODE_MAJOR) return { command: candidate, version };
  }
  return null;
}

// --- connecting ----------------------------------------------------------------------------------

// → { configPath, entry, current }: Codex's entry for the server, and whether it runs this
// plugin's server on this vault.
export async function codexStatus(plugin) {
  const configPath = codexConfigPath();
  const entry = codexServerEntry(await readText(configPath) || "");
  return { configPath, entry, current: isCurrentEntry(entry, serverPath(plugin), vaultPath(plugin)) };
}

// Writes the server file and adds it to Codex's config (a copy of the config is kept next to it as
// config.toml.rca-backup). → { node, configPath }.
export async function connectCodex(plugin) {
  const node = await findNode();
  if (!node) throw new Error(`Node.js ${MIN_NODE_MAJOR} or later was not found. Install it from nodejs.org, then connect again.`);
  const file = await writeServerFile(plugin);
  const configPath = codexConfigPath();
  const before = await readText(configPath);
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  if (before !== null) await fs.writeFile(`${configPath}.rca-backup`, before, "utf8");
  await fs.writeFile(configPath, withCodexServer(before || "", { command: node.command, args: serverArgs(file, vaultPath(plugin)) }), "utf8");
  return { node, configPath };
}

// Removes the server from Codex's config.
export async function disconnectCodex() {
  const configPath = codexConfigPath();
  const before = await readText(configPath);
  if (before === null) return;
  await fs.writeFile(`${configPath}.rca-backup`, before, "utf8");
  await fs.writeFile(configPath, withoutCodexServer(before), "utf8");
}
