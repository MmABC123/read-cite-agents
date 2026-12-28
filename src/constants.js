
export const DEFAULT_SETTINGS = {
  // Feature modules switched off (modules.js): id → false. Missing: on.
  modules: {},
  // Which viewer opens reference PDFs: "reader" (Read Cite + Agents) or "obsidian".
  pdfViewer: "reader",
  // What the library's search box looks through: "all" (details, abstracts, full texts) or
  // "citation" (the details only: authors, year, journal, title…).
  librarySearchScope: "all",
  // The AI for chat, paper Q&A and structured tasks (see src/ai/providers.js): ChatGPT (the user's
  // ChatGPT plan, after Continue with ChatGPT) by default, an API key for OpenAI or OpenRouter,
  // Claude Code or Codex.
  aiProvider: "chatgpt",
  claudeCliPath: "claude",
  // Two tiers (providers.js providerConfig): the main model for what needs judgement, the fast one
  // for extraction from one full text at a time. Empty: the provider's defaults.
  claudeModel: "sonnet",
  claudeEffort: "medium",
  claudeFastModel: "haiku",
  claudeFastEffort: "medium",
  // Codex (providers.js): the CLI and its models, empty for the defaults.
  codexCliPath: "codex",
  codexModel: "",
  codexEffort: "medium",
  codexFastModel: "",
  codexFastEffort: "medium",
  // ChatGPT (chatgpt.js): its models, empty for the defaults. The sign-in itself is in the keychain.
  chatgptModel: "",
  chatgptEffort: "medium",
  chatgptFastModel: "",
  chatgptFastEffort: "medium",
  // The OpenAI API and OpenRouter (chatgpt.js ApiKeyAccount): their models, empty for the defaults.
  // The keys themselves are in the keychain.
  openaiModel: "",
  openaiEffort: "medium",
  openaiFastModel: "",
  openaiFastEffort: "medium",
  openrouterModel: "",
  openrouterEffort: "medium",
  openrouterFastModel: "",
  openrouterFastEffort: "medium",
  // Whether the one-time "You're using your ChatGPT plan" notice was shown.
  chatgptWelcomed: false,
  // The browser extension's pairing code (connector/server.js); its server runs only once there is one.
  connectorToken: "",
  // Web-search switches of the three chats and of "New citation style with AI" (the reference
  // editor's AI looks things up by default, and the style AI reads a journal's guidelines).
  webSearchReference: true,
  webSearchKnowledge: false,
  webSearchPaperChat: false,
  webSearchStyle: true,
  // The model of each chat (ai/chatModel.js): null for the main model, or { provider, model, effort },
  // which counts while that provider is the one above.
  // The ones chosen lately, for the menu.
  agentChatModel: null,
  paperChatModel: null,
  recentChatModels: [],
  doclingPythonPath: "",
  // Where Docling downloads its models from (HF_ENDPOINT), such as a mirror; empty: Hugging Face.
  doclingModelEndpoint: "",
  // The last Docling seen here that is newer than the checked version (pdf/doclingHelp.js); empty:
  // none. Full texts that don't say which Docling made them may then have numbers run together.
  doclingNewer: "",
  pdfExtractImages: false,
  // Formulas become LaTeX in converted full texts. Papers
  // without formulas convert as fast as before; without it Docling drops formulas entirely.
  recognizeFormulas: true,
  showSubcollectionItems: true,
  // The PDF reader's pen: what a colour in the selection bar makes, remembered between sessions.
  readerPenStyle: "highlight",
  readerPenColor: "yellow",
  // Custom colours for the four highlight slots: { yellow: "#rrggbb", … }; missing = default.
  annotationColors: {},
  libraryHiddenColumns: [],
  libraryCollectionsCollapsed: false,
  contactEmail: "",
  // When journal articles without an issue were last looked up (literature/issueCheck.js):
  // citekey → time, 0 for ones just imported from a file.
  issueChecks: {},
  // Words title conversions keep capitalized, on top of titleCase.js DEFAULT_KEEP_CAPITALIZED.
  keepCapitalizedWords: [],
  // SHA-256 fingerprint of the Word certificate the user last trusted, so startup can tell them when
  // it needs trusting again. Empty until they trust one.
  wordCertificateFingerprint: ""
};

export const VIEW_TYPE_AGENT = "rca-assistant-view";

export const VIEW_TYPE_LITERATURE = "rca-literature-library";
export const VIEW_TYPE_PDF_READER = "rca-pdf-reader";
// The reference panel in the right sidebar, with the selected reference's tabs (Ask among them).
export const VIEW_TYPE_REFERENCE_PANEL = "rca-reference-panel";

// Word add-in backend, next to Zotero's 23119. Word only loads add-ins over HTTPS, so the server
// uses the localhost certificate from word/certificate.js.
export const CITATION_SERVER_PORT = 23121;
// The browser extension's server (connector/server.js), on 127.0.0.1 only.
export const CONNECTOR_PORT = 23122;
// Where the Claude Desktop extension (rca.mcpb) is, and the browser extension as a zip.
export const RELEASES_URL = "https://github.com/MmABC123/read-cite-agents/releases/latest";
// The Word guide's steps for installing the add-in.
export const WORD_GUIDE_URL = "https://github.com/MmABC123/read-cite-agents/blob/main/docs/word.md#install-the-add-in";
// The browser extension's guide.
export const BROWSER_GUIDE_URL = "https://github.com/MmABC123/read-cite-agents/blob/main/docs/browser.md#set-it-up";

// Read Cite + Agents keeps everything it manages under one vault folder:
//   References/ the reference library: Items/ (one note per reference, the hub for its PDF,
//               full text and annotations), PDFs/ (<citekey>.pdf), Fulltext/ (converted PDFs),
//               collections.json (collection tree)
export const RCA_ROOT_FOLDER = "ReadCiteAgents";
export const REFERENCES_FOLDER = `${RCA_ROOT_FOLDER}/References`;
export const REFERENCE_ITEMS_FOLDER = `${REFERENCES_FOLDER}/Items`;
export const REFERENCE_FULLTEXT_FOLDER = `${REFERENCES_FOLDER}/Fulltext`;
export const REFERENCE_PDFS_FOLDER = `${REFERENCES_FOLDER}/PDFs`;
export const REFERENCE_ATTACHMENTS_FOLDER = `${REFERENCES_FOLDER}/Attachments`;
export const COLLECTIONS_PATH = `${REFERENCES_FOLDER}/collections.json`;
// The Docling converter (converter.py, carried in main.js) as written to the plugin folder.
export const CONVERTER_SCRIPT_FILENAME = "converter.bundled.py";

// Settings of removed features, dropped from the saved settings on load (main.js loadSettings):
// Semantic search's embeddings, index and knowledge libraries, renaming PDFs by AI, and the AI's
// context window (now assumed in ai/usage.js when the AI doesn't report it).
export const OBSOLETE_SETTINGS = [
  "pdfAutoRenameEnabled",
  "embeddingProvider", "embeddingModel", "embeddingEndpoint", "embeddingApiKey", "ollamaEmbeddingModel",
  "ollamaEmbeddingEndpoint", "embeddingDimensions", "chunkSize", "chunkOverlap", "contextExpansion", "topK",
  "hybridSearchEnabled", "rerankEnabled", "rerankPoolSize", "registeredLibraries", "collectionLibraries",
  "temporaryLibraries", "aiContextWindow"
];
