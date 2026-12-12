import { setIcon } from "obsidian";
import { cleanQuote, quotePreview, replyQuoteLabel, wordEnd, wordStart } from "../ai/replyQuote.js";

// The chats' quotes of earlier answers (see ai/replyQuote.js): the "Ask about this" button that
// shows over words selected in an answer, and the quote as it shows above the input and in a question.
//
// Both ways in: selecting words quotes just the part a follow-up is about (the usual case: "what does
// this mean?"); the "Reply to this answer" button on each answer quotes all of it, and is the way in
// where selecting is awkward (touch screens) or the whole answer is meant.

// The answers in `list` are the elements with data-answer="N" (their number), each with its text in
// a .rca-message-content. `owner` (a view) holds the document listener; onQuote(answer, text).
export class AnswerQuoter {
  constructor(owner, onQuote) {
    this.owner = owner;
    this.onQuote = onQuote;
    this.list = null;
    this.button = null;
    this.listening = false;
  }

  // The list, after each render (the button goes with the old one).
  attach(list) {
    this.list = list;
    this.button = null;
    list.addClass("rca-quotable");
    list.addEventListener("mouseup", () => window.setTimeout(() => this.show(), 0));
    list.addEventListener("keyup", (event) => {
      if (event.shiftKey) this.show();
    });
    list.addEventListener("scroll", () => {
      if (this.button) this.show();
    });
    if (!this.listening) {
      this.listening = true;
      // A selection that is gone (or no longer in an answer) takes the button with it.
      this.owner.registerDomEvent(list.ownerDocument, "selectionchange", () => {
        if (this.button && !this.selected()) this.hide();
      });
    }
  }

  // The selection, when it lies within one answer → { answer, text, range }.
  selected() {
    const list = this.list;
    const selection = list?.ownerDocument.getSelection();
    if (!list?.isConnected || !selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    const contentOf = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest(".rca-message-content");
    const content = contentOf(range.startContainer);
    if (!content || content !== contentOf(range.endContainer) || !list.contains(content)) return null;
    const answer = Number(content.closest("[data-answer]")?.getAttribute("data-answer"));
    // Words cut by the selection's ends are taken whole (the selection itself is left as it is).
    const words = range.cloneRange();
    if (words.startContainer.nodeType === 3) words.setStart(words.startContainer, wordStart(words.startContainer.data, words.startOffset));
    if (words.endContainer.nodeType === 3) words.setEnd(words.endContainer, wordEnd(words.endContainer.data, words.endOffset));
    const text = cleanQuote(words.toString());
    return answer && text ? { answer, text, range } : null;
  }

  show() {
    const current = this.selected();
    if (!current) {
      this.hide();
      return;
    }
    if (!this.button?.isConnected) {
      this.button = this.list.createEl("button", { cls: "rca-quote-selection", attr: { "aria-label": "Ask a question about the selected words" } });
      setIcon(this.button.createSpan({ cls: "rca-quote-selection-icon" }), "message-square-quote");
      this.button.createSpan({ text: "Ask about this" });
      // Pressing the button would otherwise clear the selection first.
      this.button.addEventListener("mousedown", (event) => event.preventDefault());
      this.button.onclick = () => {
        const chosen = this.selected();
        this.hide();
        if (!chosen) return;
        this.list.ownerDocument.getSelection()?.removeAllRanges();
        this.onQuote(chosen.answer, chosen.text);
      };
    }
    // Above the selection's first line, or under its last when there is no room above.
    const list = this.list;
    const box = list.getBoundingClientRect();
    const rects = [...current.range.getClientRects()].filter((rect) => rect.width > 0);
    const first = rects[0] || current.range.getBoundingClientRect();
    const last = rects[rects.length - 1] || first;
    const height = this.button.offsetHeight || 28;
    const width = this.button.offsetWidth || 120;
    let top = first.top - box.top + list.scrollTop - height - 6;
    if (top < list.scrollTop) top = last.bottom - box.top + list.scrollTop + 6;
    const left = Math.max(4, Math.min(first.left - box.left + list.scrollLeft, list.clientWidth - width - 4));
    this.button.style.top = `${top}px`;
    this.button.style.left = `${left}px`;
  }

  hide() {
    this.button?.remove();
    this.button = null;
  }
}

// A quoted answer: "↩ Answer 2" (a link to the answer when `onJump` is given), the words (a few lines,
// click to expand), and an × when `onRemove` is given (above the input).
export function renderReplyQuote(container, replyTo, { onJump = null, onRemove = null } = {}) {
  const box = container.createDiv({ cls: `rca-reply-quote${onRemove ? " is-draft" : ""}` });
  const head = box.createDiv({ cls: "rca-reply-quote-head" });
  setIcon(head.createSpan({ cls: "rca-reply-quote-icon" }), "reply");
  const label = replyQuoteLabel(replyTo);
  if (onJump) {
    const link = head.createEl("a", { cls: "rca-reply-quote-label", text: label, href: "#", attr: { "aria-label": `Show answer ${replyTo.answer}` } });
    link.onclick = (event) => {
      event.preventDefault();
      onJump(replyTo.answer);
    };
  } else head.createSpan({ cls: "rca-reply-quote-label", text: label });
  if (onRemove) {
    const remove = head.createEl("button", { cls: "clickable-icon rca-reply-quote-remove", attr: { "aria-label": "Remove the quote" } });
    setIcon(remove, "x");
    remove.onclick = onRemove;
  }
  const body = box.createDiv({ cls: "rca-reply-quote-text", text: replyTo.whole ? quotePreview(replyTo.text) : replyTo.text });
  body.onclick = () => body.toggleClass("is-expanded", !body.hasClass("is-expanded"));
  return box;
}

// Scrolls `list` to answer N and marks it for a moment.
export function showAnswer(list, answer) {
  const target = list?.querySelector(`[data-answer="${answer}"]`);
  if (!target) return;
  target.scrollIntoView({ block: "start", behavior: "smooth" });
  target.removeClass("is-flash");
  window.requestAnimationFrame(() => target.addClass("is-flash"));
  window.setTimeout(() => target.removeClass("is-flash"), 1600);
}
