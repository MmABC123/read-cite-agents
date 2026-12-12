import * as os from "os";
import * as path from "path";
import { isStrictSchema } from "./chatgpt.js";

// The AIs Read Cite + Agents can call: Claude Code and Codex (command-line tools), ChatGPT (the
// user's ChatGPT plan through "Sign in with ChatGPT", chatgpt.js), and the OpenAI API and OpenRouter
// (the user's API key, the same requests as ChatGPT). Each provider turns one
// request (a prompt, an optional JSON schema, whether to stream) into a command line, and its output
// back into the shape the rest of the plugin uses: { result, structured_output, session_id }.
//
// The tool must never read or change the vault or run commands. By default it has no tools at all;
// with `web` (a chat's web-search switch) it may search the web and read web pages, nothing else.
// Claude Code honours `--tools` (only the listed built-in tools exist); `--strict-mcp-config` keeps
// the claude.ai account's connectors out. Codex has no such switch: its tools are turned off one by
// one (CODEX_DISABLED_FEATURES), its answers are dropped if it uses a tool anyway (cli.js
// createCodexReader), and each Codex version is first checked to be unable to read a file, with
// web search off and on (cli.js ensureLockedDown).
//
// Searching and reading pages takes turns, so `web` adds WEB_TURNS to the caller's turn limit.

export const WEB_TURNS = 8;
const CLAUDE_WEB_TOOLS = "WebSearch,WebFetch";

// Codex features that give the model a way to run code, read files or reach other apps. With these
// off (checked with codex-cli 0.166), its one remaining file tool fails closed ("code-mode host is
// disabled"), also for helper agents it starts. A name Codex doesn't know makes it refuse to run,
// so a renamed feature stops the plugin instead of leaving a tool on.
export const CODEX_DISABLED_FEATURES = [
  "shell_tool", "unified_exec", "unified_exec_tty", "code_mode_host", "code_mode_interrupt", "view_image",
  "apps", "browser_use", "browser_use_external", "browser_use_full_cdp_access", "computer_use",
  "image_generation", "multi_agent", "collaboration_modes", "plugins", "remote_plugin", "skill_search",
  "skill_mcp_dependency_install", "tool_search_always_defer_mcp_tools", "tool_suggest", "in_app_browser",
  "hooks", "goals", "sleep_tool", "workspace_dependencies", "worktrees", "mentions_v2"
];

// Left on when web search is on: codex-cli 0.166 runs its web search through the code-mode host,
// so with it off every search fails ("the tool host is disabled"). Its JavaScript runner has no
// file access (checked), any answer that used another tool is dropped, and the lockdown check
// runs in this setup too.
export const CODEX_WEB_FEATURES = ["code_mode_host"];

