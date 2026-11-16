// Conversation history: every conversation (the assistant's Agent ones, and each paper's
// Ask conversations) is saved as it goes, one JSON file per conversation, in the plugin's own
// folder (.obsidian/plugins/rca/history/: not a note, not synced by git). Starting a new
// conversation leaves the old one in the history, where it can be reopened, renamed or deleted
// (deleted ones go to the system trash).
//
// A conversation: { id, kind: "assistant" | "paper", mode ("agent", assistant),
// scopeKey and scopeName (assistant, older conversations: the library they were asked in), citekey (paper), title,
// customTitle (a name the researcher gave it, kept over the first question), createdAt, updatedAt,
// messages }. Messages are stored as the views keep them, without what only matters while an
// answer is on its way.

const TRANSIENT = new Set(["pending", "working", "streamed"]);

export function newConversation(fields) {
  const now = new Date().toISOString();
  return { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, title: "", createdAt: now, updatedAt: now, messages: [], ...fields };
}

// The first question, on one line.
export function conversationTitle(messages) {
  const first = messages.find((message) => message.role === "user");
  const text = String(first?.content || "").replace(/^>.*$/gm, "").replace(/\s+/g, " ").trim();
  return text.length > 80 ? `${text.slice(0, 79)}…` : text || "(no question)";
}

// The first answer, on one line, for the history list.
export function conversationPreview(messages, max = 160) {
  const answer = messages.find((message) => message.role === "assistant" && !message.error);
  const text = String(answer?.content || "")
    .replace(/\[[^\]]*,\s*p\.\s*\d+[^\]]*\]/g, "")
    .replace(/[*_`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Which group of the history list a date falls in: Today, Yesterday, Previous 7 days, Previous 30
// days, then the month ("October 2026").
export function historyGroup(date, now = new Date()) {
  const day = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const when = new Date(date);
  if (Number.isNaN(when.getTime())) return "Earlier";
  const days = Math.round((day(now) - day(when)) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "Previous 7 days";
  if (days < 30) return "Previous 30 days";
  return when.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

// Messages as saved: finished ones only, without the fields of an answer in progress.
export function storableMessages(messages) {
  return messages
    .filter((message) => !message.pending && !message.working)
    .map((message) => Object.fromEntries(Object.entries(message).filter(([key]) => !TRANSIENT.has(key))));
}

export class ConversationStore {
  // adapter: the vault adapter (exists, mkdir, read, write, list, remove); dir: vault-relative.
  constructor(adapter, dir) {
    this.adapter = adapter;
    this.dir = dir;
  }

  pathOf(id) {
    if (!/^[a-z0-9-]+$/.test(String(id))) throw new Error("Invalid conversation id.");
    return `${this.dir}/${id}.json`;
  }

  // Saves the conversation (title and updatedAt refreshed). One with no finished message is not
  // saved, and removed if it was.
  async save(conversation) {
    const messages = storableMessages(conversation.messages);
    if (messages.length === 0) {
      await this.remove(conversation.id);
      return null;
    }
    if (!await this.adapter.exists(this.dir)) await this.adapter.mkdir(this.dir);
    const stored = { ...conversation, title: conversation.customTitle || conversationTitle(messages), updatedAt: new Date().toISOString(), messages };
    await this.adapter.write(this.pathOf(conversation.id), JSON.stringify(stored));
    return stored;
  }

  async load(id) {
    return JSON.parse(await this.adapter.read(this.pathOf(id)));
  }

  async remove(id) {
    const filePath = this.pathOf(id);
    if (await this.adapter.exists(filePath)) await this.adapter.remove(filePath);
  }

  // Deletes a conversation the researcher chose to delete: to the system trash, else Obsidian's
  // .trash folder, else for good.
  async trash(id) {
    const filePath = this.pathOf(id);
    if (!await this.adapter.exists(filePath)) return;
    if (this.adapter.trashSystem && await this.adapter.trashSystem(filePath)) return;
    if (this.adapter.trashLocal) {
      await this.adapter.trashLocal(filePath);
      return;
    }
    await this.adapter.remove(filePath);
  }

  // Gives the conversation a name ("" goes back to its first question). → the new title.
  async rename(id, name) {
    const conversation = await this.load(id);
    const customTitle = String(name || "").replace(/\s+/g, " ").trim();
    if (customTitle) conversation.customTitle = customTitle;
    else delete conversation.customTitle;
    conversation.title = customTitle || conversationTitle(conversation.messages);
    await this.adapter.write(this.pathOf(id), JSON.stringify(conversation));
    return conversation.title;
  }

  // Every conversation without its messages, newest first: [{ id, kind, mode, scopeKey,
  // scopeName, citekey, title, customTitle, createdAt, updatedAt, count, preview }]. Unreadable files are skipped.
  async list() {
    if (!await this.adapter.exists(this.dir)) return [];
    const { files } = await this.adapter.list(this.dir);
    const summaries = [];
    for (const filePath of files.filter((file) => file.endsWith(".json"))) {
      try {
        const { messages, ...rest } = JSON.parse(await this.adapter.read(filePath));
        summaries.push({ ...rest, count: messages.filter((message) => message.role === "user").length, preview: conversationPreview(messages) });
      } catch { /* not a conversation */ }
    }
    return summaries.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }
}
