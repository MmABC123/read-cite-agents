import { Menu, SuggestModal, setIcon } from "obsidian";
import { chatChoice, chatSettings, menuModels, modelText, modelUsed, providerModels, searchModels, shortModel, withRecent } from "../ai/chatModel.js";
import { AI_PROVIDERS } from "../ai/providers.js";

// The model button next to a chat's web switch: which model answers, and a menu to choose another
// (ai/chatModel.js). `settingKey` is the setting that keeps this chat's choice.
// → { choice() }: the choice for the next question, null for the settings' main model.

const pickers = new Set(); // the buttons on screen, whose text follows the settings

export function modelPicker(container, plugin, settingKey) {
  const button = container.createEl("button", { cls: "rca-web-toggle rca-model-picker" });
  setIcon(button.createSpan({ cls: "rca-web-toggle-icon" }), "cpu");
  const label = button.createSpan({ cls: "rca-web-toggle-label" });
  const effort = button.createSpan({ cls: "rca-model-picker-effort" });
  setIcon(button.createSpan({ cls: "rca-model-picker-open" }), "chevron-down");
  const choice = () => chatChoice(plugin.settings, settingKey);
  const update = () => {
    const current = choice();
    const used = modelUsed(chatSettings(plugin.settings, current));
    label.setText(shortModel(used.model));
    effort.setText(used.effort);
    button.toggleClass("is-active", Boolean(current));
    button.setAttribute("aria-label", `Answers with ${used.model} (${AI_PROVIDERS[used.provider].label}${used.effort ? `, ${used.effort} effort` : ""})${current ? "" : ", the main model in the settings"}. Click to choose another for this chat.`);
  };
  const choose = async (next) => {
    plugin.settings[settingKey] = next;
    if (next) plugin.settings.recentChatModels = withRecent(plugin.settings.recentChatModels, next);
    await plugin.saveSettings();
    update();
  };
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    button.addClass("is-loading");
    let list;
    try {
      list = await providerModels(plugin.settings);
    } finally {
      button.disabled = false;
      button.removeClass("is-loading");
    }
    if (button.isConnected) openMenu(button, plugin, { list, current: choice(), choose });
  };
  pickers.add({ button, update });
  update();
  return { choice };
}

// The settings changed (main.js saveSettings): the buttons say what they now stand for.
export function refreshModelPickers() {
  for (const picker of pickers) {
    if (picker.button.isConnected) picker.update();
    else pickers.delete(picker);
  }
}

function openMenu(button, plugin, { list, current, choose }) {
  const { settings } = plugin;
  const used = modelUsed(chatSettings(settings, current));
  const menu = new Menu();
  menu.addItem((item) => item.setTitle(`Default: ${modelText(modelUsed(settings))}`).setChecked(!current).onClick(() => choose(null)));
  const pick = (model) => choose({ ...used, model });
  const shown = menuModels(settings, list, current);
  menu.addSeparator();
  menu.addItem((item) => item.setTitle(AI_PROVIDERS[list.provider].label).setIsLabel(true));
  for (const model of shown) {
    menu.addItem((item) => item.setTitle(model.name).setChecked(current?.model === model.id).onClick(() => pick(model.id)));
  }
  // Only where there are others: OpenRouter's hundreds, or an ID typed for a command-line tool.
  if (!list.listsAll || list.models.some((model) => !shown.some(({ id }) => id === model.id))) {
    menu.addItem((item) => item.setTitle("Search all models…").setIcon("search").onClick(() => new ModelSuggestModal(plugin.app, list, pick).open()));
  }
  menu.addSeparator();
  menu.addItem((item) => item.setTitle("Effort").setIsLabel(true));
  for (const level of AI_PROVIDERS[used.provider].efforts) {
    menu.addItem((item) => item.setTitle(level).setChecked(used.effort === level).onClick(() => choose({ ...used, effort: level })));
  }
  const { left, top } = button.getBoundingClientRect();
  menu.showAtPosition({ x: left, y: top }, button.ownerDocument);
}

class ModelSuggestModal extends SuggestModal {
  constructor(app, list, onChoose) {
    super(app);
    this.list = list;
    this.onChoose = onChoose;
    this.limit = 200;
    this.emptyStateText = list.listsAll ? "No model matches." : "No model matches. You can also type a model ID in full.";
    this.setPlaceholder(`Search ${AI_PROVIDERS[list.provider].label} models…`);
  }

  getSuggestions(query) {
    return searchModels(this.list, query).slice(0, this.limit);
  }

  renderSuggestion(item, el) {
    el.createDiv({ text: item.typed ? `Use “${item.id}”` : item.name });
    if (!item.typed && item.name !== item.id) el.createEl("small", { cls: "rca-lib-muted", text: item.id });
  }

  onChooseSuggestion(item) {
    this.onChoose(item.id);
  }
}