export const AI_PROVIDERS = {
  claude: {
    id: "claude",
    label: "Claude Code",
    defaultCommand: "claude",
    defaultModel: "sonnet",
    defaultFastModel: "haiku",
    modelPlaceholder: "sonnet, opus, claude-sonnet-5-5…",
    modelHelp: "A Claude Code alias (sonnet, opus, haiku: always the latest) or a full model ID.",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    defaultEffort: "medium",
    candidates: () => ["/opt/homebrew/bin/claude", "/usr/local/bin/claude", path.join(os.homedir(), ".local/bin/claude"), path.join(os.homedir(), ".claude/local/claude")],
    loginHelp: "Run \"claude auth status\" in Terminal, then \"claude auth login\" if needed.",
    settingsKeys: { command: "claudeCliPath", model: "claudeModel", effort: "claudeEffort", fastModel: "claudeFastModel", fastEffort: "claudeFastEffort" },
    // → { args, env? }; the prompt goes on stdin.
    command({ model, effort = "", schema, maxTurns, stream, web = false }) {
      const args = [
        "-p",
        ...(stream ? ["--output-format", "stream-json", "--verbose", "--include-partial-messages"] : ["--output-format", "json"]),
        "--tools", web ? CLAUDE_WEB_TOOLS : "",
        ...(web ? ["--allowedTools", CLAUDE_WEB_TOOLS] : []),
        "--strict-mcp-config",
        "--max-turns", String(maxTurns + (web ? WEB_TURNS : 0)),
        "--no-session-persistence",
        "--model", model,
        ...(effort ? ["--effort", effort] : [])
      ];
      if (schema) args.push("--json-schema", JSON.stringify(schema));
      return { args };
    },
    normalize(payload) {
      return payload;
    }
  },
  // OpenAI's Codex, signed in with the user's ChatGPT account. It runs in an empty folder of its own
  // (cli.js), with the user's Codex settings, rules and AGENTS.md files left out, a read-only
  // sandbox, and no session saved.
  codex: {
    id: "codex",
    label: "Codex",
    defaultCommand: "codex",
    defaultModel: "gpt-6.2-sol",
    defaultFastModel: "gpt-6-luna",
    modelPlaceholder: "gpt-6.2-sol",
    modelHelp: "A model your ChatGPT plan includes in Codex.",
    efforts: ["low", "medium", "high", "xhigh"],
    defaultEffort: "medium",
    candidates: () => ["/opt/homebrew/bin/codex", "/usr/local/bin/codex", path.join(os.homedir(), ".local/bin/codex")],
    loginHelp: "Run \"codex login status\" in Terminal, then \"codex login\" if needed.",
    settingsKeys: { command: "codexCliPath", model: "codexModel", effort: "codexEffort", fastModel: "codexFastModel", fastEffort: "codexFastEffort" },
    lockedDown: true,
    // → { args, files }: `files` ([{ name, content }]) are written to the run's own folder first;
    // the prompt goes on stdin. A schema OpenAI's strict structured output can't take goes into the
    // prompt as a guide instead (prompt below), and the answer is read leniently.
    command({ model, effort = "", schema, web = false }) {
      const strict = schema && isStrictSchema(schema);
      const args = [
        "exec", "--json",
        "--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check",
        "--sandbox", "read-only",
        ...CODEX_DISABLED_FEATURES.filter((feature) => !(web && CODEX_WEB_FEATURES.includes(feature))).map((feature) => `--disable=${feature}`),
        "-c", `web_search=${web ? "live" : "disabled"}`,
        "-c", "project_doc_max_bytes=0",
        ...(model ? ["--model", model] : []),
        ...(effort ? ["-c", `model_reasoning_effort=${effort}`] : []),
        ...(strict ? ["--output-schema", "schema.json"] : [])
      ];
      return { args, files: strict ? [{ name: "schema.json", content: JSON.stringify(schema) }] : [] };
    },
    prompt(prompt, schema) {
      if (!schema || isStrictSchema(schema)) return prompt;
      return `${prompt}\n\nAnswer with a single JSON object, and nothing else, that follows this JSON schema:\n${JSON.stringify(schema)}`;
    },
    normalize(payload) {
      return payload;
    }
  },
  // No command: requests go to OpenAI's Responses API on the signed-in ChatGPT account (chatgpt.js).
  chatgpt: {
    id: "chatgpt",
    label: "ChatGPT",
    account: true,
    defaultModel: "gpt-6.2-sol",
    defaultFastModel: "gpt-6-luna",
    modelPlaceholder: "gpt-6.2-sol",
    modelHelp: "A model your ChatGPT plan includes.",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    defaultEffort: "medium",
    settingsKeys: { model: "chatgptModel", effort: "chatgptEffort", fastModel: "chatgptFastModel", fastEffort: "chatgptFastEffort" }
  },
  // The same Responses API with the user's OpenAI API key (chatgpt.js ApiKeyAccount), paid per use.
  openai: {
    id: "openai",
    label: "OpenAI API",
    account: true,
    apiKey: true,
    defaultModel: "gpt-6.2-sol",
    defaultFastModel: "gpt-6-luna",
    modelPlaceholder: "gpt-6.2-sol",
    modelHelp: "A model your OpenAI API account can use.",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    defaultEffort: "medium",
    settingsKeys: { model: "openaiModel", effort: "openaiEffort", fastModel: "openaiFastModel", fastEffort: "openaiFastEffort" }
  },
  // OpenRouter's Responses API with the user's OpenRouter key: many companies' models, paid per use.
  // The defaults are the ChatGPT ones, as OpenRouter names them.
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    account: true,
    apiKey: true,
    defaultModel: "openai/gpt-6.2-sol",
    defaultFastModel: "openai/gpt-6-luna",
    modelPlaceholder: "openai/gpt-6.2-sol",
    modelHelp: "An OpenRouter model ID, such as openai/gpt-6.2-sol, anthropic/claude-sonnet-5.5 or deepseek/deepseek-v4.1-flash. It must support structured outputs.",
    efforts: ["low", "medium", "high"],
    defaultEffort: "medium",
    settingsKeys: { model: "openrouterModel", effort: "openrouterEffort", fastModel: "openrouterFastModel", fastEffort: "openrouterFastEffort" }
  }
};

