import { setIcon } from "obsidian";
import { elapsed, showBusy, spinner } from "../ui/busy.js";
import { webSearchToggle } from "../ui/webToggle.js";
import { newConversation, runAgentTurn } from "./aiReference.js";

// The chat half of the reference editor (see itemEditor.js and aiReference.js). The user tells
// Claude about the work; Claude checks what it can and proposes the reference, which fills the form
// next to the chat. The chat then says what changed and what to check; where the sources disagree
// on a field, it shows every value found with where it came from, and a click puts the one the
// user picks in the form. When a loose citation ("Todd & Tamir, 2024") fits several works, the chat lists
// them and the user picks one with a click (or says which in their own words).

const STEP_TEXT = {
  lookup_identifier: (argument) => `Looking up ${argument}`,
  search_works: (argument) => `Searching Crossref and OpenAlex for “${argument}”`,
  web_search: () => "Web search",
  fetch_page: (argument) => `Reading ${argument}`,
  search_library: (argument) => `Searching your library for “${argument}”`
};

export class AiChatPanel {
  // ask(prompt, schema, signal, { web }) → the AI's JSON; env: { lookup, fetchUrl, entries } (see runTool);
  // getForm() → the form's flat fields; onProposal(proposal) fills the form and returns
  // { changed: [text], duplicate: text | null }; onChoose(field, value) puts a value the user picked
  // in the form. `editing`: the citekey when editing a reference.
  // `document`: { name, text }, the first pages of a PDF being added, which Claude sees in every turn.
  // route(text, button): handles a message without the AI and returns true (a lone DOI or ISBN,
  // looked up in the registry); it reports in a note(). `status`: a first note, if any.
  constructor(container, { ask, env, getForm, onProposal, onChoose, editing = null, plugin = null, document = null, route = null, status = "" }) {
    Object.assign(this, { ask, env, getForm, onProposal, onChoose, editing, plugin, route });
    this.conversation = newConversation();
    this.conversation.document = document;
    this.controller = null;
    this.render(container, status);
  }

