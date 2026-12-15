import { PluginSettingTab, Setting, setIcon } from "obsidian";
import { MODULES, activeFeatures, isFeatureOn, isModuleOn, switchFeature } from "../modules.js";
import { renderAiSettings, renderModelSettings } from "./settings/ai.js";
import { renderCodexSettings } from "./settings/codex.js";
import { renderConnectorSettings } from "./settings/connector.js";
import { renderFulltextOptions, renderFulltextSettings } from "./settings/fulltext.js";
import { renderLibrarySettings } from "./settings/library.js";
import { renderReaderSettings } from "./settings/reader.js";
import { renderCustomizeCard } from "./settings/customize.js";
import { createChecks, renderStatus } from "./settings/status.js";
import { renderWordSettings } from "./settings/word.js";

// What each feature needs set up, in the order shown: one short section each, for the features that
// are on (in this session: switches take effect on reload). Each section lives with its feature
// under ui/settings/, starts with its own heading and gets { app, plugin, refresh, checks }
// (refresh: redraw the page; checks: status.js).
const SETUP = [
  { feature: "ai", render: renderAiSettings },
  { feature: "fulltext", render: renderFulltextSettings },
  { feature: "word", render: renderWordSettings },
  { feature: "browser", render: renderConnectorSettings },
  { feature: "codex", render: renderCodexSettings }
];

// What is rarely changed, under Advanced.
const ADVANCED = [
  { feature: "ai", render: renderModelSettings },
  { feature: "fulltext", render: renderFulltextOptions },
  { render: renderLibrarySettings }
];

// The settings page, from what needs attention to what is rarely changed:
//   the reload notice (after a feature was switched), the status of each feature that is on,
//   each feature's setup, Reading (the PDF viewer and highlight colours), the feature switches,
//   "Make it work your way" (changing the plugin with a coding AI), and Advanced (folded).
export class RcaSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl, plugin } = this;
    containerEl.empty();
    containerEl.addClass("rca-settings");
    this.renderReloadNotice(containerEl);
    const context = { app: this.app, plugin, refresh: () => this.redraw(), checks: createChecks(plugin) };

    const sections = new Map();
    renderStatus(containerEl, context, (feature) => sections.get(feature));
    for (const section of SETUP) {
      if (!plugin.isEnabled(section.feature)) continue;
      const el = containerEl.createDiv({ cls: "rca-settings-section" });
      sections.set(section.feature, el);
      section.render(el, context);
    }
    renderReaderSettings(containerEl.createDiv({ cls: "rca-settings-section" }), context);
    this.renderFeatures(containerEl.createDiv({ cls: "rca-settings-section" }));
    renderCustomizeCard(containerEl.createDiv({ cls: "rca-settings-section" }), context);
    this.group(containerEl, {
      id: "advanced",
      name: "Advanced",
      description: "Models, conversion options, metadata lookups and title case.",
      body: (body) => {
        for (const section of ADVANCED) {
          if (section.feature && !plugin.isEnabled(section.feature)) continue;
          section.render(body.createDiv({ cls: "rca-settings-section" }), context);
        }
      }
    });
  }

  // Draws the page again after a change made on it, where it was rather than back at the top. The
  // page scrolls in its own element or in the one around it, depending on the Obsidian version.
  redraw() {
    const scrollers = [this.containerEl, this.containerEl.parentElement].filter(Boolean);
    const tops = scrollers.map((el) => el.scrollTop);
    this.display();
    scrollers.forEach((el, index) => { el.scrollTop = tops[index]; });
  }

  // The feature switches, one list: a module with a base feature (Full text, AI) is one switch; the
  // options of Integrations are listed on their own.
  renderFeatures(containerEl) {
    const switches = this.plugin.settings.modules;
    new Setting(containerEl)
      .setName("Features")
      .setDesc("Switch off what you don't use: its buttons, commands and settings go away. Takes effect after a reload.")
      .setHeading();
    const row = (feature, on, note = "") => new Setting(containerEl)
      .setName(feature.name)
      .setDesc(note ? `${feature.description} ${note}` : feature.description)
      .addToggle((toggle) => toggle.setValue(on).onChange((value) => void this.setSwitch(feature.id, value)));
    const fulltextOn = isFeatureOn(switches, "fulltext");
    for (const module of MODULES) {
      if (module.base) {
        const on = isModuleOn(switches, module.id);
        row(module, on, on && module.usesFulltext && !fulltextOn ? "With Full text off, it reads only papers already converted." : "");
      }
      for (const option of module.options) row(option, isFeatureOn(switches, option.id));
    }
  }

  async setSwitch(id, on) {
    this.plugin.settings.modules = switchFeature(this.plugin.settings.modules, id, on);
    await this.plugin.saveSettings();
    this.redraw();
  }

  // A folding group: a title row (chevron, name, description) and a body drawn when it opens.
  // Whether it is open is kept on the plugin, so it survives redraws and reopening the settings
  // (until Obsidian restarts).
  group(containerEl, { id, name, description, body }) {
    const open = (this.plugin.openSettingsGroups ??= new Set());
    const group = containerEl.createDiv({ cls: "rca-settings-group" });
    const head = group.createDiv({ cls: "rca-settings-head" });
    const chevron = head.createSpan({ cls: "rca-settings-chevron" });
    new Setting(head).setName(name).setDesc(description);
    setIcon(chevron, "chevron-right");
    head.setAttribute("role", "button");
    head.setAttribute("tabindex", "0");
    head.setAttribute("aria-expanded", "false");
    const bodyEl = group.createDiv({ cls: "rca-settings-body" });
    let drawn = false;
    const show = (isOpen) => {
      group.toggleClass("is-open", isOpen);
      head.setAttribute("aria-expanded", String(isOpen));
      if (isOpen && !drawn) {
        drawn = true;
        body(bodyEl);
      }
    };
    const toggle = () => {
      const isOpen = !group.hasClass("is-open");
      if (isOpen) open.add(id);
      else open.delete(id);
      show(isOpen);
    };
    head.addEventListener("click", toggle);
    head.addEventListener("keydown", (event) => {
      if (event.target !== head || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      toggle();
    });
    show(open.has(id));
  }

  // After a switch is changed, a notice above everything offers to reload.
  renderReloadNotice(containerEl) {
    const { plugin } = this;
    const wanted = activeFeatures(plugin.settings.modules);
    const changed = [...wanted].some((id) => !plugin.isEnabled(id)) || [...plugin.activeFeatures].some((id) => !wanted.has(id));
    if (!changed) return;
    new Setting(containerEl)
      .setName("Reload to apply")
      .setDesc("The features you switched take effect when Read Cite + Agents reloads. Your references, notes and files are kept.")
      .setClass("rca-modules-reload")
      .addButton((button) => button.setCta().setButtonText("Reload Read Cite + Agents").onClick(() => void plugin.reloadPlugin()));
  }
}
