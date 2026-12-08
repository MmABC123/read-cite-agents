import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  codexConfigPath, codexServerEntry, codexTable, commandLine, isCurrentEntry, mcpSetup, nodeMajor, serverArgs, writeServerFile
} from "../src/mcp/codex.js";

const OTHER = [
  'model = "gpt-5"',
  "",
  "[mcp_servers.node_repl]",
  'command = "/x/node_repl"',
  "",
  "[mcp_servers.node_repl.env]",
  'A = "1"',
  "",
  "[mcp_servers.rca]",
  'command = "/old/node"',
  'args = ["/old/server.js", "--vault", "/old/vault"]',
  "",
  "[mcp_servers.rca.env]",
  'B = "2"',
  "",
  '[projects."/Users/me/Ob"]',
  'trust_level = "trusted"',
  'notes = """',
  "[mcp_servers.rca]",
  '"""',
  ""
].join("\n");

test("Codex's entry is read from its config, and the table to paste reads back the same", () => {
  assert.deepEqual(codexServerEntry(OTHER), { command: "/old/node", args: ["/old/server.js", "--vault", "/old/vault"] });
  const args = serverArgs("C:\\Obs\\plugins\\rca\\mcp-server.cjs", "/Users/me/My \"Vault\"");
  const table = codexTable({ command: "/opt/homebrew/bin/node", args });
  assert.ok(table.startsWith("[mcp_servers.rca]\ncommand = \"/opt/homebrew/bin/node\"\n"));
  assert.deepEqual(codexServerEntry(`model = "gpt-5"\n\n${table}`), { command: "/opt/homebrew/bin/node", args });
  assert.ok(isCurrentEntry(codexServerEntry(table), args[0], args[2]));
  assert.ok(!isCurrentEntry(codexServerEntry(OTHER), args[0], args[2]));
  assert.deepEqual(codexServerEntry('[mcp_servers."rca"]\ncommand = \'/lit\'\n'), { command: null, args: null });
  assert.equal(codexServerEntry('[mcp_servers.other]\ncommand = "x"\n'), null);
  assert.equal(codexServerEntry('[projects.x]\nnotes = """\n[mcp_servers.rca]\ncommand = "y"\n"""\n'), null, "a header inside a multi-line string is text, not a table");
  assert.equal(codexTable({ command: "n", args: ["s"] }), '[mcp_servers.rca]\ncommand = "n"\nargs = ["s"]\n');
});

test("the command line for other apps quotes only what needs it, and keeps Windows backslashes", () => {
  assert.equal(commandLine("/usr/bin/node", ["/v/rca/mcp-server.cjs", "--vault", "/v"]), "/usr/bin/node /v/rca/mcp-server.cjs --vault /v");
  assert.equal(commandLine("node", ["C:\\My Vault\\s.cjs", "--vault", 'a"b']), 'node "C:\\My Vault\\s.cjs" --vault "a\\"b"');
});

test("Node versions and the config's place", () => {
  assert.equal(nodeMajor("v22.3.0"), 22);
  assert.equal(nodeMajor("node"), null);
  assert.equal(codexConfigPath({ CODEX_HOME: "/c" }, "/h"), path.join("/c", "config.toml"));
  assert.equal(codexConfigPath({}, "/h"), path.join("/h", ".codex", "config.toml"));
});

// Sends initialize to the server Codex would start and resolves with the server's name.
function startLikeCodex({ command, args }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
      if (!out.includes("\n")) return;
      child.kill();
      resolve(JSON.parse(out.split("\n")[0]).result.serverInfo.name);
    });
    child.on("error", reject);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "codex", version: "0" } } })}\n`);
  });
}

test("the setup only reads Codex's config; what it gives to paste starts the server", async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "rca-codex-"));
  const vault = mkdtempSync(path.join(os.tmpdir(), "rca-vault-"));
  const plugin = { pluginDirectory: mkdtempSync(path.join(os.tmpdir(), "rca-plugin-")), app: { vault: { adapter: { basePath: vault } } } };
  const saved = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  try {
    const config = path.join(home, "config.toml");
    writeFileSync(config, 'model = "gpt-5"\n');
    const before = await mcpSetup(plugin);
    assert.equal(before.entry, null);
    assert.ok(!before.current);
    await writeServerFile(plugin);
    // The researcher pastes the table at the end of the config.
    writeFileSync(config, `model = "gpt-5"\n\n${before.toml}`);
    const after = await mcpSetup(plugin);
    assert.ok(after.current);
    assert.equal(readFileSync(config, "utf8"), `model = "gpt-5"\n\n${before.toml}`, "the config is never changed");
    assert.equal(await startLikeCodex(after.entry), "rca");
  } finally {
    if (saved === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = saved;
  }
});
