import { newConversation } from "../history.js";

// "Ask this paper" (the Ask this paper module): each paper's current conversation, citekey →
// conversation, its latest one loaded from the history at start, and opening the reference panel's
// Ask tab on a paper.
export class PaperChats {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.chats = new Map();
  }

  // Each paper's latest conversation from the history.
  async load() {
    try {
      for (const summary of await this.plugin.history.list()) {
        if (summary.kind === "paper" && !this.chats.has(summary.citekey)) this.chats.set(summary.citekey, await this.plugin.history.load(summary.id));
      }
    } catch (error) {
      console.warn("[Read Cite + Agents] Could not read the conversation history", error);
    }
  }

  // The paper's current Ask conversation (a new one when it has none).
  conversation(citekey) {
    if (!this.chats.has(citekey)) this.chats.set(citekey, newConversation({ kind: "paper", citekey }));
    return this.chats.get(citekey);
  }

  // The reference panel's Ask tab on `entry`; `quote` starts the question with a passage.
  async open(entry, { quote = null, page = null } = {}) {
    if (!this.plugin.isEnabled("paperChat")) return;
    this.plugin.setReferenceSelection([entry], { source: "ask" });
    const panel = await this.plugin.ensureReferencePanel({ reveal: true, tab: "ask" });
    if (!panel) return;
    if (quote) panel.chat.insertQuote(entry, quote, page);
    panel.showTab("ask");
  }

  get(citekey) {
    return this.chats.get(citekey);
  }

  set(citekey, conversation) {
    this.chats.set(citekey, conversation);
  }

  delete(citekey) {
    this.chats.delete(citekey);
  }

  // After the conversation `id` was deleted from the history.
  forget(id) {
    for (const [citekey, conversation] of this.chats) if (conversation.id === id) this.chats.delete(citekey);
  }
}
