// Minimal stand-in for the "obsidian" module so src/ can be imported under Node.
export class Plugin {}
export class PluginSettingTab {}
// Every builder method returns the setting; the component callbacks get a component that does
// the same, so the settings sections can be rendered (and only that) under Node.
const chain = () => new Proxy(function () {}, {
  get: (target, key) => (key === "then" ? undefined : key === "inputEl" ? { setAttribute() {} } : () => chain()),
  apply: () => chain()
});
// A heading (setName(…).setHeading()) is recorded in the container's `texts`, when it has one, as
// the settings tests' containers do.
export class Setting {
  constructor(containerEl) {
    let name = "";
    const setting = new Proxy(this, {
      // descEl: the container itself, so text added to a description is recorded with the rest.
      get: (target, key) => (key === "then" ? undefined : key === "descEl" ? containerEl : (...args) => {
        if (key === "setName") name = String(args[0] ?? "");
        if (key === "setHeading" && Array.isArray(containerEl?.texts)) containerEl.texts.push(name);
        for (const arg of args) if (typeof arg === "function") arg(chain());
        return setting;
      })
    });
    return setting;
  }
}
export class MarkdownView {}
export class TFolder {}
export class TFile {}
export class Menu {}
export class MenuItem {}
export class Scope {
  register() {}
}
export class ItemView {
  constructor(leaf) {
    this.leaf = leaf;
  }
  registerEvent() {}
  getState() {
    return {};
  }
  async setState() {}
}
export class Modal {
  constructor(app) {
    this.app = app;
  }
  open() {}
  close() {}
  setTitle() {}
}
export class SuggestModal extends Modal {
  setPlaceholder() {}
}
export class FuzzySuggestModal extends SuggestModal {}
export class Notice {
  constructor(message) {
    Notice.messages.push(message);
  }
  setMessage() {}
  hide() {}
}
Notice.messages = [];
export const MarkdownRenderer = { renderMarkdown: async () => {} };
export function debounce(fn) {
  return fn;
}
export function setIcon() {}
export function setTooltip() {}
export function addIcon() {}
export async function loadPdfJs() {
  throw new Error("PDF.js is not available in tests.");
}
export async function requestUrl() {
  throw new Error("Network requests are not available in tests; pass a fake request function.");
}
export const Platform = { isMacOS: true, isDesktop: true, isMobile: false };
// Matches when the query's letters appear in order in the text, like Obsidian's fuzzy search.
export function prepareFuzzySearch(query) {
  const letters = String(query).toLowerCase().replace(/\s+/g, "");
  return (text) => {
    let at = 0;
    for (const letter of String(text).toLowerCase()) if (letter === letters[at]) at += 1;
    return at === letters.length ? { score: 0, matches: [] } : null;
  };
}
