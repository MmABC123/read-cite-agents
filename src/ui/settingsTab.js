import { PluginSettingTab, Setting, setIcon } from "obsidian";
import { MODULES, activeFeatures, isFeatureOn, isModuleOn, switchModule } from "../modules.js";
import { renderAiSettings } from "./settings/ai.js";
import { renderCodexSettings } from "./settings/codex.js";
import { renderFulltextSettings } from "./settings/fulltext.js";
import { renderLibrarySettings } from "./settings/library.js";
import { renderReaderSettings } from "./settings/reader.js";
import { renderWordSettings } from "./settings/word.js";

// The settings sections of each group, in order. Each section lives with its feature under
// ui/settings/, starts with its own heading and gets { app, plugin, refresh } (refresh: redraw the
// page). `feature`: shown only while that feature's switch is on. `titled`: the section's heading is
// the group's own, so it is dropped; the others keep theirs as a subheading.
const SECTIONS = {
  library: [
    { render: renderLibrarySettings, titled: true },
    { render: renderReaderSettings }
  ],
  fulltext: [
    { render: renderFulltextSettings, titled: true }
  ],
  ai: [{ render: renderAiSettings, titled: true }],
  integrations: [
    { feature: "word", render: renderWordSettings },
    { feature: "codex", render: renderCodexSettings }
  ]
};

// The settings page: one folding group for the reference library (always on) and one per module
// (modules.js), with the module's switch in the group's title row and its options at the top of the
// group. A switched-off module's group doesn't open. Switches take effect when the plugin reloads;
// until then a notice at the top offers to reload.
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
    const context = { app: this.app, plugin, refresh: () => this.display() };
    const switches = () => plugin.settings.modules;

    this.group(containerEl, {
      id: "library",
      name: "Reference library",
      description: "References, collections and the PDF reader.",
      control: (setting) => setting.controlEl.createSpan({ cls: "rca-settings-core", text: "Always on" }),
      body: (body) => this.renderSections(body, SECTIONS.library, context)
    });

    for (const module of MODULES) {
      const on = isModuleOn(switches(), module.id);
      this.group(containerEl, {
        id: module.id,
        name: module.name,
        description: module.description,
        off: !on,
        control: (setting) => setting.addToggle((toggle) => toggle
          .setValue(on)
          .onChange((value) => void this.setSwitch(module.id, value))),
        body: (body) => {
          for (const option of module.options) {
            new Setting(body)
              .setName(option.name)
              .setDesc(option.description)
              .setClass("rca-settings-option")
              .addToggle((toggle) => toggle
                .setValue(isFeatureOn(switches(), option.id))
                .onChange((value) => void this.setSwitch(option.id, value)));
          }
          this.renderSections(body, SECTIONS[module.id] || [], context);
        }
      });
    }
  }

  async setSwitch(id, on) {
    this.plugin.settings.modules = switchModule(this.plugin.settings.modules, id, on);
    await this.plugin.saveSettings();
    this.display();
  }

  renderSections(body, sections, context) {
    for (const section of sections) {
      if (section.feature && !isFeatureOn(this.plugin.settings.modules, section.feature)) continue;
      const el = body.createDiv({ cls: "rca-settings-section" });
      section.render(el, context);
      if (section.titled) el.querySelector(":scope > .setting-item-heading")?.remove();
    }
  }

  // A folding group: a title row (chevron, name, description, control) and a body drawn when it
  // opens. Which groups are open is kept on the plugin, so it survives redraws and reopening the
  // settings (until Obsidian restarts).
  group(containerEl, { id, name, description, off = false, control, body }) {
    const open = (this.plugin.openSettingsGroups ??= new Set());
    const group = containerEl.createDiv({ cls: "rca-settings-group" });
    const head = group.createDiv({ cls: "rca-settings-head" });
    const chevron = head.createSpan({ cls: "rca-settings-chevron" });
    const setting = new Setting(head).setName(name).setDesc(description);
    control(setting);
    if (off) {
      group.addClass("is-off");
      return;
    }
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
    head.addEventListener("click", (event) => {
      if (event.target.closest(".setting-item-control")) return;
      toggle();
    });
    head.addEventListener("keydown", (event) => {
      if (event.target !== head || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      toggle();
    });
    show(open.has(id));
  }

  // After a switch is changed, a notice above the groups offers to reload.
  renderReloadNotice(containerEl) {
    const { plugin } = this;
    const wanted = activeFeatures(plugin.settings.modules);
    const changed = [...wanted].some((id) => !plugin.isEnabled(id)) || [...plugin.activeFeatures].some((id) => !wanted.has(id));
    if (!changed) return;
    new Setting(containerEl)
      .setName("Reload to apply")
      .setDesc("The switches you changed take effect when Read Cite + Agents reloads. Your references, notes and files are kept.")
      .setClass("rca-modules-reload")
      .addButton((button) => button.setCta().setButtonText("Reload Read Cite + Agents").onClick(() => void plugin.reloadPlugin()));
  }
}
