import { Setting } from "obsidian";
import { ANNOTATION_COLORS, defaultAnnotationHex } from "../../literature/annotations.js";

// The PDF reader (part of the library): which viewer opens PDFs, and the highlight colours.
export function renderReaderSettings(containerEl, { plugin, refresh }) {
  new Setting(containerEl).setName("PDF reader").setHeading();
  new Setting(containerEl)
    .setName("Open PDFs with")
    .setDesc("The Read Cite + Agents reader keeps highlights and notes in the reference note. Obsidian's viewer has no annotations; the reader stays in a PDF's right-click menu.")
    .addDropdown((dropdown) => dropdown
      .addOption("reader", "Read Cite + Agents reader")
      .addOption("obsidian", "Obsidian's viewer")
      .setValue(plugin.settings.pdfViewer === "obsidian" ? "obsidian" : "reader")
      .onChange(async (value) => {
        plugin.settings.pdfViewer = value;
        plugin.references.useReader = value !== "obsidian";
        await plugin.saveSettings();
      }));
  ANNOTATION_COLORS.forEach((color, index) => {
    const setting = new Setting(containerEl)
      .setName(`Highlight colour ${index + 1}`)
      .setDesc(`Shown as ${color.dot} (“${color.id}”) in reference notes. Changing it recolours the highlights already made with it.`);
    setting.addColorPicker((picker) => picker
      .setValue(color.hex)
      .onChange(async (value) => {
        plugin.settings.annotationColors = { ...plugin.settings.annotationColors, [color.id]: value };
        await plugin.saveSettings();
        plugin.applyAnnotationPalette();
      }));
    if (color.hex !== defaultAnnotationHex(color.id)) {
      setting.addExtraButton((button) => button.setIcon("rotate-ccw").setTooltip("Reset to default").onClick(async () => {
        const rest = { ...plugin.settings.annotationColors };
        delete rest[color.id];
        plugin.settings.annotationColors = rest;
        await plugin.saveSettings();
        plugin.applyAnnotationPalette();
        refresh();
      }));
    }
  });
}
