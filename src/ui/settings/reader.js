import { Setting } from "obsidian";
import { ANNOTATION_COLORS, defaultAnnotationHex } from "../../literature/annotations.js";

// Reading: which viewer opens PDFs, and the four highlight colours in one row.
export function renderReaderSettings(containerEl, { plugin, refresh }) {
  new Setting(containerEl).setName("Reading").setHeading();
  new Setting(containerEl)
    .setName("Open PDFs with")
    .setDesc("Only the Read Cite + Agents reader keeps highlights and notes.")
    .addDropdown((dropdown) => dropdown
      .addOption("reader", "Read Cite + Agents reader")
      .addOption("obsidian", "Obsidian's viewer")
      .setValue(plugin.settings.pdfViewer === "obsidian" ? "obsidian" : "reader")
      .onChange(async (value) => {
        plugin.settings.pdfViewer = value;
        plugin.references.useReader = value !== "obsidian";
        await plugin.saveSettings();
      }));
  const colours = new Setting(containerEl)
    .setName("Highlight colours")
    .setDesc("Changing one recolours the highlights already made with it.")
    .setClass("rca-settings-colours");
  for (const color of ANNOTATION_COLORS) {
    colours.addColorPicker((picker) => {
      picker.setValue(color.hex).onChange(async (value) => {
        plugin.settings.annotationColors = { ...plugin.settings.annotationColors, [color.id]: value };
        await plugin.saveSettings();
        plugin.applyAnnotationPalette();
      });
      const input = picker.colorPickerEl;
      if (typeof input?.setAttribute === "function") input.setAttribute("aria-label", `${color.label} highlights`);
    });
  }
  if (ANNOTATION_COLORS.some((color) => color.hex !== defaultAnnotationHex(color.id))) {
    colours.addExtraButton((button) => button.setIcon("rotate-ccw").setTooltip("Reset to the default colours").onClick(async () => {
      plugin.settings.annotationColors = {};
      await plugin.saveSettings();
      plugin.applyAnnotationPalette();
      refresh();
    }));
  }
}