// In the order the settings list them; the first is the default.
export const AI_PROVIDER_IDS = ["chatgpt", "openai", "openrouter", "claude", "codex"];

// How the settings group the providers: a ChatGPT plan, an API key (OpenAI or OpenRouter), or a
// command-line tool (Claude Code or Codex). The first provider of a kind is the one chosen with it.
export const AI_KINDS = [
  { id: "plan", label: "ChatGPT plan", providers: ["chatgpt"] },
  { id: "key", label: "API key", choice: "Service", providers: ["openai", "openrouter"] },
  { id: "cli", label: "Command-line tool", choice: "Tool", providers: ["claude", "codex"] }
];

export function aiKind(providerId) {
  return AI_KINDS.find((kind) => kind.providers.includes(providerId)) || AI_KINDS[0];
}

export function aiProvider(settings) {
  return AI_PROVIDERS[settings?.aiProvider] || AI_PROVIDERS[AI_PROVIDER_IDS[0]];
}

// The command, model and effort to run with (defaults when empty). There are two tiers. The main
// model does what needs judgement: the Agent's screening of the whole library and its answers, Ask
// this paper, and the reference AI. `role: "fast"` takes the fast model, for extraction from one full
// text, many times over: the Agent's reading of each candidate paper (agent/recall.js) and AI search
// profiles (searchProfiles.js).
export function providerConfig(settings, provider = aiProvider(settings), { role = null } = {}) {
  const keys = provider.settingsKeys;
  const value = (key) => String(settings?.[key] ?? "").trim();
  const fast = role === "fast";
  const effort = value(fast ? keys.fastEffort : keys.effort);
  const defaultEffort = provider.defaultEffort || "";
  return {
    command: (keys.command && value(keys.command)) || provider.defaultCommand || "",
    model: (fast ? value(keys.fastModel) || provider.defaultFastModel : value(keys.model)) || provider.defaultModel,
    effort: provider.efforts?.includes(effort) ? effort : defaultEffort
  };
}

// Settings saved before the two tiers had three models: the main one (Ask this paper, the
// reference AI), an Agent model and an AI search profile model, each of the last two empty for "the
// main one". The Agent model, when set, becomes the main model: it did the work the main tier does
// now. The AI search profile model becomes the fast one, so the Agent reads with what it read with
// before. Changes `settings` and returns whether there was anything to carry over.
export function migrateModelSettings(settings, saved) {
  const had = ["claudeAgentModel", "claudeProfileModel"].some((key) => key in saved);
  if (!had) return false;
  const oldMain = String(saved.claudeModel ?? "").trim() || AI_PROVIDERS.claude.defaultModel;
  const agent = String(saved.claudeAgentModel ?? "").trim();
  if (!("claudeFastModel" in saved) && "claudeProfileModel" in saved) settings.claudeFastModel = String(saved.claudeProfileModel ?? "").trim() || oldMain;
  if (agent) settings.claudeModel = agent;
  delete settings.claudeAgentModel;
  delete settings.claudeProfileModel;
  return true;
}

// Directories added to PATH for the CLI process: Homebrew and the user's own install folder, which
// Obsidian (started from the Dock) does not have on its PATH.
export function extraPathDirs() {
  return ["/opt/homebrew/bin", "/usr/local/bin", path.join(os.homedir(), ".local/bin")];
}
