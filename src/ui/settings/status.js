import { detectCli } from "../../ai/cli.js";
import { aiProvider, providerConfig } from "../../ai/providers.js";
import { mcpSetup } from "../../mcp/codex.js";
import { checkDoclingPython, keepFoundDocling } from "../../pdf/docling.js";
import { isNewerDocling } from "../../pdf/doclingHelp.js";
import { RENEW_WITHIN_DAYS, isCertificateTrusted } from "../../word/certificate.js";

// What the settings page checks to tell whether each feature is ready: run once per drawing of the
// page (shared by the cards' first lines and their setup), and again after the page redraws.
export function createChecks(plugin) {
  const once = (check) => {
    let result = null;
    return () => (result ??= Promise.resolve().then(check));
  };
  return {
    chatgpt: once(() => plugin.chatgpt.status().catch(() => null)),
    apiModels: once(() => {
      const provider = aiProvider(plugin.settings);
      return provider.apiKey ? plugin.apiKeys[provider.id].models().catch(() => []) : [];
    }),
    apiKey: once(() => {
      const provider = aiProvider(plugin.settings);
      return provider.apiKey ? plugin.apiKeys[provider.id].status().catch(() => null) : null;
    }),
    cli: once(() => {
      const provider = aiProvider(plugin.settings);
      return detectCli(provider, providerConfig(plugin.settings, provider).command);
    }),
    wordTrust: once(() => (plugin.wordServer?.certificate ? isCertificateTrusted(plugin.wordServer.certificate) : null)),
    codex: once(() => mcpSetup(plugin))
  };
}

// Each feature's state: ok (ready), warn (needs setting up) or idle (fine, nothing to do).
const STATUS = {
  async ai(plugin, checks) {
    const provider = aiProvider(plugin.settings);
    if (provider.apiKey) {
      const status = await checks.apiKey();
      return status ? { state: "ok", text: `${provider.label} · key …${status.keyEnd}` } : { state: "warn", text: `No ${provider.label} API key` };
    }
    if (provider.account) {
      const status = await checks.chatgpt();
      if (!status) return { state: "warn", text: "Not signed in to ChatGPT" };
      if (!status.planUsage) return { state: "warn", text: "Signed in, but using your plan wasn't allowed" };
      return { state: "ok", text: `ChatGPT${status.email ? ` · ${status.email}` : ""}` };
    }
    const found = await checks.cli();
    return found ? { state: "ok", text: `${provider.label} · ${found.version}` } : { state: "warn", text: `${provider.label} not found` };
  },
  async fulltext(plugin) {
    const result = await checkDoclingPython(plugin);
    if (result.version && result.found) {
      // Found where the guide installs it: kept, as a conversion would.
      await keepFoundDocling(plugin, result);
    }
    if (isNewerDocling(result.version)) return { state: "warn", text: `Docling ${result.version} may run numbers in tables together` };
    if (result.version) return { state: "ok", text: `Docling ${result.version}` };
    if (!result.python) return { state: "warn", text: "Not set up yet: the AI sees only titles and abstracts" };
    return { state: "warn", text: "Docling doesn't work: click Test" };
  },
  async word(plugin, checks) {
    const certificate = plugin.wordServer?.certificate;
    if (plugin.wordServer?.portInUse) return { state: "warn", text: "Off here: another vault is using its port" };
    if (!certificate || !plugin.wordServer?.running) return { state: "warn", text: "The citation server isn't running" };
    const trusted = await checks.wordTrust();
    if (trusted === null) return { state: "idle", text: "Trust the certificate in your system's settings" };
    if (!trusted) return { state: "warn", text: "Certificate not trusted yet" };
    if (certificate.daysLeft < RENEW_WITHIN_DAYS) return { state: "warn", text: `Certificate expires in ${certificate.daysLeft} days` };
    return { state: "ok", text: "Ready" };
  },
  async browser(plugin) {
    if (!plugin.settings.connectorToken) return { state: "warn", text: "No pairing code yet" };
    if (plugin.connectorServer?.portInUse) return { state: "warn", text: "Off here: another vault is using its port" };
    if (!plugin.connectorServer?.running) return { state: "warn", text: "Its server isn't running: reload the plugin" };
    return { state: "ok", text: "Pairing code made" };
  },
  async codex(plugin, checks) {
    const { entry, current } = await checks.codex();
    if (!entry) return { state: "idle", text: "Connect Claude, Codex, Gemini or another app" };
    if (!current) return { state: "warn", text: "Codex reads another vault" };
    return { state: "ok", text: "Set up in Codex" };
  }
};

// → { state, text }: the first line of a feature's card.
export async function featureStatus(feature, { plugin, checks }) {
  try {
    return await STATUS[feature](plugin, checks);
  } catch (error) {
    return { state: "warn", text: `Couldn't check: ${error.message}` };
  }
}
