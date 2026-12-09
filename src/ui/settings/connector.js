import { Notice, Setting } from "obsidian";
import { CONNECTOR_PORT, RELEASES_URL } from "../../constants.js";
import { newConnectorToken } from "../../connector/server.js";

// The Browser extension option: the pairing code the extension needs, and how to install it.
export function renderConnectorSettings(containerEl, { plugin, refresh }) {
  const { settings } = plugin;
  new Setting(containerEl).setName("Browser extension").setHeading();
  new Setting(containerEl)
    .setName("Install")
    .setDesc("Unzip rca-browser.zip from the latest release to a folder you keep. In chrome://extensions, turn on Developer mode and choose Load unpacked.")
    .addButton((button) => button.setButtonText("Open releases").onClick(() => window.open(RELEASES_URL)));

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
