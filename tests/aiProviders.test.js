import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCliError, isTurnLimit, parseJsonOutput } from "../src/ai/cli.js";
import { AI_PROVIDERS, aiProvider, migrateModelSettings, providerConfig } from "../src/ai/providers.js";

const flag = (args, name) => args[args.indexOf(name) + 1];

test("the provider and its own path and model come from the settings, with defaults", () => {
  assert.equal(aiProvider({}).id, "chatgpt", "ChatGPT is the default");
  assert.equal(aiProvider({ aiProvider: "claude" }).id, "claude");
  assert.equal(aiProvider({ aiProvider: "grok" }).id, "chatgpt", "Grok is no longer a provider (main.js moves its users to Claude Code)");
  assert.equal(aiProvider({ aiProvider: "nope" }).id, "chatgpt");
  assert.deepEqual(providerConfig({ aiProvider: "claude", claudeCliPath: "/opt/homebrew/bin/claude", claudeModel: "opus", claudeEffort: "high" }), { command: "/opt/homebrew/bin/claude", model: "opus", effort: "high" });
  assert.deepEqual(providerConfig({ aiProvider: "claude", claudeCliPath: "", claudeModel: "", claudeEffort: "" }), { command: "claude", model: "sonnet", effort: "medium" });
  assert.equal(providerConfig({ aiProvider: "claude", claudeEffort: "bogus" }).effort, "medium", "an unknown effort falls back to the default");
});

test("Claude Code: prompt on stdin, no tools, no saved session", () => {
  const { args } = AI_PROVIDERS.claude.command({ model: "sonnet", effort: "high", schema: { type: "object" }, maxTurns: 3, stream: false });
  assert.equal(flag(args, "--model"), "sonnet");
  assert.equal(flag(args, "--effort"), "high");
  assert.ok(!AI_PROVIDERS.claude.command({ model: "sonnet", maxTurns: 1 }).args.includes("--effort"), "no effort: Claude Code's own default");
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

test("two tiers: the main model and effort by default, the fast ones for role fast", () => {
  const settings = { aiProvider: "claude", claudeModel: "sonnet", claudeEffort: "high", claudeFastModel: "haiku", claudeFastEffort: "low" };
  assert.deepEqual(providerConfig(settings), { command: "claude", model: "sonnet", effort: "high" });
  assert.deepEqual(providerConfig(settings, AI_PROVIDERS.claude, { role: "fast" }), { command: "claude", model: "haiku", effort: "low" });
  assert.deepEqual(providerConfig({}, AI_PROVIDERS.claude, { role: "fast" }), { command: "claude", model: "haiku", effort: "medium" }, "empty: the defaults");
});

test("old model settings carry over to the two tiers", () => {
  const run = (saved) => {
    const settings = { claudeModel: "sonnet", claudeFastModel: "haiku", ...saved };
    return { changed: migrateModelSettings(settings, saved), settings };
  };
  // The Agent model becomes the main one; the AI search profile model the fast one.
  let { changed, settings } = run({ claudeModel: "haiku", claudeAgentModel: "sonnet", claudeProfileModel: "haiku" });
  assert.ok(changed);
  assert.equal(settings.claudeModel, "sonnet");
  assert.equal(settings.claudeFastModel, "haiku");
  assert.ok(!("claudeAgentModel" in settings) && !("claudeProfileModel" in settings));
  // Empty meant "the main model".
  ({ settings } = run({ claudeModel: "opus", claudeAgentModel: "", claudeProfileModel: "" }));
  assert.equal(settings.claudeModel, "opus");
  assert.equal(settings.claudeFastModel, "opus");
  assert.equal(run({ claudeModel: "opus", claudeFastModel: "haiku" }).changed, false, "already migrated");
});
