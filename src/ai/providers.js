import * as os from "os";
import * as path from "path";

// The AIs Read Cite + Agents can call: Claude Code (a command-line tool) and ChatGPT (the user's
// ChatGPT plan through "Sign in with ChatGPT", chatgpt.js). Each provider turns one
// request (a prompt, an optional JSON schema, whether to stream) into a command line, and its output
// back into the shape the rest of the plugin uses: { result, structured_output, session_id }.
//
// The tool must never read or change the vault or run commands. By default it has no tools at all;
// with `web` (a chat's web-search switch) it may search the web and read web pages, nothing else.
// Claude Code honours `--tools` (only the listed built-in tools exist); `--strict-mcp-config` keeps
// the claude.ai account's connectors out.
//
// Searching and reading pages takes turns, so `web` adds WEB_TURNS to the caller's turn limit.

export const WEB_TURNS = 8;
const CLAUDE_WEB_TOOLS = "WebSearch,WebFetch";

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
  }
};

// In the order the settings list them; the first is the default.
export const AI_PROVIDER_IDS = ["chatgpt", "claude"];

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
