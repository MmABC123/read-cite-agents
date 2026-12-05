import { Modal, Notice, setIcon } from "obsidian";
import { historyGroup } from "../history.js";
import { ConfirmModal, TextPromptModal } from "./prompts.js";
import { showBusy } from "./busy.js";

const KINDS = [
  { id: "all", label: "All" },
  { id: "assistant", label: "Agent" },
  { id: "paper", label: "Ask this paper" }
];

// Which saved conversations a search and a kind show. A search matches the title, the first
// answer, the paper's citekey and title, and the old library name.
export function filterConversations(summaries, { query = "", kind = "all", citekey = null, paperTitle = () => "" } = {}) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return summaries.filter((summary) => {
    if (kind !== "all" && summary.kind !== kind) return false;
    if (citekey && summary.citekey !== citekey) return false;
    const haystack = [summary.title, summary.preview, summary.citekey, summary.citekey ? paperTitle(summary.citekey) : "", summary.scopeName].join(" ").toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

// The conversation history (history.js): the Agent's conversations and each paper's Ask ones,
// grouped by when they were last used. A row opens its conversation where it was held; on hover
// it shows Rename and Delete, and its icon becomes a checkbox to select several and delete them
// together. Deleted conversations go to the system trash. Opened from a paper's Ask tab, it shows
// that paper's conversations (the chip clears that).
export class HistoryModal extends Modal {
  constructor(app, plugin, { citekey = null } = {}) {
    super(app);
    this.plugin = plugin;
    this.query = "";
    this.kind = citekey ? "paper" : "all";
    this.citekey = citekey;
    this.selected = new Set();
    this.active = 0;
    this.summaries = [];
  }

  async onOpen() {
    this.modalEl.addClass("rca-history-modal");
    const { contentEl } = this;
    contentEl.empty();

    const head = contentEl.createDiv({ cls: "rca-history-head" });
    head.createDiv({ cls: "rca-history-heading", text: "Conversations" });
    this.countEl = head.createDiv({ cls: "rca-history-count" });

    const toolbar = contentEl.createDiv({ cls: "rca-history-toolbar" });
    const searchBox = toolbar.createDiv({ cls: "rca-history-search" });
    setIcon(searchBox.createSpan({ cls: "rca-history-search-icon" }), "search");
    this.searchEl = searchBox.createEl("input", { type: "search", attr: { placeholder: "Search questions, answers and papers…", spellcheck: "false" } });
    this.searchEl.addEventListener("input", () => {
      this.query = this.searchEl.value;
      this.active = 0;
      this.renderList();
    });
    this.searchEl.addEventListener("keydown", (event) => this.onKey(event));
    this.filtersEl = toolbar.createDiv({ cls: "rca-history-filters" });

    // The keyboard's row is highlighted only after ↑↓, so it doesn't compete with the mouse's.
    this.listEl = contentEl.createDiv({ cls: "rca-history-list" });
    this.listEl.addEventListener("mousemove", () => this.listEl.removeClass("is-keyboard"));
    this.footEl = contentEl.createDiv({ cls: "rca-history-foot" });

    showBusy(this.listEl.createDiv({ cls: "rca-history-empty" }), "Loading…");
    try {
      this.summaries = await this.plugin.history.list();
    } catch (error) {
      new Notice(`Read Cite + Agents: could not read the history (${error.message}).`);
    }
    this.current = this.plugin.currentAgentConversationIds?.() || new Set();
    this.renderList();
    this.searchEl.focus();
  }

  paperTitle(citekey) {
    return this.plugin.references?.entryByCitekey?.(citekey)?.title || "";
  }

  shown() {
    return filterConversations(this.summaries, { query: this.query, kind: this.kind, citekey: this.citekey, paperTitle: (citekey) => this.paperTitle(citekey) });
  }

  renderFilters() {
    this.filtersEl.empty();
    if (this.citekey) {
      const chip = this.filtersEl.createEl("button", { cls: "rca-history-filter is-active rca-history-paper-filter", attr: { "aria-label": "Show all conversations" } });
      chip.createSpan({ text: this.paperTitle(this.citekey) || this.citekey });
      setIcon(chip.createSpan({ cls: "rca-history-filter-clear" }), "x");
      chip.onclick = () => {
        this.citekey = null;
        this.kind = "all";
        this.renderList();
      };
      return;
    }
    for (const { id, label } of KINDS) {
      const count = id === "all" ? this.summaries.length : this.summaries.filter((summary) => summary.kind === id).length;
      const button = this.filtersEl.createEl("button", { cls: `rca-history-filter${this.kind === id ? " is-active" : ""}` });
      button.createSpan({ text: label });
      button.createSpan({ cls: "rca-history-filter-count", text: String(count) });
      button.onclick = () => {
        this.kind = id;
        this.active = 0;
        this.renderList();
        this.searchEl.focus();
      };
    }
  }

  renderList() {
    this.renderFilters();
    const total = this.summaries.length;
    const shown = this.shown();
    this.countEl.setText(!total ? "" : shown.length === total ? `${total} saved` : `${shown.length} of ${total}`);
    this.listEl.empty();
    this.listEl.toggleClass("is-selecting", this.selected.size > 0);
    this.rows = [];
    // Selected conversations hidden by the search stay selected, but only the shown ones count.
    for (const id of this.selected) if (!this.summaries.some((summary) => summary.id === id)) this.selected.delete(id);
    if (shown.length === 0) {
      const empty = this.listEl.createDiv({ cls: "rca-history-empty" });
      setIcon(empty.createDiv({ cls: "rca-history-empty-icon" }), total ? "search-x" : "messages-square");
      empty.createDiv({ text: total ? "No conversation matches." : "No conversations yet." });
      if (!total) empty.createDiv({ cls: "rca-history-empty-hint", text: "Agent and Ask this paper conversations are saved here as you ask." });
      this.renderFoot(shown);
      return;
    }
    this.active = Math.min(this.active, shown.length - 1);
    let group = null;
    shown.forEach((summary, index) => {
      const label = historyGroup(summary.updatedAt);
      if (label !== group) {
        group = label;
        this.listEl.createDiv({ cls: "rca-history-group", text: label });
      }
      this.renderRow(summary, index);
    });
    this.renderFoot(shown);
  }

  renderRow(summary, index) {
    const selected = this.selected.has(summary.id);
    const row = this.listEl.createDiv({ cls: `rca-history-row${selected ? " is-selected" : ""}${index === this.active ? " is-active" : ""}` });
    this.rows.push(row);
    const paper = summary.kind === "paper";

    // The kind's icon; on hover (or once anything is selected) a checkbox in its place.
    const mark = row.createDiv({ cls: "rca-history-mark", attr: { role: "checkbox", "aria-checked": String(selected), "aria-label": selected ? "Deselect" : "Select" } });
    setIcon(mark.createSpan({ cls: "rca-history-kind" }), paper ? "sparkles" : "bot-message-square");
    const box = mark.createSpan({ cls: "rca-history-check" });
    setIcon(box, selected ? "square-check" : "square");
    mark.onclick = (event) => {
      event.stopPropagation();
      this.toggleSelected(summary.id);
    };

    const text = row.createDiv({ cls: "rca-history-text" });
    const titleLine = text.createDiv({ cls: "rca-history-title-line" });
    titleLine.createSpan({ cls: "rca-history-title", text: summary.title });
    if (this.current.has(summary.id)) titleLine.createSpan({ cls: "rca-history-badge", text: "Current" });
    if (summary.preview) text.createDiv({ cls: "rca-history-preview", text: summary.preview });
    const meta = text.createDiv({ cls: "rca-history-meta" });
    const where = paper ? this.paperTitle(summary.citekey) || summary.citekey : "Agent";
    // The paper's name, unless the list shows only that paper's conversations.
    if (!this.citekey) meta.createSpan({ cls: "rca-history-where", text: where, attr: paper ? { title: summary.citekey } : {} });
    meta.createSpan({ text: `${summary.count} ${summary.count === 1 ? "question" : "questions"}` });
    meta.createSpan({ text: formatWhen(summary.updatedAt) });

    const tools = row.createDiv({ cls: "rca-history-tools" });
    const tool = (icon, label, run, cls = "") => {
      const button = tools.createEl("button", { cls: `clickable-icon rca-history-tool ${cls}`.trim(), attr: { "aria-label": label } });
      setIcon(button, icon);
      button.onclick = (event) => {
        event.stopPropagation();
        void run();
      };
      return button;
    };
    tool("pencil", "Rename", () => this.rename(summary));
    tool("trash-2", "Delete", () => this.confirmDelete(summary, tools), "is-danger");

    row.onclick = (event) => {
      if (this.selected.size) this.toggleSelected(summary.id);
      else if (event.metaKey || event.ctrlKey || event.shiftKey) this.toggleSelected(summary.id);
      else this.openSummary(summary);
    };
  }

  // Delete asks once in the row: the bin becomes a red "Delete" (and Cancel) for a few seconds.
  confirmDelete(summary, tools) {
    tools.addClass("is-confirming");
    tools.empty();
    const cancel = tools.createEl("button", { cls: "rca-history-confirm-cancel", text: "Cancel" });
    const confirm = tools.createEl("button", { cls: "mod-warning rca-history-confirm", text: "Delete" });
    window.clearTimeout(this.resetTimer);
    const reset = this.resetTimer = window.setTimeout(() => this.renderList(), 4000);
    cancel.onclick = (event) => {
      event.stopPropagation();
      window.clearTimeout(reset);
      this.renderList();
    };
    confirm.onclick = async (event) => {
      event.stopPropagation();
      window.clearTimeout(reset);
      await this.remove([summary.id]);
    };
    confirm.focus();
  }

  renderFoot(shown) {
    this.footEl.empty();
    const chosen = shown.filter((summary) => this.selected.has(summary.id));
    this.footEl.toggleClass("is-selecting", chosen.length > 0);
    if (chosen.length === 0) {
      this.footEl.createSpan({ cls: "rca-history-foot-hint", text: shown.length ? "↑↓ move · ↵ open · click an icon or ⌘-click to select several" : "" });
      return;
    }
    this.footEl.createSpan({ cls: "rca-history-foot-count", text: `${chosen.length} selected` });
    const all = this.footEl.createEl("button", { cls: "rca-history-foot-link", text: chosen.length === shown.length ? "Clear" : `Select all ${shown.length}` });
    all.onclick = () => {
      if (chosen.length === shown.length) this.selected.clear();
      else for (const summary of shown) this.selected.add(summary.id);
      this.renderList();
    };
    if (chosen.length < shown.length) {
      const clear = this.footEl.createEl("button", { cls: "rca-history-foot-link", text: "Clear" });
      clear.onclick = () => {
        this.selected.clear();
        this.renderList();
      };
    }
    const remove = this.footEl.createEl("button", { cls: "mod-warning rca-history-foot-delete" });
    setIcon(remove.createSpan(), "trash-2");
    remove.createSpan({ text: `Delete ${chosen.length}` });
    remove.onclick = async () => {
      const ok = await new ConfirmModal(this.app, {
        title: `Delete ${chosen.length} conversation${chosen.length === 1 ? "" : "s"}?`,
        message: "They go to the system trash, where you can still get them back.",
        confirmText: "Delete",
        warning: true
      }).openAndWait();
      if (ok) await this.remove(chosen.map((summary) => summary.id));
    };
  }

  toggleSelected(id) {
    if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
    this.renderList();
  }

  // Deletes, then reads the history again, so the list shows what is really left.
  async remove(ids) {
    try {
      await this.plugin.deleteConversations(ids);
      new Notice(ids.length === 1 ? "Conversation moved to the trash." : `${ids.length} conversations moved to the trash.`);
    } catch (error) {
      new Notice(`Read Cite + Agents: could not delete (${error.message}).`);
    }
    try {
      this.summaries = await this.plugin.history.list();
    } catch {
      const gone = new Set(ids);
      this.summaries = this.summaries.filter((summary) => !gone.has(summary.id));
    }
    for (const id of ids) this.selected.delete(id);
    this.current = this.plugin.currentAgentConversationIds?.() || new Set();
    this.renderList();
    this.searchEl.focus();
  }

  async rename(summary) {
    const name = await new TextPromptModal(this.app, {
      title: "Rename conversation",
      placeholder: "Leave empty to use the first question",
      value: summary.customTitle || summary.title,
      confirmText: "Rename"
    }).openAndWait();
    if (name === null) return;
    try {
      const title = await this.plugin.renameConversation(summary.id, name);
      summary.title = title;
      if (name.trim()) summary.customTitle = title;
      else delete summary.customTitle;
    } catch (error) {
      new Notice(`Read Cite + Agents: could not rename (${error.message}).`);
    }
    this.renderList();
    this.searchEl.focus();
  }

  openSummary(summary) {
    this.close();
    void this.plugin.openConversation(summary.id).catch((error) => new Notice(`Read Cite + Agents: ${error.message}`, 8000));
  }

  // From the search box: ↑↓ move through the list, ↵ opens.
  onKey(event) {
    const shown = this.shown();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!shown.length) return;
      const keyboard = this.listEl.hasClass("is-keyboard");
      if (keyboard) this.active = (this.active + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      this.listEl.addClass("is-keyboard");
      this.rows.forEach((row, index) => row.toggleClass("is-active", index === this.active));
      this.rows[this.active]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && !event.isComposing && shown[this.active]) {
      event.preventDefault();
      this.openSummary(shown[this.active]);
    }
  }

  onClose() {
    window.clearTimeout(this.resetTimer);
    this.contentEl.empty();
  }
}

// "14:05" today, "Mon 14:05" this week, "Oct 3" this year, "Oct 3, 2025" before.
export function formatWhen(value, now = new Date()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const days = (new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(date.getFullYear(), date.getMonth(), date.getDate())) / 86400000;
  if (days <= 0) return time;
  if (days < 7) return `${date.toLocaleDateString("en-US", { weekday: "short" })} ${time}`;
  if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
