import { Notice, Setting } from "obsidian";
import { testDoclingPython } from "../../pdf/conversion.js";
import { CITES_KEY, citationLinksSummary, updateCitationLinks } from "../../literature/citationLinks.js";
import { addToggleSetting } from "./helpers.js";

// The full-text conversion module: Docling, and the citation links found in the full texts.
export function renderFulltextSettings(containerEl, { plugin }) {
  new Setting(containerEl).setName("Full-text conversion (Docling)").setHeading();
  containerEl.createEl("p", {
    text: "Docling converts reference PDFs and Word files to Markdown full texts, which the AI reads and searches.",
    cls: "setting-item-description"
  });
  new Setting(containerEl)
    .setName("Docling Python path")
    .setDesc("Path to a Python executable that has Docling installed, for example /usr/bin/python3 or a venv's python.")
    .addText((text) => text
      .setPlaceholder("/usr/bin/python3")
      .setValue(plugin.settings.doclingPythonPath)
      .onChange(async (value) => {
        plugin.settings.doclingPythonPath = value.trim();
        await plugin.saveSettings();
      }));
  addToggleSetting(
    containerEl,
    "Extract images",
    "Save figures as image files referenced from the Markdown. Slower.",
    plugin,
    "pdfExtractImages"
  );
  addToggleSetting(
    containerEl,
    "Recognize formulas",
    "Convert math formulas to LaTeX in converted full texts. Papers without formulas convert as fast as without it; each paper with formulas takes some 15 seconds longer. Off: formulas are left out and marked \"[formula not converted]\".",
    plugin,
    "recognizeFormulas"
  );
  addToggleSetting(
    containerEl,
    "Auto-rename garbage filenames",
    "When a PDF's filename looks like a numeric ID or download hash, ask Claude to rename both the PDF and its converted Markdown to \"Author - Year - Title\" using the converted content. Filenames that already look like a citation are left alone.",
    plugin,
    "pdfAutoRenameEnabled"
  );
  new Setting(containerEl)
    .setName("Docling connection test")
    .setDesc("Verify the configured Python has Docling installed.")
    .addButton((button) => button.setButtonText("Test").onClick(async () => {
      const pythonPath = String(plugin.settings.doclingPythonPath || "").trim();
      if (!pythonPath) {
        new Notice("Set a Docling Python path first.");
        return;
      }
      button.setDisabled(true).setButtonText("Testing...");
      try {
        const version = await testDoclingPython(pythonPath);
        new Notice(`Docling ${version} is ready.`);
      } catch (error) {
        new Notice(`Docling check failed: ${error.message}`, 10000);
      } finally {
        button.setDisabled(false).setButtonText("Test");
      }
    }));
  new Setting(containerEl)
    .setName("Citation links between references")
    .setDesc(`Reads each full text's reference list and records which other references in the library it cites, as a "${CITES_KEY}" property in the citing paper's reference note. "Cited by" shows in the backlinks and the graph. No AI, no cost. Also runs by itself after each batch of full-text conversions, and when a reference is added, removed or has its title, authors, year or DOI changed.`)
    .addButton((button) => button.setButtonText("Update").onClick(async () => {
      button.setDisabled(true).setButtonText("Updating...");
      try {
        new Notice(citationLinksSummary(await updateCitationLinks(plugin)));
      } catch (error) {
        new Notice(`Updating citation links failed: ${error.message}`, 10000);
      } finally {
        button.setDisabled(false).setButtonText("Update");
      }
    }));
}
