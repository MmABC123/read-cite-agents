import { PluginSettingTab, Setting, ToggleComponent, setIcon } from "obsidian";
import { MODULES, activeFeatures, isFeatureOn, switchFeature } from "../modules.js";
import { aiProvider } from "../ai/providers.js";
import { renderAiSettings, renderModelSettings } from "./settings/ai.js";
import { renderCodexSettings } from "./settings/codex.js";
import { renderConnectorSettings } from "./settings/connector.js";
import { renderFulltextOptions, renderFulltextSettings } from "./settings/fulltext.js";
import { renderLibrarySettings } from "./settings/library.js";
import { renderReaderSettings } from "./settings/reader.js";
import { renderCustomizeCard } from "./settings/customize.js";
import { createChecks, featureStatus } from "./settings/status.js";
import { renderWordSettings } from "./settings/word.js";
import { spinner } from "./busy.js";

// Each feature's card, in the order shown: its setup, and what is rarely changed folded inside it
// (more). Each part lives with its feature under ui/settings/ and gets { app, plugin, refresh,
// checks } (refresh: redraw the page; checks: status.js).
const CARDS = [
  {
    feature: "ai",
    render: renderAiSettings,
    // With an API key the models are part of the setup (renderAiSettings).
    more: { name: "Models", render: renderModelSettings, when: (plugin) => !aiProvider(plugin.settings).apiKey }
  },
  { feature: "fulltext", render: renderFulltextSettings, more: { name: "More options", render: renderFulltextOptions } },
  { feature: "word", render: renderWordSettings },
  { feature: "browser", render: renderConnectorSettings },
  { feature: "codex", render: renderCodexSettings }
];

// The name and description of each feature with a switch: a module's own, or its option's.
const SWITCHES = new Map(MODULES.flatMap((module) => [
  ...(module.base ? [[module.id, module]] : []),
  ...module.options.map((option) => [option.id, option])
]));

