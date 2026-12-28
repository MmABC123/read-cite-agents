import { Notice, Setting } from "obsidian";
import { BROWSER_GUIDE_URL, CONNECTOR_PORT } from "../../constants.js";
import { saveExtension } from "../../connector/extensionFolder.js";
import { newConnectorToken } from "../../connector/server.js";

// The Browser extension option: the pairing code the extension needs, and how to install it.
export function renderConnectorSettings(containerEl, { plugin, refresh }) {
  const { settings } = plugin;
  new Setting(containerEl)
    .setName("Extension in Chrome or Edge")
    .setDesc("Install it once: show its folder, open chrome://extensions (Edge: edge://extensions), turn on Developer mode (and leave it on), and drag the folder onto that page. It stays up to date with the plugin.")
    .addButton((button) => button.setButtonText("Setup guide").onClick(() => window.open(BROWSER_GUIDE_URL)))
    .addButton((button) => button.setButtonText("Show the extension folder").setCta().onClick(async () => {
      try {
        const folder = await saveExtension(plugin.manifest.version);
        window.require?.("electron")?.shell?.showItemInFolder(folder);
        new Notice("Drag the rca-browser folder onto chrome://extensions, with Developer mode on. Then paste the pairing code into the extension's options.", 30000);
      } catch (error) {
        new Notice(`Read Cite + Agents: the extension's folder could not be saved: ${error.message}`, 10000);
      }
    }));

  const pairing = new Setting(containerEl).setName("Pairing code");
  if (!settings.connectorToken) {
    pairing.setDesc("The extension needs it to add to your library.");
    pairing.addButton((button) => button.setButtonText("Make a pairing code").setCta().onClick(async () => {
      settings.connectorToken = newConnectorToken();
      await plugin.saveSettings();
      plugin.connectorServer.restart();
      refresh();
    }));
    return;
  }
  pairing.setDesc(plugin.connectorServer.running
    ? "Paste it into the extension's options. Obsidian must be open while you save."
    : plugin.connectorServer.portInUse
      ? `Paste it into the extension's options. Port ${CONNECTOR_PORT} is in use, most likely by the plugin in another open vault: close that vault and reload the plugin.`
      : `Paste it into the extension's options. Its server (127.0.0.1:${CONNECTOR_PORT}) isn't running: reload the plugin.`);
  pairing.addText((text) => {
    text.setValue(settings.connectorToken).setDisabled(true);
    text.inputEl.addClass("rca-connector-token");
  });
  pairing.addButton((button) => button.setButtonText("Copy").onClick(async () => {
    await navigator.clipboard.writeText(settings.connectorToken);
    new Notice("Pairing code copied.");
  }));
  pairing.addButton((button) => button.setButtonText("New code").setWarning().onClick(async () => {
    settings.connectorToken = newConnectorToken();
    await plugin.saveSettings();
    plugin.connectorServer.restart();
    new Notice("New pairing code made. Paste it into the extension's options: the old one no longer works.", 8000);
    refresh();
  }));
}
