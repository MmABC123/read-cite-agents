import { Notice, Setting } from "obsidian";
import { RELEASES_URL } from "../../constants.js";
import { writeServerFile } from "../../mcp/codex.js";

// The AI apps section: Claude Desktop (its own extension, rca.mcpb), Codex and other apps, which run
// the server file in the plugin's folder (src/mcp/codex.js). For Codex and the others the plugin gives
// what to paste; it never changes their settings itself.
export function renderCodexSettings(containerEl, { plugin, checks }) {
  new Setting(containerEl).setName("AI apps (MCP)").setHeading();
  new Setting(containerEl)
    .setName("Claude Desktop")
    .setDesc("Open rca.mcpb from the latest release, and choose this vault's folder when Claude asks.")
    .addButton((button) => button.setButtonText("Open releases").onClick(() => window.open(RELEASES_URL)));

  const codex = new Setting(containerEl).setName("Codex").setDesc("Checking…");
  const others = new Setting(containerEl).setName("Gemini and other apps").setDesc("Checking…");
  // Writes the server file (kept current after updates from then on), then copies the text.
  const copy = (button, label, text, done) => button.setButtonText(label).onClick(async () => {
    try {
      await writeServerFile(plugin);
      await navigator.clipboard.writeText(text());
      new Notice(done, 10000);
    } catch (error) {
      new Notice(`Read Cite + Agents: ${error.message}`, 10000);
    }
  });
  void checks.codex().then(({ configPath, entry, current, node, toml, command }) => {
    const needsNode = node ? "" : " Node.js 18 or later wasn't found: install it, or put its full path in place of node.";
    if (!entry) codex.setDesc(`Copy the settings and paste them at the end of Codex's config file, ${configPath}, then restart Codex.${needsNode}`);
    else if (!current) codex.setDesc(`Codex runs Read Cite + Agents for another vault or copy of the plugin. Copy the settings and put them in place of the [mcp_servers.rca] table in ${configPath}, then restart Codex.${needsNode}`);
    else codex.setDesc(`Set up. In Codex, type /mcp to check that rca is listed. To remove it, delete the [mcp_servers.rca] table from ${configPath}.`);
    codex.addButton((button) => {
      copy(button, "Copy settings", () => toml, `Copied. Paste it into ${configPath} and restart Codex.`);
      if (!current) button.setCta();
    });
    others.setDesc(`Add a local MCP server with this command in the app (see Getting started for Gemini).${needsNode}`);
    others.addButton((button) => copy(button, "Copy command", () => command, "Command copied. Add it as a local MCP server in the app."));
  }).catch((error) => codex.setDesc(`Could not read Codex's config: ${error.message}`));
}
