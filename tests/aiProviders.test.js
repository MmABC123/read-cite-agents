import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCliError, isTurnLimit, parseJsonOutput } from "../src/ai/cli.js";
import { AI_PROVIDERS, aiProvider, providerConfig } from "../src/ai/providers.js";

const flag = (args, name) => args[args.indexOf(name) + 1];

test("the provider and its own path and model come from the settings, with defaults", () => {
  assert.equal(aiProvider({}).id, "claude");
  assert.equal(aiProvider({ aiProvider: "grok" }).id, "claude", "Grok is no longer a provider");
  assert.equal(aiProvider({ aiProvider: "nope" }).id, "claude");
  assert.deepEqual(providerConfig({ claudeCliPath: "/opt/homebrew/bin/claude", claudeModel: "opus" }), { command: "/opt/homebrew/bin/claude", model: "opus" });
  assert.deepEqual(providerConfig({ claudeCliPath: "", claudeModel: "" }), { command: "claude", model: "sonnet" });
});

test("Claude Code: prompt on stdin, no tools, no saved session", () => {
  const { args } = AI_PROVIDERS.claude.command({ model: "sonnet", schema: { type: "object" }, maxTurns: 3, stream: false });
  assert.equal(flag(args, "--tools"), "");
  assert.equal(flag(args, "--output-format"), "json");
  assert.equal(flag(args, "--max-turns"), "3");
  assert.ok(args.includes("--no-session-persistence"));
  assert.equal(flag(args, "--json-schema"), "{\"type\":\"object\"}");
  const streamed = AI_PROVIDERS.claude.command({ model: "sonnet", maxTurns: 1, stream: true }).args;
  assert.equal(flag(streamed, "--output-format"), "stream-json");
  assert.ok(streamed.includes("--include-partial-messages"));
});

test("CLI output and errors are read leniently", () => {
  assert.deepEqual(parseJsonOutput("update available\n{\"text\":\"ok\"}\n"), { text: "ok" });
  assert.equal(parseJsonOutput(""), null);
  assert.equal(formatCliError(null, "Error: max turns reached\n", 1, { label: "Claude Code" }), "Claude Code stopped before it finished its answer (turn limit). Try again.");
  assert.equal(formatCliError({ type: "error", message: "unknown model id" }, "", 1, { label: "Claude Code" }), "unknown model id");
  assert.ok(isTurnLimit({ type: "result", subtype: "error_max_turns", is_error: true, result: null, errors: ["Reached maximum number of turns (1)"] }, ""));
  assert.ok(isTurnLimit(null, "Error: max turns reached\n"));
  assert.equal(isTurnLimit({ type: "error", message: "unknown model id" }, ""), false);
  assert.equal(formatCliError(null, "", 1, { label: "Claude Code", loginHelp: "Run \"claude auth login\" in Terminal." }), "Claude Code exited with code 1. Run \"claude auth login\" in Terminal.");
});

test("web mode opens only web search and web pages, with room for the extra turns", () => {
  const claude = AI_PROVIDERS.claude.command({ model: "sonnet", maxTurns: 1, stream: true, web: true }).args;
  assert.equal(flag(claude, "--tools"), "WebSearch,WebFetch");
  assert.equal(flag(claude, "--allowedTools"), "WebSearch,WebFetch");
  assert.ok(claude.includes("--strict-mcp-config"));
  assert.equal(flag(claude, "--max-turns"), "9");
  assert.ok(AI_PROVIDERS.claude.command({ model: "sonnet", maxTurns: 1 }).args.includes("--strict-mcp-config"));

});

test("Agent mode takes the provider's Agent model when one is set, everything else the main model", async () => {
  const { providerConfig, AI_PROVIDERS } = await import("../src/ai/providers.js");
  const settings = { aiProvider: "claude", claudeModel: "haiku", claudeAgentModel: "sonnet" };
  assert.equal(providerConfig(settings).model, "haiku");
  assert.equal(providerConfig(settings, AI_PROVIDERS.claude, { role: "agent" }).model, "sonnet");
  assert.equal(providerConfig({ ...settings, claudeAgentModel: " " }, AI_PROVIDERS.claude, { role: "agent" }).model, "haiku", "empty: the main model");
});
