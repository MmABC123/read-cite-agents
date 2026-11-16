import { Setting } from "obsidian";

// Settings rows shared by the sections.
export function addToggleSetting(containerEl, name, desc, plugin, key) {
  new Setting(containerEl)
    .setName(name)
    .setDesc(desc)
    .addToggle((toggle) => toggle
      .setValue(Boolean(plugin.settings[key]))
      .onChange(async (value) => {
        plugin.settings[key] = value;
        await plugin.saveSettings();
      }));
}
