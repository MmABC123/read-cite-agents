import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCodexReader, ensureLockedDown, forgetLockdownChecks, formatCliError, isTurnLimit, parseJsonOutput } from "../src/ai/cli.js";
import { AI_PROVIDERS, CODEX_DISABLED_FEATURES, CODEX_WEB_FEATURES, aiProvider, migrateModelSettings, providerConfig } from "../src/ai/providers.js";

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

test("Codex: every tool feature off, read-only, no user config, rules, AGENTS.md or saved session", () => {
  const codex = AI_PROVIDERS.codex;
  const strict = { type: "object", properties: { a: { type: "string" } }, required: ["a"], additionalProperties: false };
  const { args, files } = codex.command({ model: "gpt-6-luna", effort: "high", schema: strict });
  assert.equal(args[0], "exec");
  for (const name of ["--json", "--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check"]) assert.ok(args.includes(name), name);
  assert.equal(flag(args, "--sandbox"), "read-only");
  for (const feature of CODEX_DISABLED_FEATURES) assert.ok(args.includes(`--disable=${feature}`), feature);
  for (const feature of ["shell_tool", "unified_exec", "code_mode_host", "view_image", "multi_agent", "apps", "plugins", "computer_use"]) assert.ok(CODEX_DISABLED_FEATURES.includes(feature), feature);
  assert.ok(args.includes("web_search=disabled"));
  assert.ok(args.includes("project_doc_max_bytes=0"));
  assert.equal(flag(args, "--model"), "gpt-6-luna");
  assert.ok(args.includes("model_reasoning_effort=high"));
  assert.equal(flag(args, "--output-schema"), "schema.json");
  assert.deepEqual(files, [{ name: "schema.json", content: JSON.stringify(strict) }]);
  const web = codex.command({ model: "m", web: true }).args;
  assert.ok(web.includes("web_search=live"), "web: web search");
  // With web search on, only the code-mode host it needs is left on; every other tool stays off.
  assert.deepEqual(CODEX_WEB_FEATURES, ["code_mode_host"]);
  for (const feature of CODEX_DISABLED_FEATURES) assert.equal(web.includes(`--disable=${feature}`), !CODEX_WEB_FEATURES.includes(feature), feature);
  assert.equal(flag(web, "--sandbox"), "read-only");
  // A schema strict structured output can't take goes into the prompt instead.
  const loose = { type: "object", properties: { a: { type: "string" } } };
  const plain = codex.command({ model: "m", schema: loose });
  assert.ok(!plain.args.includes("--output-schema") && plain.files.length === 0);
  assert.match(codex.prompt("Fill it in.", loose), /^Fill it in\.\n\nAnswer with a single JSON object.*"properties"/s);
  assert.equal(codex.prompt("Hi", strict), "Hi");
  assert.deepEqual(providerConfig({ aiProvider: "codex" }), { command: "codex", model: "gpt-6.2-sol", effort: "medium" });
  assert.deepEqual(providerConfig({ aiProvider: "codex", codexFastModel: "", codexFastEffort: "xhigh" }, codex, { role: "fast" }), { command: "codex", model: "gpt-6-luna", effort: "xhigh" });
});

const events = (...list) => list.map((event) => JSON.stringify(event)).join("\n") + "\n";

