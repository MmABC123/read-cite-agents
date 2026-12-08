import * as childProcess from "child_process";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import MCP_SERVER_SOURCE from "rca:mcp-server";

// Codex (the app, the CLI and the IDE extension), Gemini and other apps read the library through the
// same MCP server as Claude (server.js). The plugin writes the server, carried in main.js
// (esbuild.mcp.mjs), to its own folder as mcp-server.cjs, and gives the researcher what to paste: for
// Codex the [mcp_servers.rca] table of ~/.codex/config.toml (or $CODEX_HOME/config.toml), which all
// three Codex apps share; for other apps the command line. It never changes Codex's config itself; it
// only reads it, to say whether Codex already runs this server on this vault. The server file is
// rewritten when the plugin loads after an update, so the apps always run the current server.

export const CODEX_SERVER_NAME = "rca";
export const SERVER_FILENAME = "mcp-server.cjs";
const MIN_NODE_MAJOR = 18;

// --- config.toml (pure) --------------------------------------------------------------------------

// A table header's key ("mcp_servers.rca" for [mcp_servers.rca] or [mcp_servers."rca"]), or null.
function tableKey(line) {
  const match = line.match(/^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/);
  return match ? match[1].split(".").map((part) => part.trim().replace(/^"(.*)"$|^'(.*)'$/, "$1$2")).join(".") : null;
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

// A TOML basic string (JSON's escapes are valid TOML).
function tomlString(value) {
  return JSON.stringify(String(value));
}

// The table to paste into Codex's config, to run `command args…`.
export function codexTable({ command, args }, name = CODEX_SERVER_NAME) {
  return `[mcp_servers.${name}]\ncommand = ${tomlString(command)}\nargs = [${args.map(tomlString).join(", ")}]\n`;
}

// The command line for apps that take one: a part with spaces or quotes is put in double quotes
// (backslashes kept as they are, for Windows paths).
export function commandLine(command, args) {
  return [command, ...args].map((part) => (/[\s"']/.test(part) ? `"${part.replace(/"/g, '\\"')}"` : part)).join(" ");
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

// --- what the settings show ------------------------------------------------------------------------

// → { configPath, entry, current, node, serverFile, toml, command }: Codex's entry for the server and
// whether it runs this plugin's server on this vault; Node (or null); and what to paste: the table for
// Codex's config and the command line for other apps. Reads only; the server file is written when
// one of them is copied (writeServerFile).
export async function mcpSetup(plugin) {
  const configPath = codexConfigPath();
  const serverFile = serverPath(plugin);
  const vault = vaultPath(plugin);
  const entry = codexServerEntry(await readText(configPath) || "");
  const node = await findNode();
  const run = { command: node?.command || "node", args: serverArgs(serverFile, vault) };
  return {
    configPath,
    entry,
    current: isCurrentEntry(entry, serverFile, vault),
    node,
    serverFile,
    toml: codexTable(run),
    command: commandLine(run.command, run.args)
  };
}
