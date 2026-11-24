import { Notice } from "obsidian";
import { VIEW_TYPE_AGENT } from "../constants.js";
import { CHATS_FOLDER } from "../literature/paperChatPane.js";
import { renderResearchNote } from "../agent/researchAgent.js";

// The Agent module's sidebar (ui/assistantView.js): opening it, asking it about a collection, and
// saving an answer as a research note.
export class AgentPanel {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
  }

  // The sidebar (created in the right sidebar if needed) → its view.
  async open() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_AGENT);
    const leaf = leaves[0] || this.app.workspace.getRightLeaf(false);
    await leaf.setViewState({ type: VIEW_TYPE_AGENT, active: true });
    this.app.workspace.revealLeaf(leaf);
    return leaf.view;
  }

  // An Agent answer as a note in ReadCiteAgents/Chats: the question, the answer and its progress (passages read),
  // with citations linking to the PDF pages and notes, then the sources and the steps.
  async saveResearchNote(message) {
    const now = new Date();
    const text = renderResearchNote({
      question: message.question || "",
      answer: message.content,
      memory: message.memory,
      steps: message.steps || [],
      sources: [...(message.cited || []), ...(message.memorySources || [])],
      date: now
    });
    await this.plugin.references.ensureFolder(CHATS_FOLDER);
    const stamp = `${now.toISOString().slice(0, 10)} ${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}`;
    let notePath = `${CHATS_FOLDER}/Research ${stamp}.md`;
    for (let n = 2; this.app.vault.getAbstractFileByPath(notePath); n += 1) notePath = `${CHATS_FOLDER}/Research ${stamp} ${n}.md`;
    const file = await this.app.vault.create(notePath, text);
    new Notice(`Saved to ${file.path}`);
    await this.app.workspace.getLeaf("tab").openFile(file);
  }

  // Right-click a collection → "Ask this collection": the Agent, with the question started for it.
  async askCollection(collectionId) {
    const view = await this.open();
    const collectionPath = this.plugin.collections.pathOf(collectionId);
    if (view && typeof view.startQuestion === "function") view.startQuestion(`In the collection “${collectionPath}”: `);
  }
}
