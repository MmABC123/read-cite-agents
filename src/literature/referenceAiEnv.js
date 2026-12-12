import { requestUrl } from "obsidian";
import { parseStructuredOutput, runAiCli } from "../ai/cli.js";
import { lookupIdentifier, searchWorks } from "./lookup.js";

// What the reference editor's AI chat needs (see aiChatPanel.js); null without the Reference AI
// help module.
export function referenceAi(plugin) {
  if (!plugin.isEnabled("referenceAi")) return null;
  return {
    plugin,
    library: plugin.references,
    ask: (prompt, schema, signal, options) => askAiJson(plugin, prompt, schema, signal, options),
    env: {
      lookup: (identifier) => lookupIdentifier(identifier, { email: plugin.settings.contactEmail }),
      search: (query) => searchWorks(query, { email: plugin.settings.contactEmail }),
      fetchUrl: (url) => fetchPage(url),
      entries: () => plugin.references.entries()
    }
  };
}

// One AI call with a structured answer, tried a second time if the CLI fails (it sometimes
// exits without an answer), except when web search used up its turns: the caller then asks
// without the web (see aiReference.js runAgentTurn) rather than wait through the same again.
export async function askAiJson(plugin, prompt, schema, signal, { web = false } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await runAiCli(prompt, plugin.settings, schema, plugin.app.vault.adapter.basePath, { signal, maxTurns: 3, web });
      const structured = result.structured_output || parseStructuredOutput(result.result);
      if (!structured) throw new Error("The AI CLI didn't return a usable answer.");
      return structured;
    } catch (error) {
      if (error.name === "AbortError" || attempt >= 2 || (web && error.code === "turn_limit")) throw error;
    }
  }
}

// A web page for "Add a reference with AI" (only public pages, see isPublicUrl), given up after 20 s.
async function fetchPage(url) {
  const timeout = new Promise((_, reject) => window.setTimeout(() => reject(new Error("the page took too long")), 20000));
  const response = await Promise.race([requestUrl({ url, throw: false, headers: { Accept: "text/html,application/xhtml+xml" } }), timeout]);
  const contentType = response.headers?.["content-type"] || response.headers?.["Content-Type"] || "";
  return { status: response.status, contentType, text: /pdf/i.test(contentType) ? "" : response.text };
}
