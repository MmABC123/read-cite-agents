import { ItemView, MarkdownRenderer, MarkdownView, Notice, setIcon, setTooltip } from "obsidian";
import { elapsed, showBusy } from "./busy.js";
import { VIEW_TYPE_AGENT } from "../constants.js";
import { hasProfile } from "../literature/searchProfile.js";
import { CITE_LINK, linkCitations } from "../agent/researchAgent.js";
import { buildPageIndex, findQuote } from "../literature/pdfSearch.js";

const PLAN_MARKS = { todo: "○", doing: "◐", done: "●", blocked: "✕" };
import { copyTextToClipboard } from "../util.js";
import { webSearchToggle } from "./webToggle.js";
import { modelPicker } from "./modelPicker.js";
import { HistoryModal } from "./historyModal.js";
import { renderUsageLine } from "./usageLine.js";
import { fulltextSetupLink } from "./fulltextSetup.js";
import { needsDocling } from "../pdf/docling.js";
import { newConversation } from "../history.js";
import { agentHistory, askLibrary } from "../agent/recall.js";
import { chatSettings, modelUsed } from "../ai/chatModel.js";
import { answerNumbers, makeReplyQuote, questionWithReplyQuote } from "../ai/replyQuote.js";
import { AnswerQuoter, renderReplyQuote, showAnswer } from "./replyQuote.js";

// The assistant is the Agent: it screens the whole library for the question, reads the candidate
// papers and answers from them (agent/recall.js askLibrary). Single-paper questions are the reference
// panel's Ask tab. The line under the header says what the Agent can read.

