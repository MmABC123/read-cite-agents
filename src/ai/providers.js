import * as os from "os";
import * as path from "path";

// The AI command-line tools Read Cite + Agents can call (Claude Code for now). Each provider turns one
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
    modelPlaceholder: "sonnet, opus, claude-sonnet-5-5…",
    modelHelp: "A Claude Code alias (sonnet, opus, haiku: always the latest) or a full model ID, passed to claude --model.",
    candidates: () => ["/opt/homebrew/bin/claude", "/usr/local/bin/claude", path.join(os.homedir(), ".local/bin/claude"), path.join(os.homedir(), ".claude/local/claude")],
    loginHelp: "Run \"claude auth status\" in Terminal, then \"claude auth login\" if needed.",
    settingsKeys: { command: "claudeCliPath", model: "claudeModel", agentModel: "claudeAgentModel", profileModel: "claudeProfileModel" },
    // → { args, env? }; the prompt goes on stdin.
    command({ model, schema, maxTurns, stream, web = false }) {
      const args = [
        "-p",
        ...(stream ? ["--output-format", "stream-json", "--verbose", "--include-partial-messages"] : ["--output-format", "json"]),
        "--tools", web ? CLAUDE_WEB_TOOLS : "",
        ...(web ? ["--allowedTools", CLAUDE_WEB_TOOLS] : []),
        "--strict-mcp-config",
        "--max-turns", String(maxTurns + (web ? WEB_TURNS : 0)),
        "--no-session-persistence",
        "--model", model
      ];
      if (schema) args.push("--json-schema", JSON.stringify(schema));
      return { args };
    },
    normalize(payload) {
      return payload;
    }
  }
};

export const AI_PROVIDER_IDS = Object.keys(AI_PROVIDERS);

export function aiProvider(settings) {
  return AI_PROVIDERS[settings?.aiProvider] || AI_PROVIDERS.claude;
}

// The command and model set for a provider (defaults when empty). `role: "agent"` (Agent mode)
// takes the provider's Agent model when one is set: Agent plans and reads over many steps, so it
// may want a stronger model than the quick answers elsewhere. `role: "profiles"` (AI search profiles) takes the
// AI search profile model: making a profile is extraction, which a smaller, cheaper model does well. So is
// `role: "reader"`, the Agent reading each candidate paper for a question (agent/recall.js).
export function providerConfig(settings, provider = aiProvider(settings), { role = null } = {}) {
  const { command, model, agentModel, profileModel } = provider.settingsKeys;
  const base = String(settings?.[model] || "").trim() || provider.defaultModel;
  const own = role === "agent" ? agentModel : role === "profiles" || role === "reader" ? profileModel : null;
  const special = own ? String(settings?.[own] || "").trim() : "";
  return {
    command: String(settings?.[command] || "").trim() || provider.defaultCommand,
    model: special || base
  };
}

// Directories added to PATH for the CLI process: Homebrew and the user's own install folder, which
// Obsidian (started from the Dock) does not have on its PATH.
export function extraPathDirs() {
  return ["/opt/homebrew/bin", "/usr/local/bin", path.join(os.homedir(), ".local/bin")];
}