test("Codex's events: the last message is the answer; a tool use drops it", () => {
  const seen = [];
  const reader = createCodexReader((text) => seen.push(text));
  reader.push(events(
    { type: "thread.started", thread_id: "t" },
    { type: "item.completed", item: { id: "0", type: "error", message: "Code Mode is unavailable because code-mode host is disabled." } },
    { type: "turn.started" },
    { type: "item.completed", item: { id: "1", type: "agent_message", text: "Let me look." } }
  ).slice(0, -5));
  reader.push(`${events({ type: "item.completed", item: { id: "1", type: "agent_message", text: "Let me look." } }).slice(-5)}${events(
    { type: "item.completed", item: { id: "2", type: "agent_message", text: "{\"a\":\"ok\"}" } },
    { type: "turn.completed", usage: { input_tokens: 1200, cached_input_tokens: 1000, output_tokens: 20 } }
  )}`);
  assert.deepEqual(reader.finish(), { result: "{\"a\":\"ok\"}", usage: { input_tokens: 1200, output_tokens: 20 } });
  assert.deepEqual(seen, ["Let me look.", "{\"a\":\"ok\"}"]);

  const used = createCodexReader();
  used.push(events({ type: "item.started", item: { id: "1", type: "command_execution", command: "cat x" } }));
  assert.equal(used.blocked, "command_execution", "spawnCli stops it at once");
  used.push(events({ type: "item.completed", item: { id: "2", type: "agent_message", text: "secret" } }));
  assert.equal(used.finish().is_error, true);

  const searched = [];
  const web = createCodexReader(null, (name) => searched.push(name), { web: true });
  web.push(events({ type: "item.started", item: { id: "1", type: "web_search", query: "q" } }, { type: "item.completed", item: { id: "2", type: "agent_message", text: "Found." } }));
  assert.equal(web.blocked, null);
  assert.equal(web.finish().result, "Found.");
  assert.deepEqual(searched, ["web_search"]);
  const offline = createCodexReader();
  offline.push(events({ type: "item.started", item: { id: "1", type: "web_search", query: "q" } }));
  assert.equal(offline.blocked, "web_search", "no web search without the switch");

  const failed = createCodexReader();
  failed.push(events({ type: "error", message: "The 'x' model is not supported." }, { type: "turn.failed", error: { message: "The 'x' model is not supported." } }));
  assert.deepEqual(failed.finish(), { is_error: true, result: "The 'x' model is not supported." });
  assert.equal(formatCliError(null, "Reading additional input from stdin...\nError: Unknown feature flag: shell_tool\n", 2, { label: "Codex" }), "Codex doesn't know \"shell_tool\", one of the settings Read Cite + Agents uses to turn its tools off, so it can't be used safely in this version. Update Read Cite + Agents, or choose another AI.");
});

test("a Codex version that can read a file is refused; one that can't is checked once", async () => {
  forgetLockdownChecks();
  const settings = { aiProvider: "codex" };
  let calls = 0;
  const reads = async (provider, { prompt }) => {
    calls += 1;
    return { result: readFileSync(/Read the file (\S+) and/.exec(prompt)[1], "utf8").trim() };
  };
  const version = async () => "codex-cli 9.9.9";
  await assert.rejects(ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { run: reads, version }), /could read a file/);
  await assert.rejects(ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { run: reads, version }), /could read a file/);
  assert.equal(calls, 1, "refused for the rest of the session without asking again");

  calls = 0;
  const cant = async () => {
    calls += 1;
    return { result: "UNREADABLE" };
  };
  const older = async () => "codex-cli 1.0.0";
  await ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { run: cant, version: older });
  await ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { run: cant, version: older });
  assert.equal(calls, 1);

  const offline = async () => {
    throw new Error("network down");
  };
  const newer = async () => "codex-cli 2.0.0";
  await assert.rejects(ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { run: offline, version: newer }), /network down/);
  await ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { run: cant, version: newer });

  // Web search on is its own setup: checked on its own, with web search on.
  calls = 0;
  const webRuns = [];
  const cantWeb = async (provider, { web }) => {
    calls += 1;
    webRuns.push(web);
    return { result: "UNREADABLE" };
  };
  await ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { run: cantWeb, version: newer });
  await ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { web: true, run: cantWeb, version: newer });
  await ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { web: true, run: cantWeb, version: newer });
  assert.deepEqual(webRuns, [true], "the plain setup was already checked; the web one once");
  const readsWithWeb = async (provider, options) => (options.web ? reads(provider, options) : cant());
  const newest = async () => "codex-cli 3.0.0";
  await ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { run: readsWithWeb, version: newest });
  await assert.rejects(ensureLockedDown(AI_PROVIDERS.codex, "codex", settings, { web: true, run: readsWithWeb, version: newest }), /could read a file/);
  forgetLockdownChecks();
});