  // A chat: the conversation scrolls in the middle and the box stays at the bottom, for follow-ups.
  // Before the first message the conversation's place holds what to type, with examples to click.
  render(container, status) {
    container.addClass("rca-ai-chat");
    const title = container.createDiv({ cls: "rca-editor-pane-title rca-ai-chat-head" });
    setIcon(title.createSpan({ cls: "rca-ai-chat-head-icon" }), "sparkles");
    title.createSpan({ text: this.editing ? "Check or fix with AI" : "Find it with AI" });
    this.log = container.createDiv({ cls: "rca-ai-chat-log" });
    this.welcome = this.log.createDiv({ cls: "rca-ai-chat-welcome" });
    this.welcome.createDiv({
      cls: "rca-lib-muted",
      text: this.editing
        ? "Say what to check or correct, and keep talking until it is right. Nothing is saved until you click Save."
        : "Paste a citation or a title, or say what you know: authors, year, topic. A DOI or a link works too. Then keep talking: choose among matches, add details, ask for corrections."
    });
    if (!this.editing) {
      // What can go in the box, by example; a click puts one in it.
      const examples = this.welcome.createDiv({ cls: "rca-ai-chat-examples" });
      examples.createSpan({ cls: "rca-lib-muted", text: "Try:" });
      for (const example of ["Todd & Tamir, 2024", "Differentiating autonomy from individualism and independence", "the World Values Survey wave 7 data, version 6.0"]) {
        const chip = examples.createEl("button", { cls: "rca-ai-chat-example", text: example });
        chip.onclick = () => {
          this.input.value = example;
          this.input.focus();
        };
      }
    }
    if (status) this.statusEl = this.note(status);
    const composer = container.createDiv({ cls: "rca-ai-chat-composer" });
    const box = composer.createDiv({ cls: "rca-ai-chat-box" });
    this.input = box.createEl("textarea", { attr: { placeholder: this.editing ? "e.g. check the pages against the DOI" : "e.g. a reference from a paper's reference list, or a title" } });
    this.input.rows = 2;
    this.sendButton = box.createEl("button", { cls: "mod-cta rca-ai-chat-send", text: this.editing ? "Send" : "Find" });
    this.sendButton.onclick = () => (this.controller ? this.controller.abort() : void this.send());
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (!this.controller) void this.send();
      }
    });
    const footer = composer.createDiv({ cls: "rca-ai-chat-hint rca-lib-muted" });
    if (this.plugin) this.web = webSearchToggle(footer, this.plugin, "webSearchReference");
    footer.createSpan({ text: "Enter to send · Shift+Enter for a new line" });
  }

  // A line in the conversation from the plugin itself (a lookup's progress and result).
  note(text = "") {
    const el = this.log.createDiv({ cls: "rca-ai-chat-bubble is-assistant rca-ai-chat-note", text });
    this.scroll();
    return el;
  }

  focus() {
    this.input.focus();
  }

  stop() {
    this.controller?.abort();
  }

  // Sends what is typed, or `typed` (a candidate's click).
  async send(typed = null) {
    const text = (typed ?? this.input.value).trim();
    if (!text) return;
    // Once the conversation has started, the box is for follow-ups.
    this.welcome?.remove();
    this.welcome = null;
    if (typed === null) this.input.value = "";
    this.input.placeholder = this.editing ? "e.g. check the pages against the DOI" : "Add what you know, or ask for a correction…";
    this.sendButton.setText("Send");
    this.choices?.addClass("is-done");
    this.choices = null;
    this.bubble("user", text);
    if (typed === null && this.route?.(text, this.sendButton)) {
      this.scroll();
      return;
    }
    const steps = this.log.createDiv({ cls: "rca-ai-chat-steps" });
    // At work: the ring, the time taken and how long it usually takes.
    const thinking = this.log.createDiv({ cls: "rca-ai-chat-thinking rca-lib-muted" });
    showBusy(thinking, this.web?.isOn() ? "Thinking, and searching the web if needed…" : "Thinking…");
    const usually = this.web?.isOn() ? "usually 10–60 seconds" : "usually 10–30 seconds";
    const started = Date.now();
    const clock = thinking.createSpan({ cls: "rca-elapsed", text: ` · ${elapsed(started)} (${usually})` });
    const tick = window.setInterval(() => clock.setText(` · ${elapsed(started)} (${usually})`), 1000);
    this.scroll();
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.sendButton.setText("Stop");
    const lines = new Map();
    const web = this.web?.isOn() ?? false;
    try {
      const { message, proposal, candidates } = await runAgentTurn(this.conversation, text, {
        signal,
        env: this.env,
        form: this.getForm(),
        editing: this.editing,
        ask: (prompt, schema, options) => this.ask(prompt, schema, signal, options),
        web,
        onStep: ({ name, argument, status, summary }) => {
          const id = `${name}:${argument}`;
          let line = lines.get(id);
          if (!line) {
            line = steps.createDiv({ cls: "rca-ai-chat-step" });
            lines.set(id, line);
          }
          line.empty();
          line.toggleClass("is-failed", status === "failed");
          const icon = line.createSpan({ cls: "rca-ai-chat-step-icon" });
          if (status === "running") spinner(icon);
          else setIcon(icon, status === "failed" ? "x" : "check");
          line.createSpan({ text: `${STEP_TEXT[name]?.(argument) || name}${status === "running" ? "…" : summary ? `: ${summary}` : ""}` });
          this.scroll();
        }
      });
      thinking.remove();
      if (message) this.bubble("assistant", message);
      if (candidates.length) this.candidates(candidates);
      if (proposal) this.summary(proposal, this.onProposal(proposal));
    } catch (error) {
      thinking.remove();
      this.log.createDiv({ cls: "rca-lib-warning", text: error.name === "AbortError" ? "Stopped." : `The AI could not answer: ${error.message || error}` });
    } finally {
      window.clearInterval(tick);
      this.controller = null;
      this.sendButton.setText("Send");
      this.scroll();
      this.input.focus();
    }
  }

  bubble(role, text) {
    return this.log.createDiv({ cls: `rca-ai-chat-bubble is-${role}`, text });
  }

  scroll() {
    this.log.scrollTop = this.log.scrollHeight;
  }

  // Works that fit the user's citation, to pick one from. A click sends the choice as the user's
  // message, with the DOI so it is looked up before Claude is asked; once a message is sent, the
  // list is greyed out.
  candidates(candidates) {
    const el = this.log.createDiv({ cls: "rca-ai-chat-choices" });
    this.choices = el;
    candidates.forEach((candidate, index) => {
      const card = el.createEl("button", { cls: "rca-ai-chat-choice" });
      card.createSpan({ cls: "rca-ai-chat-choice-number", text: String(index + 1) });
      const body = card.createDiv({ cls: "rca-ai-chat-choice-body" });
      body.createDiv({ cls: "rca-ai-chat-choice-title", text: candidate.title });
      body.createDiv({ cls: "rca-lib-muted", text: [candidate.authors, candidate.year, candidate.container].filter(Boolean).join(" · ") });
      const meta = [candidate.doi ? `DOI ${candidate.doi}` : "No DOI", candidate.checked ? "" : "not from the search results: check it"].filter(Boolean).join(" · ");
      body.createDiv({ cls: "rca-lib-muted rca-ai-chat-choice-meta", text: meta });
      if (candidate.inLibrary) body.createDiv({ cls: "rca-lib-warning", text: `Already in your library (${candidate.inLibrary})` });
      if (candidate.note) body.createDiv({ cls: "rca-ai-chat-choice-note", text: candidate.note });
      card.onclick = () => {
        if (this.controller || el.hasClass("is-done")) return;
        card.addClass("is-chosen");
        void this.send(`Candidate ${index + 1}: “${candidate.title}” (${[candidate.authors, candidate.year].filter(Boolean).join(", ")})${candidate.doi ? `, DOI ${candidate.doi}` : ""}`);
      };
    });
    const none = el.createEl("button", { cls: "rca-ai-chat-choice-none", text: "None of these…" });
    none.onclick = () => {
      if (this.controller || el.hasClass("is-done")) return;
      this.input.placeholder = "What else do you know? A title word, the journal, a co-author…";
      this.input.focus();
    };
    this.scroll();
  }

  // What the proposal did to the form, and what the user should look at.
  summary(proposal, { changed = [], duplicate = null } = {}) {
    const el = this.log.createDiv({ cls: "rca-ai-chat-summary" });
    el.createDiv({ cls: "rca-ai-chat-summary-head", text: changed.length ? `Filled the form: ${changed.length} field${changed.length === 1 ? "" : "s"} changed` : "Filled the form: nothing changed" });
    if (proposal.reason) el.createDiv({ cls: "rca-lib-muted", text: proposal.reason });
    const list = (heading, items, cls = "") => {
      if (items.length === 0) return;
      const block = el.createDiv({ cls: `rca-ai-chat-list ${cls}`.trim() });
      block.createDiv({ cls: "rca-editor-ai-heading", text: heading });
      const ul = block.createEl("ul");
      for (const item of items) ul.createEl("li", { text: item });
    };
    list("Changed", changed);
    if (proposal.conflicts.length > 0) this.conflicts(el, proposal.conflicts);
    list("Check", [...proposal.checks, ...proposal.notes]);
    if (duplicate) el.createDiv({ cls: "rca-lib-warning", text: duplicate });
    this.scroll();
  }

  // The fields the sources disagree on: one button per value found, the one in the form pressed.
  // A click puts that value in the form (as the user's, so the next message tells the AI).
  conflicts(el, conflicts) {
    const block = el.createDiv({ cls: "rca-ai-chat-list" });
    block.createDiv({ cls: "rca-editor-ai-heading", text: "The sources disagree: pick the value to use" });
    for (const conflict of conflicts) {
      const row = block.createDiv({ cls: "rca-ai-chat-conflict" });
      row.createDiv({ cls: "rca-ai-chat-conflict-field", text: conflict.label });
      const options = row.createDiv({ cls: "rca-ai-chat-choices" });
      for (const option of conflict.options) {
        const button = options.createEl("button", { cls: `rca-ai-chat-choice${option.value === conflict.chosen ? " is-chosen" : ""}` });
        const body = button.createDiv({ cls: "rca-ai-chat-choice-body" });
        body.createDiv({ text: option.value });
        if (option.from) body.createDiv({ cls: "rca-lib-muted", text: option.from });
        button.onclick = () => {
          if (this.controller) return;
          options.querySelectorAll(".is-chosen").forEach((other) => other.removeClass("is-chosen"));
          button.addClass("is-chosen");
          this.onChoose?.(conflict.field, option.value);
        };
      }
    }
  }
}
