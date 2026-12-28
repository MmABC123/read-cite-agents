// The plugin's modules. The reference library (with the PDF reader) is the core and always on; the
// three modules here can be switched off in the settings, which hides their commands, buttons,
// menus and settings. Each module has a base feature or none, `parts`: features that are on exactly
// when the module is (AI is one switch for all its features), and `options`: features with a switch
// of their own (the integrations).
//
// The rest of the plugin asks about features (plugin.isEnabled("agent")), not modules. A feature is
// on when its module is on and, for an option, its own switch isn't off. Switches live in settings.modules
// (id → false); module and feature ids share it, and they are the ids of the earlier, separate
// modules, so older settings keep their meaning. Switching takes effect when the plugin reloads: the
// plugin reads the features once at load (activeFeatures), so what it shows stays consistent.

export const MODULES = [
  {
    id: "fulltext",
    name: "Full text",
    description: "Turns PDFs and Word files into text, so that search and the AI can read whole papers.",
    base: "fulltext",
    options: []
  },
  {
    id: "ai",
    name: "AI",
    description: "The Agent, Ask this paper, Reference AI help, AI search profiles and new citation styles, on your ChatGPT plan, an OpenAI or OpenRouter API key, Claude Code or Codex.",
    base: "ai",
    // Reads the full texts: with Full text off, only those already converted.
    usesFulltext: true,
    parts: ["paperChat", "referenceAi", "agent", "searchProfiles"],
    options: []
  },
  {
    id: "integrations",
    name: "Integrations",
    description: "Use the library from other apps.",
    base: null,
    options: [
      { id: "word", name: "Word citations", description: "Insert citations and a bibliography in Word." },
      { id: "browser", name: "Browser extension", description: "Save the paper you're reading in Chrome or Edge, with its PDF." },
      { id: "codex", name: "AI apps (MCP)", description: "Lets Claude Desktop, Codex, Gemini and other apps on this computer read your library." }
    ]
  }
];

// A new install starts with the library, Full text and AI: what connects other apps is switched on
// when it is wanted (each needs setting up there too). Earlier installs keep what they had.
export const NEW_INSTALL_SWITCHES = { word: false, browser: false, codex: false };

// Features of the core: always on.
const CORE_FEATURES = ["reader"];

// Every feature, and the module it belongs to.
const MODULE_OF = new Map();
for (const module of MODULES) {
  if (module.base) MODULE_OF.set(module.base, module);
  for (const part of module.parts || []) MODULE_OF.set(part, module);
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
  return module.base === id || (module.parts || []).includes(id) || (switches || {})[id] !== false;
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

// The switches after switching one feature on or off, as the settings list them: a module with a
// base feature is that feature's switch (and its parts'); the options of a module without one (Integrations) are
// switched on their own, so switching one on in a switched-off module switches the module on and
// keeps its other options off.
export function switchFeature(switches, id, on) {
  const module = MODULE_OF.get(id);
  if (!on || !module || module.base || isModuleOn(switches, module.id)) return switchModule(switches, id, on);
  let next = switchModule(switches, module.id, true);
  for (const option of module.options) next = switchModule(next, option.id, option.id === id);
  return next;
}

// Saved switches that no longer mean anything: those of features that are now parts of a module
// (the AI features had switches of their own) and of removed features. → the switches without them.
export function cleanSwitches(switches) {
  const known = new Set([...MODULES.map((module) => module.id), ...MODULES.flatMap((module) => module.options.map((option) => option.id))]);
  return Object.fromEntries(Object.entries(switches || {}).filter(([id]) => known.has(id)));
}
