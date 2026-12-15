import { Notice, TFile } from "obsidian";
import { REFERENCE_ITEMS_FOLDER } from "./constants.js";
import { AddByIdentifierModal } from "./literature/addByIdentifier.js";
import { AddFromPdfModal, onlyPdfs, pickPdfFiles } from "./literature/addFromPdf.js";
import { ImportReferencesModal } from "./literature/importModal.js";
import { CitationSuggestModal } from "./literature/referenceActions.js";
import { filesInFolder, isInsideFolder } from "./paths.js";
import { hasCurrentProfile } from "./literature/searchProfile.js";
import { citationLinksSummary, updateCitationLinks } from "./literature/citationLinks.js";
import { RCA_ICON, registerRcaIcon } from "./ui/logo.js";
import { copyCustomizeInstructions } from "./ui/settings/customize.js";

// The plugin's commands and ribbon icons: the reference library's always, each module's while it
// is on (modules.js).
export function registerCommands(plugin) {
    const on = (id) => plugin.isEnabled(id);
    plugin.addCommand({
      id: "copy-customize-instructions",
      name: "Change this plugin with AI: copy instructions",
      callback: () => void copyCustomizeInstructions(plugin)
    });
    plugin.addCommand({
      id: "show-reference-panel",
      name: "Show the reference panel",
      callback: () => void plugin.ensureReferencePanel({ reveal: true })
    });
    if (on("paperChat")) plugin.addCommand({
      id: "ask-paper",
      name: "Ask the current paper",
      checkCallback: (checking) => {
        const entry = plugin.currentReference();
        if (!entry) return false;
        if (!checking) void plugin.paperChats.open(entry);
        return true;
      }
    });
    if (on("agent")) plugin.addRibbonIcon("bot-message-square", "Read Cite + Agents", () => plugin.agent.open());
    registerRcaIcon();
    plugin.addRibbonIcon(RCA_ICON, "Read Cite + Agents literature library", () => plugin.openLiteratureLibrary(false));
    plugin.addCommand({
      id: "open-literature-library",
      name: "Open literature library",
      callback: () => plugin.openLiteratureLibrary(false)
    });
    plugin.addCommand({
      id: "open-literature-library-window",
      name: "Open literature library in new window",
      callback: () => plugin.openLiteratureLibrary(true)
    });
    plugin.addCommand({
      id: "insert-citation",
      name: "Insert literature citation",
      editorCallback: (editor) => new CitationSuggestModal(plugin.app, plugin, editor).open()
    });
    plugin.addCommand({
      id: "add-by-identifier",
      name: "Add references by DOI or ISBN",
      callback: () => new AddByIdentifierModal(plugin.app, {
        library: plugin.references,
        email: plugin.settings.contactEmail,
        keep: plugin.titleKeepSet(),
        onLearn: (words) => plugin.learnKeepCapitalized(words),
        onAdded: () => void plugin.openLiteratureLibrary(false)
      }).open()
    });
    plugin.addCommand({
      id: "add-from-pdf",
      name: "Add references from PDF files",
      callback: async () => {
        const files = onlyPdfs(await pickPdfFiles());
        if (files.length > 0) new AddFromPdfModal(plugin.app, { plugin, files, onAdded: () => void plugin.openLiteratureLibrary(false) }).open();
      }
    });
    plugin.addCommand({
      id: "import-references",
      name: "Import references from a file (RIS, BibTeX, CSL-JSON, EndNote)",
      callback: () => new ImportReferencesModal(plugin.app, {
        library: plugin.references,
        keep: plugin.titleKeepSet(),
        onLearn: (words) => plugin.learnKeepCapitalized(words),
        onImported: () => void plugin.openLiteratureLibrary(false)
      }).open()
    });
    plugin.addCommand({
      id: "new-reference",
      name: "Add a reference by hand",
      callback: () => plugin.newReference({ ai: false })
    });
    if (on("referenceAi")) plugin.addCommand({
      id: "new-reference-ai",
      name: "Add a reference with AI",
      callback: () => plugin.newReference({ ai: true })
    });
    if (on("fulltext")) plugin.addCommand({
      id: "update-citation-links",
      name: "Update citation links between references",
      callback: async () => new Notice(citationLinksSummary(await updateCitationLinks(plugin)))
    });
    if (on("searchProfiles")) plugin.addCommand({
      id: "make-search-profiles",
      name: "Make AI search profiles for references without one (or with an older one)",
      callback: () => {
        const missing = plugin.references.entries().filter((entry) => entry.fulltext && !hasCurrentProfile(plugin.app.metadataCache.getFileCache(entry.file)?.frontmatter));
        if (missing.length === 0) new Notice("Read Cite + Agents: every reference with a full text has an up-to-date AI search profile.");
        else plugin.searchProfiles.enqueue(missing);
      }
    });
    if (on("agent")) plugin.addCommand({
      id: "open-assistant",
      name: "Open the Agent",
      callback: () => plugin.agent.open()
    });
}