// The settings page: the reload notice (after a feature was switched), one card per feature, Reading
// and library, and "Make it work your way" (changing the plugin with a coding AI).
//
// A card is a feature's switch, its state and its setup in one place. It is one line until it is
// clicked, or until its state says that something still needs setting up.
export class RcaSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    // Which folds are open (id → true or false) while the page is shown; missing: not decided yet.
    this.folds = new Map();
    this.cards = new Map();
  }

  display() {
    const { containerEl, plugin } = this;
    containerEl.empty();
    containerEl.addClass("rca-settings");
    this.renderReloadNotice(containerEl);
    const context = { app: this.app, plugin, refresh: () => this.redraw(), checks: createChecks(plugin) };
    this.cards.clear();
    const cards = containerEl.createDiv({ cls: "rca-settings-cards" });
    for (const card of CARDS) this.renderCard(cards, card, context);
    const library = cards.createDiv({ cls: "rca-settings-card is-plain" });
    const { show } = this.renderFold(library, {
      id: "library",
      name: "Reading and library",
      text: "PDF viewer, highlight colours, metadata lookups and title case.",
      body: (body) => {
        renderReaderSettings(body, context);
        renderLibrarySettings(body, context);
      }
    });
    this.cards.set("library", { el: library, show });
    renderCustomizeCard(containerEl, context);
  }

  // The next time the page is opened, what is ready is folded again.
  hide() {
    this.folds.clear();
    super.hide?.();
  }

  // Draws the page again after a change made on it, where it was rather than back at the top. The
  // page scrolls in its own element or in the one around it, depending on the Obsidian version.
  redraw() {
    const scrollers = [this.containerEl, this.containerEl.parentElement].filter(Boolean);
    const tops = scrollers.map((el) => el.scrollTop);
    this.display();
    scrollers.forEach((el, index) => { el.scrollTop = tops[index]; });
  }

  // Opens a feature's card and marks it for a moment (plugin.openFeatureSettings).
  showFeature(feature) {
    const card = this.cards.get(feature);
    if (!card) return;
    card.show?.(true);
    card.el.scrollIntoView({ block: "start" });
    card.el.addClass("is-flash");
  }

  // One feature: its state and setup when it is on in this session, else what it is for. Switches
  // take effect on reload, so a switch just changed says so instead.
  renderCard(parent, { feature, render, more }, context) {
    const { plugin } = this;
    const { name, description } = SWITCHES.get(feature);
    const switches = plugin.settings.modules;
    const wanted = isFeatureOn(switches, feature);
    const active = plugin.isEnabled(feature);
    const el = parent.createDiv({ cls: "rca-settings-card" });
    const card = { el };
    this.cards.set(feature, card);
    const toggle = (head) => new ToggleComponent(head)
      .setValue(wanted)
      .setTooltip(wanted ? `Switch ${name} off: its buttons, commands and settings go away` : `Switch ${name} on`)
      .onChange((value) => void this.setSwitch(feature, value));
    if (!active || !wanted) {
      const note = feature === "fulltext" && isFeatureOn(switches, "ai") ? " While it's off, the AI reads only papers already converted." : "";
      this.renderHead(el, { name, text: wanted === active ? `${description}${note}` : `Reload to switch it ${wanted ? "on" : "off"}.`, control: toggle });
      return;
    }
    const fold = this.renderFold(el, {
      id: feature,
      name,
      text: "Checking…",
      control: toggle,
      body: (body) => {
        render(body, context);
        if (!more || (more.when && !more.when(plugin))) return;
        this.renderFold(body.createDiv({ cls: "rca-settings-more" }), {
          id: `${feature}-more`,
          name: more.name,
          body: (inner) => more.render(inner, context)
        });
      }
    });
    card.show = fold.show;
    spinner(fold.mark);
    void featureStatus(feature, context).then(({ state, text }) => {
      fold.mark.empty();
      el.addClass(`is-${state}`);
      fold.text.setText(text);
      if (state === "warn" && !this.folds.has(feature)) fold.show(true);
    });
  }

  // A card's first line: a mark for its state, the name, a line of text and, at the end, a control.
  // → { main, mark, text }: the elements.
  renderHead(el, { name, text = "", control = null }) {
    const head = el.createDiv({ cls: "rca-settings-head" });
    const main = head.createDiv({ cls: "rca-settings-head-main" });
    const mark = main.createSpan({ cls: "rca-settings-mark" });
    const words = main.createDiv({ cls: "rca-settings-head-words" });
    words.createDiv({ cls: "rca-settings-name", text: name });
    const line = words.createDiv({ cls: "rca-settings-text", text });
    if (control) control(head);
    return { main, mark, text: line };
  }

  // A line that opens and closes what is under it; the body is drawn when it first opens.
  // → { mark, text, show(open) }.
  renderFold(el, { id, name, text = "", control = null, body }) {
    const head = this.renderHead(el, { name, text, control });
    const { main } = head;
    setIcon(main.createSpan({ cls: "rca-settings-chevron" }), "chevron-right");
    main.addClass("is-fold");
    main.setAttribute("role", "button");
    main.setAttribute("tabindex", "0");
    const bodyEl = el.createDiv({ cls: "rca-settings-body" });
    let drawn = false;
    const show = (open) => {
      this.folds.set(id, open);
      el.toggleClass("is-open", open);
      main.setAttribute("aria-expanded", String(open));
      if (!open || drawn) return;
      drawn = true;
      body(bodyEl);
    };
    const flip = () => show(!el.hasClass("is-open"));
    main.addEventListener("click", flip);
    main.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      flip();
    });
    main.setAttribute("aria-expanded", "false");
    if (this.folds.get(id)) show(true);
    return { mark: head.mark, text: head.text, show };
  }

  async setSwitch(id, on) {
    this.plugin.settings.modules = switchFeature(this.plugin.settings.modules, id, on);
    await this.plugin.saveSettings();
    this.redraw();
  }

  // After a switch is changed, a notice above everything offers to reload. The page then opens
  // again (it belongs to the plugin that was reloaded), at the feature switched on.
  renderReloadNotice(containerEl) {
    const { app, plugin } = this;
    const wanted = activeFeatures(plugin.settings.modules);
    const added = CARDS.map(({ feature }) => feature).find((id) => wanted.has(id) && !plugin.isEnabled(id));
    const changed = [...wanted].some((id) => !plugin.isEnabled(id)) || [...plugin.activeFeatures].some((id) => !wanted.has(id));
    if (!changed) return;
    new Setting(containerEl)
      .setName("Reload to apply")
      .setDesc("The features you switched take effect when Read Cite + Agents reloads. Your references, notes and files are kept.")
      .setClass("rca-modules-reload")
      .addButton((button) => button.setCta().setButtonText("Reload Read Cite + Agents").onClick(async () => {
        const { id } = plugin.manifest;
        await plugin.reloadPlugin();
        app.plugins.plugins[id]?.openFeatureSettings(added || "");
      }));
  }
}
