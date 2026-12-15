import { detectCli } from "../../ai/cli.js";
import { aiProvider, providerConfig } from "../../ai/providers.js";
import { mcpSetup } from "../../mcp/codex.js";
import { checkDoclingPython, keepFoundDocling } from "../../pdf/docling.js";
import { RENEW_WITHIN_DAYS, isCertificateTrusted } from "../../word/certificate.js";
import { spinner } from "../busy.js";

// What the settings page checks to tell whether each feature is ready: run once per drawing of the
// page (shared by the overview and the sections), and again after the page redraws.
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
const STATUS = [
  {
    feature: "ai",
    name: "AI",
    async check(plugin, checks) {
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
    }
  },
  {
    feature: "fulltext",
    name: "Full text",
    async check(plugin) {
      const result = await checkDoclingPython(plugin);
      if (result.version && result.found) {
        // Found where the guide installs it: kept, as a conversion would.
        await keepFoundDocling(plugin, result);
      }
      if (result.version) return { state: "ok", text: `Docling ${result.version}` };
      if (!result.python) return { state: "warn", text: "Docling not found: see How to install Docling" };
      return { state: "warn", text: "Docling's Python doesn't work: click Test" };
    }
  },
  {
    feature: "word",
    name: "Word citations",
    async check(plugin, checks) {
      const certificate = plugin.wordServer?.certificate;
      if (plugin.wordServer?.portInUse) return { state: "warn", text: "Off here: another vault is using its port" };
      if (!certificate || !plugin.wordServer?.running) return { state: "warn", text: "The citation server isn't running" };
      const trusted = await checks.wordTrust();
      if (trusted === null) return { state: "idle", text: "Trust the certificate in your system's settings" };
      if (!trusted) return { state: "warn", text: "Certificate not trusted yet" };
      if (certificate.daysLeft < RENEW_WITHIN_DAYS) return { state: "warn", text: `Certificate expires in ${certificate.daysLeft} days` };
      return { state: "ok", text: "Ready" };
    }
  },
  {
    feature: "browser",
    name: "Browser extension",
    async check(plugin) {
      if (!plugin.settings.connectorToken) return { state: "warn", text: "No pairing code yet" };
      if (plugin.connectorServer?.portInUse) return { state: "warn", text: "Off here: another vault is using its port" };
      if (!plugin.connectorServer?.running) return { state: "warn", text: "Its server isn't running: reload the plugin" };
      return { state: "ok", text: "Pairing code made" };
    }
  },
  {
    feature: "codex",
    name: "AI apps (MCP)",
    async check(plugin, checks) {
      const { entry, current } = await checks.codex();
      if (!entry) return { state: "idle", text: "Not set up in Codex" };
      if (!current) return { state: "warn", text: "Codex reads another vault" };
      return { state: "ok", text: "Set up in Codex" };
    }
  }
];

// The overview at the top of the settings: one row per feature that is on, with its state. A row
// scrolls to the feature's section (`sectionOf(feature)`) and marks it for a moment.
export function renderStatus(containerEl, { plugin, checks }, sectionOf) {
  const items = STATUS.filter((item) => plugin.isEnabled(item.feature));
  if (!items.length) return;
  const card = containerEl.createDiv({ cls: "rca-settings-status" });
  for (const item of items) {
    const row = card.createDiv({ cls: "rca-settings-status-row", attr: { role: "button", tabindex: "0" } });
    const mark = row.createSpan({ cls: "rca-settings-status-mark" });
    spinner(mark);
    row.createSpan({ cls: "rca-settings-status-name", text: item.name });
    const text = row.createSpan({ cls: "rca-settings-status-text", text: "Checking…" });
    const show = ({ state, text: line }) => {
      mark.empty();
      row.addClass(`is-${state}`);
      row.setAttribute("aria-label", `${item.name}: ${line}`);
      text.setText(line);
    };
    void item.check(plugin, checks).then(show, (error) => show({ state: "warn", text: `Couldn't check: ${error.message}` }));
    const go = () => {
      const section = sectionOf(item.feature);
      if (!section) return;
      section.scrollIntoView({ behavior: "smooth", block: "start" });
      section.removeClass("is-flash");
      void section.offsetWidth;
      section.addClass("is-flash");
    };
    row.addEventListener("click", go);
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      go();
    });
  }
}
