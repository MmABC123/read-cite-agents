import { Notice, Setting } from "obsidian";
import { checkDoclingPython, keepFoundDocling } from "../../pdf/docling.js";
import { DOCLING_GUIDE_URL } from "../../pdf/doclingHelp.js";
import { CITES_KEY, citationLinksSummary, updateCitationLinks } from "../../literature/citationLinks.js";
import { busyButton } from "../busy.js";
import { addToggleSetting } from "./helpers.js";

// The Full text section: the Python that has Docling, with Test, and a link to how to install it.
// Its options are under Advanced (renderFulltextOptions).
export function renderFulltextSettings(containerEl, { plugin }) {
  new Setting(containerEl).setName("Full text (Docling)").setHeading();
  let field = null;
  let setting = null;
  // The description, a link to how to install Docling, and Test's result under them.
  const describe = (result = "") => {
    setting.setDesc("The full path of a Python that has Docling installed. Empty: Test looks in ~/docling-env and the usual places. ");
    setting.descEl.createEl("a", { text: "How to install Docling", href: DOCLING_GUIDE_URL });
    if (result) setting.descEl.createDiv({ cls: "rca-setting-result", text: result });
  };
  setting = new Setting(containerEl)
    .setName("Docling's Python")
    .addText((text) => {
      field = text;
      text
        .setPlaceholder("~/docling-env/bin/python")
        .setValue(plugin.settings.doclingPythonPath)
        .onChange(async (value) => {
          plugin.settings.doclingPythonPath = value.trim();
          await plugin.saveSettings();
        });
    })
    .addButton((button) => button.setButtonText("Test").onClick(async () => {
      const done = busyButton(button.buttonEl, "Testing…");
      try {
        const result = await checkDoclingPython(plugin, { again: true, everywhere: true });
        if (result.version && result.found) {
          await keepFoundDocling(plugin, result);
          field?.setValue(result.python);
          describe(`✓ Found Docling ${result.version} at ${result.python}; it's ready.`);
        } else if (result.version) {
          describe(`✓ Docling ${result.version} is ready.`);
        } else if (!result.python) {
          describe("✗ No Python with Docling was found in ~/docling-env or the usual places. Install it (How to install Docling), or enter its Python's path.");
        } else {
          describe(`✗ ${result.error}`);
        }
      } finally {
        done();
      }
    }));
  describe();
}

// Conversion options and citation links (under Advanced).
export function renderFulltextOptions(containerEl, { plugin }) {
  new Setting(containerEl).setName("Full text").setHeading();
  new Setting(containerEl)
    .setName("Model download address")
    .setDesc("Docling downloads its models once, the first time it needs them, from Hugging Face. Where huggingface.co is slow or blocked, enter a mirror's address. Empty: Hugging Face.")
    .addText((text) => text
      .setPlaceholder("https://huggingface.co")
      .setValue(plugin.settings.doclingModelEndpoint || "")
      .onChange(async (value) => {
        plugin.settings.doclingModelEndpoint = value.trim();
        await plugin.saveSettings();
      }));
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
