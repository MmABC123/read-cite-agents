import { Notice, Setting } from "obsidian";
import { testDoclingPython } from "../../pdf/conversion.js";
import { CITES_KEY, citationLinksSummary, updateCitationLinks } from "../../literature/citationLinks.js";
import { busyButton } from "../busy.js";
import { addToggleSetting } from "./helpers.js";

// The Full text section: the Python that has Docling, with Test. Its options are under Advanced
// (renderFulltextOptions).
export function renderFulltextSettings(containerEl, { plugin }) {
  new Setting(containerEl).setName("Full text (Docling)").setHeading();
  const setting = new Setting(containerEl)
    .setName("Docling's Python")
    .setDesc("A Python that has Docling installed, such as a venv's python.")
    .addText((text) => text
      .setPlaceholder("/usr/bin/python3")
      .setValue(plugin.settings.doclingPythonPath)
      .onChange(async (value) => {
        plugin.settings.doclingPythonPath = value.trim();
        await plugin.saveSettings();
      }))
    .addButton((button) => button.setButtonText("Test").onClick(async () => {
      const pythonPath = String(plugin.settings.doclingPythonPath || "").trim();
      if (!pythonPath) {
        setting.setDesc("✗ Enter the path to a Python first.");
        return;
      }
      const done = busyButton(button.buttonEl, "Testing…");
      try {
        setting.setDesc(`✓ Docling ${await testDoclingPython(pythonPath)} is ready.`);
      } catch (error) {
        setting.setDesc(`✗ ${error.message}`);
      } finally {
        done();
      }
    }));
}

// Conversion options and citation links (under Advanced).
export function renderFulltextOptions(containerEl, { plugin }) {
  new Setting(containerEl).setName("Full text").setHeading();
  addToggleSetting(containerEl, "Extract images", "Save figures as image files in the full text. Slower.", plugin, "pdfExtractImages");
  addToggleSetting(
    containerEl,
    "Recognize formulas",
    "Formulas become LaTeX, about 15 seconds more per paper that has them. Off: they're left out.",
    plugin,
    "recognizeFormulas"
  );
  new Setting(containerEl)
    .setName("Citation links")
    .setDesc(`Records which references in the library each paper cites, as "${CITES_KEY}" in its note. Runs by itself after conversions and edits.`)
    .addButton((button) => button.setButtonText("Update now").onClick(async () => {
      const done = busyButton(button.buttonEl, "Updating…");
      try {
        new Notice(citationLinksSummary(await updateCitationLinks(plugin)));
      } catch (error) {
        new Notice(`Updating citation links failed: ${error.message}`, 10000);
      } finally {
        done();
      }
    }));
}
