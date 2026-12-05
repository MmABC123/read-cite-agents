import { Notice, Setting } from "obsidian";
import { RELEASES_URL } from "../../constants.js";
import { connectCodex, disconnectCodex, serverPath } from "../../mcp/codex.js";

// The AI apps section: Claude Desktop (its own extension, rca.mcpb), Codex (Connect adds Read Cite +
// Agents' MCP server to Codex's settings, src/mcp/codex.js) and other apps, which run the same
// server file.
export function renderCodexSettings(containerEl, { plugin, refresh, checks }) {
  new Setting(containerEl).setName("AI apps (MCP)").setHeading();
  new Setting(containerEl)
    .setName("Claude Desktop")
    .setDesc("Open rca.mcpb from the latest release, and choose this vault's folder when Claude asks.")
    .addButton((button) => button.setButtonText("Open releases").onClick(() => window.open(RELEASES_URL)));

  const setting = new Setting(containerEl).setName("Codex").setDesc("Checking…");
  const run = (button, label, action, done) => button.setButtonText(label).onClick(async () => {
    button.setDisabled(true);
    try {
      await action();
      new Notice(done, 8000);
    } catch (error) {
      new Notice(`Read Cite + Agents: ${error.message}`, 10000);
    }
    refresh();
  });
  const connected = "Connected to Codex. Restart Codex if it is open, then ask about your references there.";
  const others = new Setting(containerEl).setName("Other apps").setDesc("Gemini and other apps run the server file that Connect writes; see the README.");
  void checks.codex().then(({ configPath, entry, current }) => {
    if (!entry) {
      setting.setDesc(`Adds Read Cite + Agents to Codex's settings (${configPath}). Needs Node.js 18 or later.`);
      setting.addButton((button) => run(button.setCta(), "Connect", () => connectCodex(plugin), connected));
      return;
    }
    if (!current) {
      setting.setDesc("Codex is set up with another vault or copy of Read Cite + Agents. Connect points it here.");
      setting.addButton((button) => run(button.setCta(), "Connect", () => connectCodex(plugin), connected));
    } else {
      setting.setDesc("Connected. In Codex, type /mcp to check that rca is listed.");
      setting.addButton((button) => run(button, "Reconnect", () => connectCodex(plugin), connected));
      others.setDesc(`Gemini and other apps can run the same server file (see the README): ${serverPath(plugin)}`);
      others.addButton((button) => button.setButtonText("Copy path").onClick(async () => {
        await navigator.clipboard.writeText(serverPath(plugin));
        new Notice("Server path copied.");
      }));
    }
    setting.addButton((button) => run(button, "Disconnect", () => disconnectCodex(), "Disconnected from Codex. Restart Codex if it is open."));
  }).catch((error) => setting.setDesc(`Could not read Codex's settings: ${error.message}`));
}
