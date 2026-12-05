import { Setting } from "obsidian";

// The reference library's options (under Advanced).
export function renderLibrarySettings(containerEl, { plugin }) {
  new Setting(containerEl).setName("Reference library").setHeading();
  new Setting(containerEl)
    .setName("Email for metadata lookups")
    .setDesc("Optional. Sent to OpenAlex with DOI lookups, which makes them faster and more reliable.")
    .addText((text) => text
      .setPlaceholder("you@example.com")
      .setValue(plugin.settings.contactEmail || "")
      .onChange(async (value) => {
        plugin.settings.contactEmail = value.trim();
        await plugin.saveSettings();
      }));
  new Setting(containerEl)
    .setName("Keep capitalized in titles")
    .setDesc("Words that sentence case must not lowercase, one per line. Acronyms, words like iPhone or COVID-19, and common place, language and month names are always kept.")
    .addTextArea((area) => {
      area.inputEl.rows = 5;
      area
        .setPlaceholder("Schwartz\nScandinavia")
        .setValue((plugin.settings.keepCapitalizedWords || []).join("\n"))
        .onChange(async (value) => {
          plugin.settings.keepCapitalizedWords = Array.from(new Set(value.split(/[\n,]/).map((word) => word.trim()).filter(Boolean)));
          await plugin.saveSettings();
        });
    });
}
