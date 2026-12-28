import { MarkdownRenderer, Notice, setIcon } from "obsidian";
import { RCA_ROOT_FOLDER } from "../constants.js";
import { runAiCli } from "../ai/cli.js";
import { usageMeter } from "../ai/usage.js";
import { renderUsageLine } from "../ui/usageLine.js";
import { parseAnnotations } from "./annotations.js";
import { ABSTRACT_HEADING, MY_NOTES_HEADING, readSection } from "./itemNote.js";
import { webSearchToggle } from "../ui/webToggle.js";
import { modelPicker } from "../ui/modelPicker.js";
import { fulltextSetupLink } from "../ui/fulltextSetup.js";
import { needsDocling } from "../pdf/docling.js";
import { chatSettings, modelUsed } from "../ai/chatModel.js";
import { HistoryModal } from "../ui/historyModal.js";
import { buildPaperPrompt, linkPageCitations, quotedQuestion, renderChatNote, splitQuotedQuestion } from "./paperChat.js";
import { fileStamp } from "../format.js";
import { answerNumbers, makeReplyQuote, numberAnswers } from "../ai/replyQuote.js";
import { AnswerQuoter, renderReplyQuote, showAnswer } from "../ui/replyQuote.js";

export const CHATS_FOLDER = `${RCA_ROOT_FOLDER}/Chats`;
const PAGE_LINK = "obsidian://rca-pdf";

// "Ask this paper", the reference panel's Ask tab: questions about one reference (see paperChat.js
// for what the model is given). Conversations are kept per paper for the session
// (plugin.paperChats) and can be saved as notes. `view` owns rendered Markdown.
export class PaperChatPane {
  constructor(view, plugin) {
    this.view = view;
    this.plugin = plugin;
    this.app = plugin.app;
    this.entry = null;
    this.container = null;
    this.drafts = new Map();
    this.quotes = new Map(); // citekey → { text, page }: the passage the next question is about
    this.replies = new Map(); // citekey → { answer, text, whole }: the part of an answer it follows up
    this.quoter = new AnswerQuoter(view, (answer, text) => this.entry && this.quoteAnswer(this.entry, answer, text));
    this.running = new Map(); // citekey → AbortController
  }

  // The paper's current conversation's messages (main.js paperConversation; saved in the history).
  messages(citekey) {
    return this.plugin.paperChats.conversation(citekey).messages;
  }

