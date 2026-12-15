import { Notice, setIcon } from "obsidian";
import { CUSTOMIZE_GUIDE_URL, NEW_ISSUE_URL, customizeInstructions } from "../../customize.js";

// The instructions for this vault's plugin, copied for the user to paste into their coding AI.
export async function copyCustomizeInstructions(plugin) {
  const text = customizeInstructions({
    version: plugin.manifest.version,
    id: plugin.manifest.id,
    pluginDir: plugin.pluginDirectory,
    vaultPath: plugin.app.vault.adapter.basePath
  });
  try {
    await navigator.clipboard.writeText(text);
    new Notice("Instructions copied. Paste them into Claude Code, Codex or another coding AI, then say what to change.", 8000);
  } catch (error) {
    new Notice(`Could not copy the instructions: ${error.message}`);
  }
}

// "Make it work your way": a card on the settings page that hands a change to the user's own
// coding AI, or suggests it for everyone.
export function renderCustomizeCard(containerEl, { plugin }) {
  const card = containerEl.createDiv({ cls: "rca-customize-card" });
  const head = card.createDiv({ cls: "rca-customize-head" });
  setIcon(head.createSpan({ cls: "rca-customize-icon" }), "sparkles");
  head.createSpan({ cls: "rca-customize-title", text: "Make it work your way" });
  card.createEl("p", {
    cls: "rca-customize-text",
    text: "Something you'd do differently? The plugin is open source: ask Claude Code, Codex or another coding AI to change it for you. It works on its own copy, which updates leave alone."
  });
  const actions = card.createDiv({ cls: "rca-customize-actions" });
  const copy = actions.createEl("button", { cls: "mod-cta", text: "Copy instructions for your AI" });
  copy.onclick = () => void copyCustomizeInstructions(plugin);
  const suggest = actions.createEl("button", { text: "Suggest it to everyone" });
  suggest.setAttribute("aria-label", "Open a new issue on GitHub");
  suggest.onclick = () => window.open(NEW_ISSUE_URL);
  actions.createEl("a", { cls: "rca-customize-link", text: "How it works", href: CUSTOMIZE_GUIDE_URL });
}
