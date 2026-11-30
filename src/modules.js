// The plugin's modules. The reference library (with the PDF reader) is the core and always on; the
// three modules here can be switched off in the settings, which hides their commands, buttons,
// menus and settings. Each module has a base feature or none, and options: features of their own
// that can be switched off inside it.
//
// The rest of the plugin asks about features (plugin.isEnabled("agent")), not modules. A feature is
// on when its module is on and its own switch isn't off. Switches live in settings.modules
// (id → false); module and feature ids share it, and they are the ids of the earlier, separate
// modules, so older settings keep their meaning. Switching takes effect when the plugin reloads: the
// plugin reads the features once at load (activeFeatures), so what it shows stays consistent.

export const MODULES = [
  {
    id: "fulltext",
    name: "Full text and search",
    description: "Converts PDFs and Word files to Markdown with Docling, for the AI to read and for search.",
    base: "fulltext",
    options: []
  },
  {
    id: "ai",
    name: "AI",
    description: "AI features that run on Claude Code (a command-line tool you install) or on your ChatGPT plan.",
    base: "ai",
    options: [
      { id: "paperChat", name: "Ask this paper", description: "The reference panel's Ask tab: questions about one paper, answered from its full text with page citations." },
      { id: "referenceAi", name: "Reference AI help", description: "The AI chat beside the reference editor: fills in a reference from what you tell it, looking things up on the web." },
      { id: "agent", name: "Agent", description: "The Read Cite + Agents sidebar: research questions over all your references." },
      { id: "searchProfiles", name: "AI search profiles", description: "Helps the Agent and AI chats find the right papers: for each paper, what it studies and how (design, samples, countries, measures, concepts), the questions it gives evidence on, the relations it tests, its main findings, a map of its sections, what it mentions in passing, the method issues it handles, and other and broader names for its concepts, kept in its reference note. Its findings are pointers for choosing what to read: the Agent answers from the papers themselves. You make one by hand from the reference panel's Files or the reference menu; it is made from the full text with the fast model (Settings → AI). Making one also tidies that full text without changing its words: headings get their levels (so a study's Method can be read on its own), and lost hyphens and page numbers are fixed." }
    ]
  },
  {
    id: "integrations",
    name: "Integrations",
    description: "Use the library from other apps.",
    base: null,
    options: [
      { id: "word", name: "Word citations", description: "The add-in for Word: insert citations and a bibliography from the library." },
      { id: "mcp", name: "Claude Desktop (MCP)", description: "Lets Claude Desktop read the library." },
      { id: "codex", name: "Codex (MCP)", description: "Lets Codex (the app, the command line and the IDE extension) read the library." }
    ]
  }
];

// Features of the core: always on.
const CORE_FEATURES = ["reader"];

// Every feature, and the module it belongs to.
const MODULE_OF = new Map();
for (const module of MODULES) {
  if (module.base) MODULE_OF.set(module.base, module);
  for (const option of module.options) MODULE_OF.set(option.id, module);
}
export const FEATURES = [...CORE_FEATURES, ...MODULE_OF.keys()];

export function moduleById(id) {
  return MODULES.find((module) => module.id === id) || null;
}

// Whether a module's switch is on.
export function isModuleOn(switches, id) {
  return Boolean(moduleById(id)) && (switches || {})[id] !== false;
}

// Whether a feature is on with these settings (unknown ids: off).
export function isFeatureOn(switches, id) {
  if (CORE_FEATURES.includes(id)) return true;
  const module = MODULE_OF.get(id);
  if (!module || !isModuleOn(switches, module.id)) return false;
  return module.base === id || (switches || {})[id] !== false;
}

// The ids of the features that are on.
export function activeFeatures(switches) {
  return new Set(FEATURES.filter((id) => isFeatureOn(switches, id)));
}

// The switches after switching a module or an option on or off.
export function switchModule(switches, id, on) {
  const next = { ...(switches || {}) };
  if (on) delete next[id];
  else next[id] = false;
  return next;
}
