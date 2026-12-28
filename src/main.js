import { MarkdownView, Notice, Plugin, requestUrl } from "obsidian";
import * as path from "path";
import { ConversationStore } from "./history.js";
import { DEFAULT_SETTINGS, OBSOLETE_SETTINGS, RCA_ROOT_FOLDER, REFERENCES_FOLDER, REFERENCE_FULLTEXT_FOLDER, REFERENCE_ITEMS_FOLDER, REFERENCE_PDFS_FOLDER, VIEW_TYPE_AGENT, VIEW_TYPE_LITERATURE, VIEW_TYPE_PDF_READER, VIEW_TYPE_REFERENCE_PANEL } from "./constants.js";
import { ANNOTATION_COLORS, setAnnotationPalette } from "./literature/annotations.js";
import { keepSet } from "./literature/titleCase.js";
import { ItemEditorModal } from "./literature/itemEditor.js";
import { ReferenceLibrary } from "./literature/library.js";
import { PdfReaderView } from "./literature/pdfReader.js";
import { FulltextConverter } from "./literature/fulltext.js";
import { SearchProfiles } from "./literature/searchProfiles.js";
import { CollectionStore } from "./literature/collections.js";
import { LiteratureLibraryView } from "./literature/libraryView.js";
import { PaperChats } from "./literature/paperChats.js";
import { ReferenceActions } from "./literature/referenceActions.js";
import { referenceAi } from "./literature/referenceAiEnv.js";
import { ReferencePanelView } from "./literature/referencePanel.js";
import { AgentPanel } from "./ui/agentPanel.js";
import { AssistantView } from "./ui/assistantView.js";
import { RcaSettingTab } from "./ui/settingsTab.js";
import { trackSidebarWidth } from "./ui/sidebarWidth.js";
import { WordServer } from "./word/server.js";
import { refreshExtension } from "./connector/extensionFolder.js";
import { ConnectorServer } from "./connector/server.js";
import { refreshServerFile } from "./mcp/codex.js";
import { migrateModelSettings } from "./ai/providers.js";
import { refreshModelPickers } from "./ui/modelPicker.js";
import { API_KEY_SERVICES, ApiKeyAccount, ChatGptAccount, fetchVia, fileStore, keychainStore, setAiAccount } from "./ai/chatgpt.js";
import { certificateDirectory } from "./word/certificate.js";
import { registerCommands, registerEvents } from "./commands.js";
import { NEW_INSTALL_SWITCHES, activeFeatures, cleanSwitches } from "./modules.js";
import { QuoteChecker } from "./literature/quoteCheck.js";
import { IssueChecker } from "./literature/issueCheck.js";
import { updateCitationLinks } from "./literature/citationLinks.js";

