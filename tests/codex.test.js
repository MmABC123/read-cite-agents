import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  codexConfigPath, codexServerEntry, codexStatus, connectCodex, disconnectCodex, isCurrentEntry, nodeMajor, serverArgs,
  withCodexServer, withoutCodexServer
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

test("the server's tables are replaced and everything else in Codex's config is kept", () => {
  const without = withoutCodexServer(OTHER);
  assert.ok(!without.includes("/old/node") && !without.includes('B = "2"'));
  for (const kept of ['model = "gpt-5"', "[mcp_servers.node_repl]", "[mcp_servers.node_repl.env]", 'A = "1"', '[projects."/Users/me/Ob"]', 'trust_level = "trusted"']) assert.ok(without.includes(kept), kept);
  assert.ok(without.includes('notes = """\n[mcp_servers.rca]\n"""'), "a header inside a multi-line string is text, not a table");

  const args = serverArgs("C:\\Obs\\plugins\\rca\\mcp-server.cjs", "/Users/me/My \"Vault\"");
  const updated = withCodexServer(OTHER, { command: "/opt/homebrew/bin/node", args });
  assert.equal(updated.match(/^\[mcp_servers\.rca\]$/gm).length, 2, "the new table, and the text in the multi-line string");
  assert.ok(updated.endsWith(`[mcp_servers.rca]\ncommand = "/opt/homebrew/bin/node"\nargs = ${JSON.stringify(args).replace(/","/g, '", "')}\n`));
  assert.deepEqual(codexServerEntry(updated), { command: "/opt/homebrew/bin/node", args });
  assert.ok(isCurrentEntry(codexServerEntry(updated), args[0], args[2]));
  assert.ok(!isCurrentEntry(codexServerEntry(OTHER), args[0], args[2]));
  assert.deepEqual(codexServerEntry('[mcp_servers."rca"]\ncommand = \'/lit\'\n'), { command: null, args: null });
  assert.equal(codexServerEntry('[mcp_servers.other]\ncommand = "x"\n'), null);
  assert.equal(withCodexServer("", { command: "n", args: ["s"] }), '[mcp_servers.rca]\ncommand = "n"\nargs = ["s"]\n');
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

test("connecting writes the server and Codex's entry, which starts; disconnecting removes only the entry", async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), "rca-codex-"));
  const vault = mkdtempSync(path.join(os.tmpdir(), "rca-vault-"));
  const plugin = { pluginDirectory: mkdtempSync(path.join(os.tmpdir(), "rca-plugin-")), app: { vault: { adapter: { basePath: vault } } } };
  const saved = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  try {
    writeFileSync(path.join(home, "config.toml"), 'model = "gpt-5"\n');
    assert.equal((await codexStatus(plugin)).entry, null);
    await connectCodex(plugin);
    const status = await codexStatus(plugin);
    assert.ok(status.current);
    assert.equal(readFileSync(path.join(home, "config.toml.rca-backup"), "utf8"), 'model = "gpt-5"\n');
    assert.equal(await startLikeCodex(status.entry), "rca");
    await disconnectCodex();
    assert.equal(readFileSync(path.join(home, "config.toml"), "utf8"), 'model = "gpt-5"\n');
  } finally {
    if (saved === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = saved;
  }
});
