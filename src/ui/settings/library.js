import { Setting } from "obsidian";

// The reference library's settings (the core: always shown).
export function renderLibrarySettings(containerEl, { plugin }) {
  new Setting(containerEl).setName("Reference library").setHeading();
  new Setting(containerEl)
    .setName("Contact email for metadata lookups")
    .setDesc("Optional. Sent to OpenAlex with DOI lookups, which gives faster and more reliable abstract lookups. Leave empty to send nothing.")
    .addText((text) => text
      .setPlaceholder("you@example.com")
      .setValue(plugin.settings.contactEmail || "")
      .onChange(async (value) => {
        plugin.settings.contactEmail = value.trim();
        await plugin.saveSettings();
      }));
  new Setting(containerEl)
    .setName("Keep capitalized in titles")
    .setDesc(`Names and other words that converting a title to sentence case must not lowercase, one per line or separated by commas. Words you switch back to capitalized when reviewing a conversion are added here. Always kept: acronyms (PTSD), words with inner capitals or digits (iPhone, COVID-19), and common place, language and month names.`)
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