  render(container, entry) {
    this.container = container;
    this.entry = entry;
    container.empty();
    container.addClass("rca-paper-chat");

    // What the answers draw on, as a chip (the full sentence is its tooltip), then the tools.
    const basis = container.createDiv({ cls: "rca-paper-chat-basis" });
    const chip = (icon, text, tooltip, cls = "") => {
      const el = basis.createSpan({ cls: `rca-panel-chip ${cls}`.trim(), attr: { "aria-label": tooltip } });
      setIcon(el.createSpan({ cls: "rca-panel-chip-icon" }), icon);
      el.createSpan({ text });
    };
    if (entry.fulltext) {
      if (entry.fulltextFrom === "word") chip("circle-check", "Full text · no pages", "Answers from the full text (from the Word file, so without page references).", "is-good");
      else chip("circle-check", "Full text", "Answers from the full text, with page references.", "is-good");
    } else {
      basis.addClass("is-limited");
      chip("circle-alert", "Abstract only", "Only the abstract is available, so answers are limited.", "is-limited");
      if (entry.fulltextSource && needsDocling(this.plugin)) fulltextSetupLink(basis, this.plugin, "Set up full text to ask about the whole paper");
      else if (entry.fulltextSource && this.plugin.isEnabled("fulltext")) {
        const convert = basis.createEl("a", { text: `Convert the ${entry.pdf ? "PDF" : "Word file"} to Markdown` });
        convert.onclick = () => this.plugin.fulltext.enqueue([entry]);
      }
    }
    const tools = basis.createSpan({ cls: "rca-paper-chat-tools" });
    this.toolButton(tools, "rotate-ccw", "New conversation", () => {
      // The current conversation stays in the history; the next question starts a new one.
      this.running.get(entry.citekey)?.abort();
      this.plugin.paperChats.delete(entry.citekey);
      this.replies.delete(entry.citekey);
      this.render(container, entry);
    });
    this.toolButton(tools, "file-down", "Save as note", () => void this.save(entry));
    this.toolButton(tools, "history", "This paper's conversations", () => new HistoryModal(this.app, this.plugin, { citekey: entry.citekey }).open());

    this.listEl = container.createDiv({ cls: "rca-paper-chat-list" });
    const messages = this.messages(entry.citekey);
    if (messages.length === 0) {
      this.listEl.createDiv({
        cls: "rca-lib-muted rca-paper-chat-hint",
        text: "Ask about the paper's argument, method, sample, results or limitations. To ask about a passage, select it in the PDF and choose “Ask”."
      });
    }
    const numbers = answerNumbers(messages);
    messages.forEach((message, index) => this.renderMessage(message, entry, numbers[index]));
    this.quoter.attach(this.listEl);

    const composer = container.createDiv({ cls: "rca-paper-chat-composer" });
    const quote = this.quotes.get(entry.citekey);
    if (quote) {
      const chip = composer.createDiv({ cls: "rca-paper-chat-quote-chip" });
      this.renderQuote(chip, entry, quote.text, quote.page);
      const remove = chip.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Remove the passage" } });
      setIcon(remove, "x");
      remove.onclick = () => {
        this.quotes.delete(entry.citekey);
        this.render(container, entry);
        this.focus();
      };
    }
    const reply = this.replies.get(entry.citekey);
    if (reply) {
      renderReplyQuote(composer, reply, {
        onJump: (answer) => showAnswer(this.listEl, answer),
        onRemove: () => {
          this.replies.delete(entry.citekey);
          this.render(container, entry);
          this.focus();
        }
      });
    }
    // The input card: the text, then the web switch, the model and the send button under it.
    const row = composer.createDiv({ cls: "rca-paper-chat-composer-row" });
    const placeholder = reply ? (reply.whole ? "Ask about this answer…" : "Ask about the quoted words…") : quote ? "Ask about this passage…" : "Ask this paper…";
    this.input = row.createEl("textarea", { attr: { placeholder, rows: "2" } });
    this.input.value = this.drafts.get(entry.citekey) || "";
    this.input.addEventListener("input", () => this.drafts.set(entry.citekey, this.input.value));
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        void this.send(entry);
      }
    });
    const running = this.running.get(entry.citekey);
    const side = row.createDiv({ cls: "rca-paper-chat-composer-side" });
    this.web = webSearchToggle(side, this.plugin, "webSearchPaperChat");
    this.model = modelPicker(side, this.plugin, "paperChatModel");
    side.createSpan({ cls: "rca-paper-chat-keys", text: "Enter to send · Shift+Enter for a new line" });
    const send = side.createEl("button", { cls: `rca-paper-chat-send${running ? " is-running" : ""}`, attr: { "aria-label": running ? "Stop" : "Send" } });
    setIcon(send, running ? "square" : "arrow-up");
    send.onclick = () => (running ? running.abort() : void this.send(entry));
    window.requestAnimationFrame(() => {
      this.listEl.scrollTop = this.listEl.scrollHeight;
    });
  }

  focus() {
    window.setTimeout(() => this.input?.focus(), 0);
  }

  toolButton(container, icon, label, onClick) {
    const button = container.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
    setIcon(button, icon);
    button.onclick = onClick;
  }

  // A passage from the PDF: clamped to a few lines (click to expand), with its page as a link.
  renderQuote(container, entry, text, page) {
    const quote = container.createDiv({ cls: "rca-paper-chat-quote" });
    const body = quote.createDiv({ cls: "rca-paper-chat-quote-text", text });
    body.onclick = () => body.toggleClass("is-expanded", !body.hasClass("is-expanded"));
    if (page) {
      const link = quote.createEl("a", { cls: "rca-page-link", text: `p. ${page}`, href: "#" });
      link.onclick = (event) => {
        event.preventDefault();
        void this.plugin.references.openPdf(entry, { page });
      };
    }
  }

  // `answer`: an answer's number in the conversation (which a follow-up quotes it by).
  renderMessage(message, entry, answer = null) {
    const el = this.listEl.createDiv({ cls: `rca-message ${message.role}${message.error ? " is-error" : ""}${message.pending ? " is-pending" : ""}` });
    if (message.role === "user") {
      if (message.replyTo?.text) renderReplyQuote(el, message.replyTo, { onJump: (number) => showAnswer(this.listEl, number) });
      const { quote, page, question } = splitQuotedQuestion(message.content);
      if (quote) this.renderQuote(el, entry, quote, page);
      if (question) el.createDiv({ cls: "rca-message-content is-plain", text: question });
      return;
    }
    const content = el.createDiv({ cls: "rca-message-content" });
    if (message.pending) {
      this.streaming = { message, content };
      if (message.streamed) {
        content.addClass("is-streaming");
        this.renderAnswer(content, message.streamed, entry);
      } else {
        content.setText(message.content.replace(/…$/, ""));
        content.createSpan({ cls: "rca-paper-chat-dots" });
      }
      return;
    }
    if (message.error) {
      content.addClass("is-plain");
      content.setText(message.content);
      return;
    }
    // Finished answers can be quoted (selected words, or the whole answer with the button below).
    if (answer) el.setAttribute("data-answer", String(answer));
    this.renderAnswer(content, message.content, entry, { check: true });
    if (message.note) el.createDiv({ cls: "rca-lib-muted", text: message.note });
    if (message.usage) renderUsageLine(el, message.usage, message.model);
    const actions = el.createDiv({ cls: "rca-paper-chat-actions" });
    this.toolButton(actions, "copy", "Copy answer", () => {
      void navigator.clipboard.writeText(linkPageCitations(message.content, entry.citekey)).then(() => new Notice("Answer copied."));
    });
    if (answer) this.toolButton(actions, "reply", "Reply to this answer", () => this.quoteAnswer(entry, answer, message.content, { whole: true }));
  }

  // `check`: check each citation's quote against the full text (not while the answer streams).
  renderAnswer(content, markdown, entry, { check = false } = {}) {
    content.empty();
    return MarkdownRenderer.render(this.app, linkPageCitations(markdown, entry.citekey), content, entry.file.path, this.view).then(() => {
      // Page links open the reader directly instead of going through the system URL handler.
      content.querySelectorAll(`a[href^="${PAGE_LINK}"]`).forEach((link) => {
        link.addClass("rca-page-link");
        // A citation's quote (q) is highlighted on the page for a moment.
        const params = new URL(link.getAttribute("href")).searchParams;
        if (params.get("q")) link.setAttribute("aria-label", `“${params.get("q")}”`);
        link.onclick = (event) => {
          event.preventDefault();
          void this.plugin.references.openPdf(entry, { page: Number(params.get("page")) || null, quote: params.get("q") || null });
        };
        if (check) void this.plugin.quoteChecker.mark(link, params, entry.fulltext);
      });
    });
  }

  // The passage shows above the input until the question is sent (or the passage removed).
  insertQuote(entry, quote, page = null) {
    this.quotes.set(entry.citekey, { text: String(quote).trim(), page });
    this.rerender(entry);
    if (this.entry?.citekey === entry.citekey) this.focus();
  }

  // Part of an earlier answer (or all of it) shows above the input, for the next question to follow up.
  quoteAnswer(entry, answer, text, { whole = false } = {}) {
    const reply = makeReplyQuote(answer, text, { whole });
    if (!reply) return;
    this.replies.set(entry.citekey, reply);
    this.rerender(entry);
    this.focus();
  }

  rerender(entry) {
    if (this.container && this.entry?.citekey === entry.citekey && this.container.isConnected) this.render(this.container, this.entry);
  }

  async send(entry) {
    const typed = (this.input?.value || "").trim();
    if (!typed || this.running.has(entry.citekey)) return;
    const quote = this.quotes.get(entry.citekey);
    const question = quote ? quotedQuestion(quote.text, quote.page, typed) : typed;
    const replyTo = this.replies.get(entry.citekey) || null;
    const web = this.web?.isOn() ?? false;
    const settings = chatSettings(this.plugin.settings, this.model?.choice());
    const conversation = this.plugin.paperChats.conversation(entry.citekey);
    const messages = conversation.messages;
    const history = numberAnswers(messages).filter((message) => !message.error);
    messages.push(replyTo ? { role: "user", content: question, replyTo } : { role: "user", content: question });
    this.drafts.set(entry.citekey, "");
    this.quotes.delete(entry.citekey);
    this.replies.delete(entry.citekey);
    const waiting = { role: "assistant", content: "Reading the paper…", pending: true, model: modelUsed(settings) };
    messages.push(waiting);
    const controller = new AbortController();
    this.running.set(entry.citekey, controller);
    this.rerender(entry);
    try {
      const current = this.plugin.references.entryByCitekey(entry.citekey) || entry;
      const note = await this.app.vault.cachedRead(current.file);
      const fulltext = current.fulltext ? await this.app.vault.cachedRead(current.fulltext) : "";
      const { prompt, truncated } = buildPaperPrompt({
        entry: current,
        fulltext,
        abstract: readSection(note, ABSTRACT_HEADING),
        annotations: parseAnnotations(note),
        myNotes: readSection(note, MY_NOTES_HEADING).replace(/%%[\s\S]*?%%/g, "").trim(),
        history,
        question,
        replyTo,
        web
      });
      const usage = usageMeter();
      const result = await runAiCli(prompt, settings, null, this.app.vault.adapter.basePath, {
        signal: controller.signal,
        web,
        usage,
        onText: (text) => this.stream(waiting, text, entry),
        onTool: () => this.showStatus(waiting, "Searching the web")
      });
      Object.assign(waiting, {
        content: result.result || "(No answer.)",
        pending: false,
        usage: usage.total(),
        note: truncated ? "The full text is long, so only its first part was given to the model." : ""
      });
    } catch (error) {
      // Stopping keeps what was already written.
      if (error?.name === "AbortError" && waiting.streamed) Object.assign(waiting, { content: waiting.streamed, pending: false, note: "Stopped before the answer was finished." });
      else if (error?.name === "AbortError") messages.splice(messages.indexOf(waiting), 1);
      else Object.assign(waiting, { content: `Could not get an answer: ${error.message}`, pending: false, error: true });
    } finally {
      this.running.delete(entry.citekey);
      void this.plugin.history.save(conversation).catch((error) => console.warn("[Read Cite + Agents] Could not save the conversation", error));
      window.clearTimeout(this.streamTimer);
      this.streamTimer = null;
      this.streaming = null;
      this.rerender(entry);
    }
  }

  // The answer so far: kept on the message (so switching tabs keeps it) and redrawn in place at most
  // every ~100 ms, following the bottom of the list unless the reader has scrolled up.
  stream(message, text, entry) {
    message.streamed = text;
    if (this.streamTimer) return;
    this.streamTimer = window.setTimeout(() => {
      this.streamTimer = null;
      const target = this.streaming;
      if (!target || target.message !== message || !target.content.isConnected || !message.pending) return;
      const list = this.listEl;
      const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      target.content.addClass("is-streaming");
      void this.renderAnswer(target.content, message.streamed, entry).then(() => {
        if (atBottom) list.scrollTop = list.scrollHeight;
      });
    }, 100);
  }

  // While the model uses a tool (a web search): a status line in place of the answer so far.
  showStatus(message, label) {
    message.streamed = "";
    message.content = `${label}…`;
    window.clearTimeout(this.streamTimer);
    this.streamTimer = null;
    const target = this.streaming;
    if (!target || target.message !== message || !target.content.isConnected) return;
    target.content.empty();
    target.content.removeClass("is-streaming");
    target.content.setText(label);
    target.content.createSpan({ cls: "rca-paper-chat-dots" });
  }

  async save(entry) {
    const messages = this.messages(entry.citekey).filter((message) => !message.error && !message.pending);
    if (messages.length === 0) {
      new Notice("Nothing to save yet.");
      return;
    }
    const now = new Date();
    await saveChatNote(this.plugin, entry.citekey, renderChatNote(entry, messages, now), now);
  }

  abortAll() {
    for (const controller of this.running.values()) controller.abort();
  }
}

// A saved conversation → a new note in ReadCiteAgents/Chats, named "<name> 2026-12-09 0730" (with a
// number after it when that name is taken), and opened in a new tab.
export async function saveChatNote(plugin, name, text, date = new Date()) {
  const { vault, workspace } = plugin.app;
  await plugin.references.ensureFolder(CHATS_FOLDER);
  const base = `${CHATS_FOLDER}/${name} ${fileStamp(date)}`;
  let path = `${base}.md`;
  for (let n = 2; vault.getAbstractFileByPath(path); n += 1) path = `${base} ${n}.md`;
  const file = await vault.create(path, text);
  new Notice(`Saved to ${file.path}`);
  await workspace.getLeaf("tab").openFile(file);
}
