import { Notice, Setting } from "obsidian";
import { codexStatus, connectCodex, disconnectCodex, serverPath } from "../../mcp/codex.js";

// The Codex module: adds Read Cite + Agents' MCP server to Codex's settings (src/mcp/codex.js), so
// the Codex app, CLI and IDE extension can read the library.
export function renderCodexSettings(containerEl, { plugin, refresh }) {
  new Setting(containerEl).setName("Codex").setHeading();
  const setting = new Setting(containerEl).setName("Connection").setDesc("Checking Codex's settings...");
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
  void codexStatus(plugin).then(({ configPath, entry, current }) => {
    if (!entry) {
      setting.setDesc(`Lets Codex (the app, the command line and the IDE extension) read your library: references, full texts, and your notes when asked. Connect adds Read Cite + Agents to Codex's settings (${configPath}) and writes the server file that Gemini and other apps can run too (see the README). Needs Node.js 18 or later.`);
      setting.addButton((button) => run(button.setCta(), "Connect", () => connectCodex(plugin), connected));
      return;
    }
    if (!current) {
      setting.setDesc(`Codex is set up with another copy of Read Cite + Agents or another vault (${configPath}). Connect to point it at this vault.`);
      setting.addButton((button) => run(button.setCta(), "Connect", () => connectCodex(plugin), connected));
    } else {
      setting.setDesc(`Connected. In Codex, ask about your references; type /mcp there to check that rca is listed. Restart Codex after connecting. Gemini and other apps can run the same server: ${serverPath(plugin)} (see the README).`);
      setting.addButton((button) => run(button, "Reconnect", () => connectCodex(plugin), connected));
    }
    setting.addButton((button) => run(button, "Disconnect", () => disconnectCodex(), "Disconnected from Codex. Restart Codex if it is open."));
  }).catch((error) => setting.setDesc(`Could not read Codex's settings: ${error.message}`));
}
