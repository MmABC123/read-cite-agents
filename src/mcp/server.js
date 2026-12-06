import * as path from "path";
import { callTool, INSTRUCTIONS, PROMPTS, TOOLS, VaultLibrary, getPrompt } from "./library.js";

// Every tool only reads. destructiveHint defaults to true in the MCP spec, and some clients (the
// Gemini app) ask for approval on each call unless it is false, so all four hints are spelled out.
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

// Read Cite + Agents' MCP server: gives Claude (Claude Desktop, Cowork, Claude Code) and Codex read-only
// access to the reference library through the tools in library.js. It speaks MCP over stdio (one JSON-RPC message
// per line) and is started by the host: `node index.js --vault <vault folder>`. Built into
// integrations/claude/server/index.js and packaged as integrations/claude/rca.mcpb (see
// integrations/claude/build.mjs). For Codex, main.js carries it and writes it to the plugin folder
// (codex.js).

const VERSION = "1.3.1";
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

function argument(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : null;
}

// One JSON-RPC request → its response (null for a notification).
export async function handleMessage(library, message) {
  const { id, method, params = {} } = message;
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  const fail = (code, text) => ({ jsonrpc: "2.0", id, error: { code, message: text } });
  if (id === undefined || id === null) return null;
  if (method === "initialize") {
    return reply({
      protocolVersion: PROTOCOL_VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSIONS[0],
      capabilities: { tools: {}, prompts: {} },
      serverInfo: { name: "rca", title: "Read Cite + Agents", version: VERSION },
      instructions: INSTRUCTIONS
    });
  }
  if (method === "ping") return reply({});
  if (method === "tools/list") {
    return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: READ_ONLY })) });
  }
  if (method === "prompts/list") {
    return reply({ prompts: PROMPTS.map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args })) });
  }
  if (method === "prompts/get") {
    try {
      return reply(getPrompt(params.name, params.arguments));
    } catch (error) {
      return fail(-32602, error.message || String(error));
    }
  }
  if (method === "tools/call") {
    try {
      const text = await callTool(library, params.name, params.arguments);
      return reply({ content: [{ type: "text", text }] });
    } catch (error) {
      return reply({ content: [{ type: "text", text: error.message || String(error) }], isError: true });
    }
  }
  return fail(-32601, `Method not found: ${method}`);
}

export function serve(library, input = process.stdin, output = process.stdout) {
  let buffer = "";
  input.setEncoding("utf8");
  input.on("data", (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        output.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`);
        continue;
      }
      void handleMessage(library, message).then((response) => {
        if (response) output.write(`${JSON.stringify(response)}\n`);
      });
    }
  });
}

if (process.argv.includes("--vault")) {
  const vault = argument("vault");
  if (!vault) {
    process.stderr.write("Read Cite + Agents MCP: give the vault folder with --vault <folder>.\n");
    process.exit(1);
  }
  serve(new VaultLibrary(path.resolve(vault)));
}