// What the plugin reacts to: the obsidian:// link into the PDF reader, new files, the active tab,
// and the file explorer's right-click menu.
export function registerEvents(plugin) {
    // ↗ links in annotations: obsidian://rca-pdf?key=<citekey>&a=<annotation id> (or &page=N,
    // with &q=<quote> from a saved research note). obsidian://mmscholar-pdf is the name from before
    // the rename to Read Cite + Agents, still in links that notes outside the plugin's folder may hold.
    const openPdfLink = (params) => {
      const entry = plugin.references.entryByCitekey(params.key);
      if (!entry?.pdf) {
        new Notice(`Read Cite + Agents: no PDF for ${params.key || "this link"}.`);
        return;
      }
      void plugin.references.openPdf(entry, { annotation: params.a || null, page: Number(params.page) || null, quote: params.q || null });
    };
    plugin.registerObsidianProtocolHandler("rca-pdf", openPdfLink);
    plugin.registerObsidianProtocolHandler("mmscholar-pdf", openPdfLink);
    // Registered after layout-ready so the files Obsidian reports while loading the vault are skipped.
    plugin.app.workspace.onLayoutReady(() => {
      plugin.registerEvent(plugin.app.vault.on("create", (file) => void plugin.references.autoLinkByFilename(file)));
      // Citation links follow the references: added, renamed, removed, or what identifies one edited.
      const isItem = (path) => isInsideFolder(path, REFERENCE_ITEMS_FOLDER) && path.endsWith(".md");
      const identity = (file) => {
        const data = plugin.app.metadataCache.getFileCache(file)?.frontmatter || {};
        return JSON.stringify([data.title, data.year, data.doi, (data.authors || data.editors || [])[0]]);
      };
      const identities = new Map();
      for (const file of filesInFolder(plugin.app.vault, REFERENCE_ITEMS_FOLDER, ["md"])) identities.set(file.path, identity(file));
      plugin.registerEvent(plugin.app.vault.on("create", (file) => isItem(file.path) && plugin.scheduleCitationLinks()));
      plugin.registerEvent(plugin.app.vault.on("delete", (file) => isItem(file.path) && plugin.scheduleCitationLinks()));
      plugin.registerEvent(plugin.app.vault.on("rename", (file, oldPath) => (isItem(file.path) || isItem(oldPath)) && plugin.scheduleCitationLinks()));
      // Writing cites changes a note too; only a change to what identifies it counts.
      plugin.registerEvent(plugin.app.metadataCache.on("changed", (file) => {
        if (!isItem(file.path)) return;
        const now = identity(file);
        if (identities.has(file.path) && identities.get(file.path) !== now) plugin.scheduleCitationLinks();
        identities.set(file.path, now);
      }));
      // The reference panel follows the active tab: a reference's PDF or note, or the library.
      plugin.registerEvent(plugin.app.workspace.on("active-leaf-change", (leaf) => plugin.followActiveLeaf(leaf)));
    });
    plugin.registerEvent(plugin.app.workspace.on("file-menu", (menu, file) => {
      if (file instanceof TFile && file.extension.toLowerCase() === "pdf") {
        const entry = plugin.references.entryForPdf(file);
        if (entry) {
          menu.addItem((item) => item
            .setTitle("Open in Read Cite + Agents reader")
            .setIcon("book-open-text")
            .onClick(() => void plugin.references.openPdf(entry)));
        }
      }
    }));
}