// The plugin: the reference library (the core) and the services of the feature modules
// (modules.js), each in its own file:
//   reader      literature/pdfReader.js            fulltext   literature/fulltext.js
//   paperChat   literature/paperChats.js           referenceAi literature/referenceAiEnv.js
//   agent       ui/agentPanel.js, ui/assistantView.js, agent/recall.js
//   word        word/server.js (the local HTTPS server)
//   codex       mcp/codex.js, ui/settings/codex.js (the AI apps (MCP) feature)
export default class RcaPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    // The features that are on (modules.js), read once: switching one takes effect on reload.
    this.activeFeatures = activeFeatures(this.settings.modules);
    await this.createServices();
    this.applyAnnotationPalette(false);
    // A window opened later gets the highlight colours too.
    this.registerEvent(this.app.workspace.on("window-open", (win) => this.setPaletteVariables(win.doc)));
    this.registerViews();
    trackSidebarWidth(this);
    registerCommands(this);
    registerEvents(this);
    this.settingTab = new RcaSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
    // The local HTTPS server, for the Word add-in.
    this.wordServer = new WordServer(this);
    if (this.isEnabled("word")) void this.wordServer.start();
    this.connectorServer = new ConnectorServer(this);
    if (this.isEnabled("browser")) {
      this.connectorServer.start();
      // The browser runs the extension from a folder: keep it current after an update.
      void refreshExtension(this.manifest.version).catch((error) => console.error("Read Cite + Agents: could not update the browser extension's folder.", error));
    }
    // Codex and other AI apps run the MCP server from the plugin folder: keep it current after an update.
    if (this.isEnabled("codex")) void refreshServerFile(this).catch((error) => console.error("Read Cite + Agents: could not update the MCP server for AI apps.", error));
  }

  // Whether a feature is on (modules.js) in this session.
  isEnabled(id) {
    return this.activeFeatures.has(id);
  }

  // Opens the settings page at a feature's card.
  openFeatureSettings(feature) {
    this.app.setting?.open();
    this.app.setting?.openTabById(this.manifest.id);
    this.settingTab.showFeature(feature);
  }

  // Reloads the plugin, so switched modules take effect.
  async reloadPlugin() {
    const { plugins } = this.app;
    const id = this.manifest.id;
    await plugins.disablePlugin(id);
    await plugins.enablePlugin(id);
  }

  // Saved settings over the defaults, with the changes of earlier versions carried over.
  async loadSettings() {
    const saved = await this.loadData();
    const savedSettings = saved || {};
    this.settings = Object.assign({}, DEFAULT_SETTINGS, savedSettings);
    this.settings.modules = { ...(savedSettings.modules || {}) };
    // The PDF reader was a module of its own; switched off, PDFs opened in Obsidian's viewer. It is
    // part of the library now, and which viewer opens PDFs is a setting.
    if (this.settings.modules.reader === false && !savedSettings.pdfViewer) this.settings.pdfViewer = "obsidian";
    delete this.settings.modules.reader;
    // The Agent no longer reads step by step under a reading budget (agent/recall.js).
    delete this.settings.agentReadBudget;
    // Grok is no longer a provider: Claude Code answers, and its old settings are dropped.
    if (this.settings.aiProvider === "grok") this.settings.aiProvider = "claude";
    for (const key of ["grokCliPath", "grokModel", "grokAgentModel"]) delete this.settings[key];
    const migratedModels = migrateModelSettings(this.settings, savedSettings);
    // Semantic search (embeddings, indexes, knowledge libraries) was removed: its settings, the
    // embedding API key among them, are dropped from the saved settings. So are the switches that
    // no longer mean anything (semantic search's, and the AI features' own: AI is one switch now).
    this.settings.modules = cleanSwitches(this.settings.modules);
    const switchesCleaned = Object.keys(savedSettings.modules || {}).length !== Object.keys(this.settings.modules).length;
    const obsolete = OBSOLETE_SETTINGS.filter((key) => key in savedSettings);
    for (const key of obsolete) delete this.settings[key];
    // A new install (no settings, no library in the vault) starts with the core features only.
    const newInstall = !saved && !await this.app.vault.adapter.exists(RCA_ROOT_FOLDER);
    if (newInstall) this.settings.modules = { ...NEW_INSTALL_SWITCHES };
    if (newInstall || obsolete.length || migratedModels || switchesCleaned) await this.saveSettings();
  }

  // The objects the plugin's views and commands share, and the vault folders they work in.
  async createServices() {
    this.pluginDirectory = path.join(this.app.vault.adapter.basePath, this.manifest.dir || path.join(this.app.vault.configDir, "plugins", this.manifest.id));
    // The ChatGPT sign-in and the API keys, kept in Obsidian's keychain (or, without one, a file only
    // the user can read in the plugin's system folder), never in the synced settings.
    const secrets = this.app.secretStorage;
    const keychain = secrets?.isEncryptionAvailable?.();
    this.chatgpt = new ChatGptAccount({
      store: keychain ? keychainStore(secrets) : fileStore(certificateDirectory()),
      openUrl: (url) => window.open(url),
      fetchImpl: fetchVia(requestUrl)
    });
    setAiAccount("chatgpt", this.chatgpt);
    this.apiKeys = {};
    for (const [id, service] of Object.entries(API_KEY_SERVICES)) {
      this.apiKeys[id] = new ApiKeyAccount({
        service,
        store: keychain ? keychainStore(secrets, service.secretId) : fileStore(certificateDirectory(), service.file),
        fetchImpl: fetchVia(requestUrl)
      });
      setAiAccount(id, this.apiKeys[id]);
    }
    this.references = new ReferenceLibrary(this.app);
    this.quoteChecker = new QuoteChecker(this.app);
    this.issueChecker = new IssueChecker(this);
    this.register(() => this.issueChecker.stop());
    this.references.useReader = this.settings.pdfViewer !== "obsidian";
    this.collections = new CollectionStore(this.app, () => this.references.itemFiles());
    this.collectionsReady = this.collections.load();
    this.actions = new ReferenceActions(this);
    // What the reference panel shows: the references picked in the library, or the one whose PDF or
    // note is active. Paths, so entries are re-read fresh.
    this.referenceSelection = { paths: [], collectionPath: null, source: null };
    this.fulltext = new FulltextConverter(this);
    this.searchProfiles = new SearchProfiles(this);
    // Saved conversations (history.js), each paper's current "Ask this paper" one, and the Agent.
    this.history = new ConversationStore(this.app.vault.adapter, `${this.manifest.dir}/history`);
    this.paperChats = new PaperChats(this);
    if (this.isEnabled("paperChat")) await this.paperChats.load();
    this.agent = new AgentPanel(this);
    await this.ensureWorkspace();
  }

  // The library, the reader and the reference panel always; the Agent with its option.
  registerViews() {
    if (this.isEnabled("agent")) this.registerView(VIEW_TYPE_AGENT, (leaf) => new AssistantView(leaf, this));
    this.registerView(VIEW_TYPE_LITERATURE, (leaf) => new LiteratureLibraryView(leaf, this));
    this.registerView(VIEW_TYPE_PDF_READER, (leaf) => new PdfReaderView(leaf, this));
    this.registerView(VIEW_TYPE_REFERENCE_PANEL, (leaf) => new ReferencePanelView(leaf, this));
  }

  // The reference shown in the active tab: its PDF in the reader, its note or its full text.
  currentReference() {
    const view = this.app.workspace.getActiveViewOfType(PdfReaderView);
    if (view?.entry) return view.entry;
    const file = this.app.workspace.getActiveFile();
    if (!file) return null;
    const citekey = this.app.metadataCache.getFileCache(file)?.frontmatter?.citekey;
    return citekey ? this.references.entryByCitekey(citekey) : null;
  }

  setReferenceSelection(entries, { collectionPath = null, source = null } = {}) {
    const paths = entries.map((entry) => entry.file.path);
    const current = this.referenceSelection;
    if (current.collectionPath === collectionPath && current.paths.length === paths.length && current.paths.every((value, index) => value === paths[index])) return;
    this.referenceSelection = { paths, collectionPath, source };
    this.app.workspace.trigger("rca:selection");
  }

  selectedReferences() {
    const byPath = new Map(this.references.entries().map((entry) => [entry.file.path, entry]));
    return this.referenceSelection.paths.map((entryPath) => byPath.get(entryPath)).filter(Boolean);
  }

  followActiveLeaf(leaf) {
    const view = leaf?.view;
    if (!view || view instanceof ReferencePanelView) return;
    if (view instanceof LiteratureLibraryView) {
      view.publishSelection();
    } else if (view instanceof PdfReaderView) {
      if (view.entry) this.setReferenceSelection([view.entry], { source: "reader" });
    } else if (view instanceof MarkdownView && view.file) {
      const citekey = this.app.metadataCache.getFileCache(view.file)?.frontmatter?.citekey;
      const entry = citekey ? this.references.entryByCitekey(citekey) : null;
      if (entry) this.setReferenceSelection([entry], { source: "note" });
    }
  }

  // The reference panel in the right sidebar (created if needed). reveal: bring it to the front.
  async ensureReferencePanel({ reveal = false, tab = null } = {}) {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_REFERENCE_PANEL)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) return null;
      await leaf.setViewState({ type: VIEW_TYPE_REFERENCE_PANEL, active: false, state: tab ? { tab } : {} });
    }
    if (reveal) await workspace.revealLeaf(leaf);
    // A panel not shown since Obsidian started is a placeholder until it loads (Obsidian 1.7.2+).
    if (tab) {
      await leaf.loadIfDeferred?.();
      leaf.view.showTab?.(tab);
    }
    return leaf.view;
  }

  // Deletes conversations from the history (to the system trash) and closes them where they are open.
  async deleteConversations(ids) {
    for (const id of ids) {
      await this.history.trash(id);
      this.paperChats.forget(id);
    }
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_AGENT)) for (const id of ids) leaf.view.forgetConversation?.(id);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_REFERENCE_PANEL)) leaf.view.render?.();
  }

  // Renames a conversation, also where it is open, so the next answer saved keeps the name.
  async renameConversation(id, name) {
    const title = await this.history.rename(id, name);
    const open = [...this.app.workspace.getLeavesOfType(VIEW_TYPE_AGENT).map((leaf) => leaf.view.conversation), ...this.paperChats.chats.values()];
    for (const conversation of open) {
      if (conversation?.id !== id) continue;
      conversation.title = title;
      if (String(name || "").trim()) conversation.customTitle = title;
      else delete conversation.customTitle;
    }
    return title;
  }

  // The conversation open in the Agent view, if any.
  currentAgentConversationIds() {
    return new Set(this.app.workspace.getLeavesOfType(VIEW_TYPE_AGENT).map((leaf) => leaf.view.conversation?.id).filter(Boolean));
  }

  // A conversation from the history, reopened where it was held.
  async openConversation(id) {
    const conversation = await this.history.load(id);
    const module = conversation.kind === "paper" ? "paperChat" : "agent";
    if (!this.isEnabled(module)) throw new Error(`Turn on ${module === "paperChat" ? "Ask this paper" : "the Agent"} in the Read Cite + Agents settings to open this conversation.`);
    if (conversation.kind === "paper") {
      const entry = this.references.entryByCitekey(conversation.citekey);
      if (!entry) throw new Error(`The reference ${conversation.citekey} is no longer in the library.`);
      this.paperChats.set(entry.citekey, conversation);
      await this.paperChats.open(entry);
      return;
    }
    const view = await this.agent.open();
    await view?.showConversation?.(conversation);
  }

  // Uses the highlight colours from the settings everywhere: the reader, the reference panel and
  // the [!highlight|…] callouts in notes (through CSS variables on the body).
  applyAnnotationPalette(refresh = true) {
    setAnnotationPalette(this.settings.annotationColors);
    for (const doc of this.windowDocuments()) this.setPaletteVariables(doc);
    if (!refresh) return;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_PDF_READER)) {
      for (const page of leaf.view.pages || []) leaf.view.renderHighlights(page);
      leaf.view.updateMarkTools?.();
    }
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_REFERENCE_PANEL)) leaf.view.render?.();
  }

  // The documents of the main window and of every popout window (a reader or the library opened in
  // a window of its own): each has its own body, so each needs the colour variables.
  windowDocuments() {
    const docs = new Set([this.app.workspace.containerEl.ownerDocument]);
    this.app.workspace.iterateAllLeaves((leaf) => {
      const doc = leaf.view?.containerEl?.ownerDocument;
      if (doc) docs.add(doc);
    });
    return docs;
  }

  setPaletteVariables(doc) {
    for (const color of ANNOTATION_COLORS) {
      const rgb = [1, 3, 5].map((at) => parseInt(color.hex.slice(at, at + 2), 16)).join(", ");
      doc.body.setCssProps({ [`--rca-hl-${color.id}`]: rgb });
    }
  }

  onunload() {
    for (const doc of this.windowDocuments()) for (const color of ANNOTATION_COLORS) doc.body.style.removeProperty(`--rca-hl-${color.id}`);
    this.wordServer?.stop();
    this.connectorServer?.stop();
    // A conversion still running would otherwise keep its Python process going.
    this.fulltext?.stop();
    this.searchProfiles?.stop();
    window.clearTimeout(this.citationTimer);
  }

  // Citation links (citationLinks.js) again, a few seconds after the last change to the references
  // (added, renamed, removed, or a title, author, year or DOI edited): a paper can be cited by papers
  // already in the library even without a full text of its own. Local and quick: no AI.
  scheduleCitationLinks(delay = 5000) {
    if (!this.isEnabled("fulltext")) return;
    window.clearTimeout(this.citationTimer);
    this.citationTimer = window.setTimeout(() => {
      void updateCitationLinks(this).catch((error) => console.error("Read Cite + Agents: updating citation links failed", error));
    }, delay);
  }

  // Add a reference: the editor, the AI beside the form (`ai: true` starts typing in the AI's box,
  // otherwise in the form).
  // `onCreated(file)` runs after creating; without it the new note opens.
  newReference({ ai = false, collection = null, onCreated = null } = {}) {
    const created = onCreated || ((file) => void this.app.workspace.getLeaf("tab").openFile(file));
    new ItemEditorModal(this.app, {
      email: this.settings.contactEmail,
      ai: referenceAi(this),
      aiOpen: ai ? true : null,
      focusAi: ai,
      keep: this.titleKeepSet(),
      onLearn: (words) => this.learnKeepCapitalized(words),
      takenCitekeys: this.references.takenCitekeys(),
      onSubmit: async ({ data, abstract }) => {
        const file = await this.references.createItem(data, { abstract, collection });
        created(file);
      }
    }).open();
  }

  // The words title conversions keep capitalized (defaults plus the user's list).
  titleKeepSet() {
    return keepSet(this.settings.keepCapitalizedWords);
  }

  // Adds words the user switched back to capitalized while reviewing a title conversion.
  async learnKeepCapitalized(words) {
    const known = this.titleKeepSet();
    const fresh = Array.from(new Set(words.filter((word) => !known.has(word.toLowerCase()))));
    if (fresh.length === 0) return;
    this.settings.keepCapitalizedWords = [...(this.settings.keepCapitalizedWords || []), ...fresh];
    await this.saveSettings();
  }

  async saveSettings() {
    await this.saveData(this.settings);
    refreshModelPickers();
  }

  async ensureWorkspace() {
    const folders = [
      RCA_ROOT_FOLDER,
      REFERENCES_FOLDER,
      REFERENCE_ITEMS_FOLDER,
      REFERENCE_PDFS_FOLDER,
      REFERENCE_FULLTEXT_FOLDER
    ];
    let created = false;
    for (const folder of folders) {
      const stat = await this.app.vault.adapter.stat(folder);
      if (!stat) {
        await this.app.vault.createFolder(folder);
        created = true;
      } else if (stat.type !== "folder") {
        throw new Error(`${folder} already exists but is not a folder.`);
      }
    }
    if (created) new Notice(`Read Cite + Agents workspace is ready in ${RCA_ROOT_FOLDER}/.`);
  }

  // A literature library view can live in a main-area tab or its own window.
  async openLiteratureLibrary(inNewWindow) {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_LITERATURE)[0];
    if (existing && !inNewWindow) {
      this.app.workspace.revealLeaf(existing);
      return;
    }
    const leaf = this.app.workspace.getLeaf(inNewWindow ? "window" : "tab");
    await leaf.setViewState({ type: VIEW_TYPE_LITERATURE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  getLiteratureEntries() {
    return this.references.entries();
  }
};