export class AssistantView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    // The current conversation (history.js), saved after every answer.
    this.conversation = null;
    // The part of an answer (or all of it) the next question follows up (ai/replyQuote.js).
    this.replyTo = null;
    this.quoter = new AnswerQuoter(this, (answer, text) => this.quoteAnswer(answer, text));
  }

  getViewType() {
    return VIEW_TYPE_AGENT;
  }

  getDisplayText() {
    return "Read Cite + Agents";
  }

  getIcon() {
    return "bot-message-square";
  }

  async onOpen() {
    await this.restoreConversations();
    this.render();
  }

  // The latest Agent conversation, so reopening Obsidian picks up where you left off.
  async restoreConversations() {
    try {
      const latest = (await this.plugin.history.list()).find((summary) => summary.kind === "assistant" && summary.mode === "agent");
      if (latest) this.conversation = await this.plugin.history.load(latest.id);
    } catch (error) {
      console.warn("[Read Cite + Agents] Could not read the conversation history", error);
    }
  }

  current() {
    if (!this.conversation) this.conversation = newConversation({ kind: "assistant", mode: "agent" });
    return this.conversation;
  }

  // A conversation from the history.
  async showConversation(conversation) {
    conversation.mode = "agent";
    this.conversation = conversation;
    this.replyTo = null;
    this.render();
  }

  // After a conversation was deleted from the history.
  forgetConversation(id) {
    if (this.conversation?.id === id) {
      this.conversation = null;
      this.replyTo = null;
    }
    this.render();
  }

  render() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("rca-view");

    const header = contentEl.createDiv({ cls: "rca-header" });
    const brand = header.createDiv({ cls: "rca-brand" });
    const brandIcon = brand.createSpan({ cls: "rca-brand-icon" });
    setIcon(brandIcon, "bot-message-square");
    brand.createEl("h3", { text: "Read Cite + Agents" });
    const headerActions = header.createDiv({ cls: "rca-header-actions" });
    const newChatButton = headerActions.createEl("button", { cls: "rca-icon-button" });
    setIcon(newChatButton, "square-pen");
    newChatButton.setAttribute("aria-label", "New conversation");
    newChatButton.setAttribute("title", "New conversation");
    newChatButton.onclick = () => this.startNewConversation();
    const historyButton = headerActions.createEl("button", { cls: "rca-icon-button" });
    setIcon(historyButton, "history");
    historyButton.setAttribute("aria-label", "Conversations");
    historyButton.setAttribute("title", "Conversations");
    historyButton.onclick = () => new HistoryModal(this.app, this.plugin).open();

    contentEl.createDiv({ cls: "rca-agent-meta", text: this.libraryLine() });

    this.outputEl = contentEl.createDiv({ cls: "rca-output" });
    this.renderMessages();

    const composer = contentEl.createDiv({ cls: "rca-composer" });
    this.renderReplyDraft(composer);
    this.inputEl = composer.createEl("textarea");
    this.inputEl.rows = 3;
    this.inputEl.placeholder = this.getPlaceholder();
    this.inputEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        void this.submit();
      }
    });

    const composerTools = composer.createDiv({ cls: "rca-composer-tools" });
    this.web = webSearchToggle(composerTools, this.plugin, "webSearchKnowledge");
    this.model = modelPicker(composerTools, this.plugin, "agentChatModel");
    // The send button turns into Stop while an answer is on its way.
    this.sendButton = composer.createEl("button", { cls: "rca-send-button" });
    this.sendButton.onclick = () => {
      if (this.isSubmitting) this.submitController?.abort();
      else void this.submit();
    };
    this.updateSendButton();
  }

  // The quoted answer above the input, until the question is sent (or the quote removed).
  renderReplyDraft(composer) {
    composer.querySelector(":scope > .rca-reply-quote")?.remove();
    composer.toggleClass("has-reply", Boolean(this.replyTo));
    if (!this.replyTo) return;
    const box = renderReplyQuote(composer, this.replyTo, {
      onJump: (answer) => showAnswer(this.outputEl, answer),
      onRemove: () => {
        this.replyTo = null;
        this.renderReplyDraft(composer);
        this.inputEl.placeholder = this.getPlaceholder();
        this.inputEl.focus();
      }
    });
    composer.prepend(box);
  }

  // Part of answer N (or all of it): quoted above the input for the next question.
  quoteAnswer(answer, text, { whole = false } = {}) {
    const reply = makeReplyQuote(answer, text, { whole });
    if (!reply || !this.inputEl) return;
    this.replyTo = reply;
    this.renderReplyDraft(this.inputEl.parentElement);
    this.inputEl.placeholder = this.getPlaceholder();
    this.inputEl.focus();
  }

  updateSendButton() {
    if (!this.sendButton) return;
    const stop = Boolean(this.isSubmitting);
    this.sendButton.empty();
    setIcon(this.sendButton, stop ? "square" : "arrow-up");
    this.sendButton.toggleClass("is-stop", stop);
    this.sendButton.setAttribute("aria-label", stop ? "Stop" : "Send message");
    this.sendButton.setAttribute("title", stop ? "Stop" : "Send message");
  }

  // The current conversation is already in the history; the next question starts a new one.
  startNewConversation() {
    if (this.isSubmitting) this.submitController?.abort();
    const hadMessages = this.current().messages.length > 0;
    this.conversation = null;
    this.replyTo = null;
    this.render();
    this.inputEl.focus();
    new Notice(`Started a new conversation.${hadMessages ? " The previous one is in the history." : ""}`);
  }

  // The question box, started (right-click a collection → "Ask this collection").
  startQuestion(text) {
    if (!this.inputEl) return;
    this.inputEl.value = text;
    this.inputEl.focus();
    this.inputEl.setSelectionRange(text.length, text.length);
  }

  // What the Agent can read, for the line under the header: "40 papers · 38 with full text · 5 AI search profiles".
  libraryLine() {
    const entries = this.plugin.references.entries();
    if (entries.length === 0) return "No references yet";
    const fulltext = entries.filter((entry) => entry.fulltext).length;
    const profiles = this.plugin.isEnabled("searchProfiles")
      ? entries.filter((entry) => hasProfile(this.app.metadataCache.getFileCache(entry.file)?.frontmatter)).length
      : 0;
    return [`${entries.length} papers`, `${fulltext} with full text`, profiles ? `${profiles} AI search profile${profiles === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
  }

  getPlaceholder() {
    if (this.replyTo) return this.replyTo.whole ? "Ask about this answer…" : "Ask about the quoted words…";
    return "Ask a research question; I'll search and read your documents. Name a collection to stay within it...";
  }

  renderMessages() {
    this.outputEl.empty();
    const scoped = this.current().messages;
    if (scoped.length === 0) {
      const empty = this.outputEl.createDiv({ cls: "rca-empty" });
      const emptyIcon = empty.createSpan({ cls: "rca-empty-icon" });
      setIcon(emptyIcon, "bot-message-square");
      empty.createDiv({ text: "The AI searches and reads your documents to answer" });
      if (needsDocling(this.plugin) && this.plugin.references.entries().some((entry) => entry.fulltextSource && !entry.fulltext)) {
        const limited = empty.createDiv({ cls: "rca-empty-setup" });
        limited.createDiv({ text: "For now it has only titles and abstracts, so it can't quote your papers." });
        fulltextSetupLink(limited, this.plugin, "Set up full text");
      }
      return;
    }
    const numbers = answerNumbers(scoped);
    scoped.forEach((message, index) => {
      const item = this.outputEl.createDiv({ cls: `rca-message ${message.role}` });
      // Finished answers can be quoted: selected words ("Ask about this"), or all of it (the reply button).
      const quotable = message.role === "assistant" && !message.working && !message.pending && !message.failed && !message.stopped;
      if (quotable) item.setAttribute("data-answer", String(numbers[index]));
      const messageHeader = item.createDiv({ cls: "rca-message-header" });
      messageHeader.createSpan({ text: message.role === "user" ? "You" : "Agent" });
      const copyButton = messageHeader.createEl("button", { cls: "rca-message-copy" });
      setIcon(copyButton, "copy");
      copyButton.setAttribute("aria-label", "Copy message");
      copyButton.setAttribute("title", "Copy message");
      copyButton.onclick = () => void copyTextToClipboard(message.content);
      if (message.mode === "agent" && message.role === "assistant" && message.memory && !message.working) {
        const saveButton = messageHeader.createEl("button", { cls: "rca-message-copy" });
        setIcon(saveButton, "file-down");
        saveButton.setAttribute("aria-label", "Save as a note: the question, the answer, the passages read and the steps");
        saveButton.setAttribute("title", "Save research notes");
        saveButton.onclick = () => void this.plugin.agent.saveResearchNote(message).catch((error) => new Notice(`Read Cite + Agents: ${error.message}`, 10000));
      }
      if (quotable) {
        const replyButton = messageHeader.createEl("button", { cls: "rca-message-copy" });
        setIcon(replyButton, "reply");
        replyButton.setAttribute("aria-label", "Reply to this answer");
        replyButton.setAttribute("title", "Reply to this answer");
        replyButton.onclick = () => this.quoteAnswer(numbers[index], message.content, { whole: true });
      }
      if (message.role === "user" && message.replyTo?.text) renderReplyQuote(item, message.replyTo, { onJump: (answer) => showAnswer(this.outputEl, answer) });
      const messageContent = item.createDiv({ cls: "rca-message-content" });
      this.renderMessageContent(messageContent, message);
      if (message.cited && message.cited.length > 0) this.renderCited(item, message);
      if (message.memory && (message.memory.plan.length || message.memory.findings.length || message.memory.questions.length)) this.renderMemory(item, message);
      if (message.steps && message.steps.length > 0) this.renderSteps(item, message);
      if (message.usage && message.usage.calls > 0) renderUsageLine(item, message.usage, message.model);
    });
    this.quoter.attach(this.outputEl);
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
  }

  renderMessageContent(container, message) {
    if (message.role !== "assistant") {
      container.addClass("is-plain");
      container.setText(message.content);
      return;
    }
    // At work: the ring, the current step and the time taken (ticked by submit).
    if (message.working || message.pending) {
      const line = container.createDiv({ cls: "rca-working" });
      showBusy(line, message.content);
      if (message.startedAt) line.createSpan({ cls: "rca-elapsed", attr: { "data-started": String(message.startedAt) }, text: ` · ${elapsed(message.startedAt)}` });
      return;
    }

    void this.renderAssistantMarkdown(container, message);
  }

  // Agent answers: the documents cited, each opening its reference note or note. Short labels (the
  // citekey, a note's name) that wrap; the authors, year and title show on hover.
  renderCited(item, message) {
    const list = item.createDiv({ cls: "rca-message-sources" });
    list.createDiv({ cls: "rca-message-sources-title", text: `Sources (${message.cited.length})` });
    const links = list.createDiv({ cls: "rca-source-links" });
    for (const source of message.cited) {
      const paper = source.kind === "paper";
      const label = paper ? source.id : source.path.split("/").pop().replace(/\.md$/i, "");
      const link = links.createEl("a", { cls: "internal-link rca-source-link", text: label, href: source.path });
      setTooltip(link, paper ? [source.byline, source.title].filter(Boolean).join(" · ") || source.id : source.path);
      link.onclick = (event) => {
        event.preventDefault();
        void this.app.workspace.openLinkText(source.path, "", event.metaKey || event.ctrlKey);
      };
    }
  }

  // Agent: its progress (the pipeline's stages as a plan) and the passages it has read as findings, open while it works.
  renderMemory(item, message) {
    const { plan, findings, questions } = message.memory;
    const details = item.createEl("details", { cls: "rca-retrieved-context" });
    if (message.working) details.open = true;
    const done = plan.filter((task) => task.status === "done").length;
    details.createEl("summary", { text: `Progress${plan.length ? ` · ${done}/${plan.length} stages` : ""} · ${findings.length} passage${findings.length === 1 ? "" : "s"} read${questions.length ? ` · ${questions.length} open` : ""}` });
    const body = details.createDiv({ cls: "rca-agent-memory" });
    if (plan.length) {
      const list = body.createDiv({ cls: "rca-agent-plan" });
      for (const task of plan) list.createDiv({ cls: `rca-agent-task is-${task.status}`, text: `${PLAN_MARKS[task.status]} ${task.task}` });
    }
    if (findings.length) {
      const sources = [...(message.cited || []), ...(message.memorySources || [])];
      const list = body.createDiv({ cls: "rca-agent-findings rca-message-content" });
      const markdown = findings.map((finding) => `- ${finding.text}`).join("\n");
      void MarkdownRenderer.renderMarkdown(linkCitations(markdown, sources.map((source) => source.id)), list, "", this).then(() => this.wireCitationLinks(list, sources));
    }
    if (questions.length) {
      const list = body.createDiv({ cls: "rca-agent-questions" });
      for (const question of questions) list.createDiv({ text: `? ${question.text}` });
    }
  }

  // Agent: what it searched and read, open while it works, collapsed under the answer.
  renderSteps(item, message) {
    const details = item.createEl("details", { cls: "rca-retrieved-context" });
    if (message.working) details.open = true;
    const tools = message.steps.filter((step) => !step.plan).length;
    details.createEl("summary", { text: `Research steps (${tools})` });
    const list = details.createDiv({ cls: "rca-agent-steps" });
    for (const step of message.steps) {
      const row = list.createDiv({ cls: `rca-agent-step${step.plan ? " is-plan" : ""}` });
      row.createSpan({ text: step.text });
      if (step.detail) row.createSpan({ cls: "rca-agent-step-detail", text: ` · ${step.detail}` });
    }
  }

  async renderAssistantMarkdown(container, message) {
    container.empty();
    if (message.mode === "agent" && message.cited) {
      // [citekey, p. N] and [note id] → links to the source (see wireCitationLinks).
      await MarkdownRenderer.renderMarkdown(linkCitations(message.content || "", message.cited.map((source) => source.id)), container, "", this);
      this.wireCitationLinks(container, message.cited);
      return;
    }
    await MarkdownRenderer.renderMarkdown(message.content || "", container, "", this);
  }

  // Links made by linkCitations: a paper opens its PDF at the page (its reference note without a
  // PDF), a note opens the note; Cmd/Ctrl-click opens it in a new tab. The citation's quote shows on
  // hover and is marked where it opens; a quote that isn't in the text it cites is marked here.
  wireCitationLinks(container, cited) {
    container.querySelectorAll(`a[href^="${CITE_LINK}"]`).forEach((link) => {
      link.addClass("rca-inline-citation");
      const params = new URL(link.getAttribute("href")).searchParams;
      const quote = params.get("q") || null;
      if (quote) {
        link.setAttribute("aria-label", `“${quote}”`);
        link.setAttribute("data-tooltip-position", "top");
      }
      link.onclick = (event) => {
        event.preventDefault();
        const source = cited.find((candidate) => candidate.id === params.get("id"));
        if (!source) return;
        const newLeaf = event.metaKey || event.ctrlKey;
        const entry = source.kind === "paper" ? this.plugin.references.entryByCitekey(source.id) : null;
        if (entry?.pdf) void this.plugin.references.openPdf(entry, { page: Number(params.get("page")) || null, quote, newLeaf });
        else void this.openNoteAtQuote(source.path, quote, newLeaf);
      };
      // The quote is checked against the text it cites, and marked when it isn't there.
      const source = cited.find((candidate) => candidate.id === params.get("id"));
      if (!quote || !source) return;
      const paper = source.kind === "paper";
      const file = paper ? this.plugin.references.entryByCitekey(source.id)?.fulltext : this.app.vault.getAbstractFileByPath(source.path);
      void this.plugin.quoteChecker.mark(link, params, file, { what: paper ? "the full text" : "the note" });
    });
  }

  // Opens a note with the quoted passage selected and scrolled into view (just opens it when the
  // quote isn't found).
  async openNoteAtQuote(path, quote, newLeaf) {
    await this.app.workspace.openLinkText(path, "", newLeaf);
    if (!quote) return;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view?.editor || view.file?.path !== path) return;
    const content = view.editor.getValue();
    const match = findQuote(buildPageIndex([{ str: content }]), quote);
    if (!match) return;
    const from = view.editor.offsetToPos(match.start.offset);
    const to = view.editor.offsetToPos(match.end.offset);
    view.editor.setSelection(from, to);
    view.editor.scrollIntoView({ from, to }, true);
  }

  async submit() {
    if (this.isSubmitting) return;
    const input = this.inputEl.value.trim();
    if (!input) return;
    this.isSubmitting = true;
    this.submitController = new AbortController();
    const signal = this.submitController.signal;
    this.updateSendButton();
    const conversation = this.current();
    const history = agentHistory(conversation.messages);
    const replyTo = this.replyTo;
    // The question as the Agent gets it: with the quoted answer, so screening and the answer follow it up.
    const question = questionWithReplyQuote(input, replyTo);
    this.inputEl.value = "";
    conversation.messages.push(replyTo ? { mode: "agent", role: "user", content: input, replyTo } : { mode: "agent", role: "user", content: input });
    this.replyTo = null;
    this.renderReplyDraft(this.inputEl.parentElement);
    this.inputEl.placeholder = this.getPlaceholder();
    const pending = { mode: "agent", role: "assistant", content: "Thinking…", pending: true, startedAt: Date.now() };
    conversation.messages.push(pending);
    this.renderMessages();
    const tick = window.setInterval(() => {
      for (const el of this.outputEl.querySelectorAll(".rca-elapsed")) el.setText(` · ${elapsed(Number(el.dataset.started))}`);
    }, 1000);

    try {
      const web = this.web?.isOn() ?? false;
      const settings = chatSettings(this.plugin.settings, this.model?.choice());
      pending.model = modelUsed(settings);
      // The steps show as they happen; the answer comes at the end.
      let timer = null;
      Object.assign(pending, { content: "Looking through the documents…", working: true, steps: [], question: input, replyTo });
      this.renderMessages();
      const response = await askLibrary(this.plugin, question, history, {
        web,
        settings,
        signal,
        onUsage: (usage) => {
          pending.usage = usage;
        },
        onStep: (steps, memory) => {
          pending.memory = memory;
          pending.steps = [...steps];
          pending.content = `Working: ${steps[steps.length - 1].text}…`;
          if (timer) return;
          timer = window.setTimeout(() => {
            timer = null;
            this.renderMessages();
          }, 150);
        }
      });
      window.clearTimeout(timer);
      Object.assign(pending, { working: false, content: response.answer, steps: response.steps, cited: response.cited, memorySources: response.memorySources, memory: response.memory, usage: response.usage });
    } catch (error) {
      if (error?.name === "AbortError") {
        // Stopped: the passages read so far stay in the progress panel, with the steps.
        const found = pending.memory?.findings?.length;
        pending.content = found ? "Stopped. The passages read so far are listed below." : "Stopped.";
        pending.stopped = true;
      } else {
        pending.content = `Error: ${error.message}`;
        pending.failed = true;
      }
      pending.working = false;
    } finally {
      window.clearInterval(tick);
      delete pending.pending;
      delete pending.startedAt;
      this.isSubmitting = false;
      this.submitController = null;
      this.updateSendButton();
      this.renderMessages();
      void this.plugin.history.save(conversation).catch((error) => console.warn("[Read Cite + Agents] Could not save the conversation", error));
    }
  }
}
