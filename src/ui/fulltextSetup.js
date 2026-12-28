import { Notice } from "obsidian";

// Without Docling the library works, but there are no full texts. These lead to setting it up (the
// Full text card in the settings) from where a full text is missed.

// A link to the setup; before() runs first (a modal closes itself).
export function fulltextSetupLink(parent, plugin, text, before = null) {
  const link = parent.createEl("a", { cls: "rca-fulltext-setup-link", text, href: "#" });
  link.onclick = (event) => {
    event.preventDefault();
    before?.();
    plugin.openFeatureSettings("fulltext");
  };
  return link;
}

// The notice when something should be converted and Docling isn't there: every time someone asks
// for it, but only once per session when it merely follows from adding a file.
export function offerFulltextSetup(plugin, { asked = false } = {}) {
  if (!asked && plugin.fulltextSetupOffered) return;
  plugin.fulltextSetupOffered = true;
  const notice = new Notice("", 15000);
  const fragment = activeDocument.createDocumentFragment();
  const text = activeDocument.createElement("div");
  text.textContent = asked
    ? "Converting needs Docling, a free tool that isn't on this computer yet."
    : "Added. To let the AI and the search read whole papers, set up full text once.";
  const link = activeDocument.createElement("a");
  link.textContent = "Set up full text";
  link.addEventListener("click", () => {
    notice.hide();
    plugin.openFeatureSettings("fulltext");
  });
  fragment.append(text, link);
  notice.setMessage(fragment);
}
