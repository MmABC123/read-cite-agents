import { Modal, Notice, Setting } from "obsidian";
import { API_KEY_SERVICES, MANAGE_USAGE_URL } from "../../ai/chatgpt.js";
import { detectCli, testAiCli } from "../../ai/cli.js";
import { AI_KINDS, AI_PROVIDERS, aiKind, aiProvider, providerConfig } from "../../ai/providers.js";
import { busyButton, showBusy } from "../busy.js";

// The AI section: which AI answers, its account or command, and Test. The models are under Advanced
// (renderModelSettings).
export function renderAiSettings(containerEl, { plugin, refresh, checks }) {
  const { settings } = plugin;
  const provider = aiProvider(settings);
  new Setting(containerEl).setName("AI").setHeading();

  // Two steps: the kind (a ChatGPT plan, an API key, a command-line tool), then, where a kind has
  // more than one, which service or tool.
  const kind = aiKind(provider.id);
  const choose = async (id) => {
    settings.aiProvider = id;
    await plugin.saveSettings();
    refresh();
  };
  new Setting(containerEl)
    .setName("Connect with")
    .setDesc("Which AI answers. None of them can read or change your vault.")
    .addDropdown((dropdown) => {
      for (const option of AI_KINDS) dropdown.addOption(option.id, option.label);
      dropdown.setValue(kind.id).onChange((value) => choose(AI_KINDS.find((option) => option.id === value).providers[0]));
    });
  if (kind.providers.length > 1) new Setting(containerEl)
    .setName(kind.choice)
    .setDesc(kind.id === "key" ? "Paid per use on your account there. OpenRouter offers many companies' models with one key." : "Installed on this computer and signed in with its own account.")
    .addDropdown((dropdown) => {
      for (const id of kind.providers) dropdown.addOption(id, AI_PROVIDERS[id].label);
      dropdown.setValue(provider.id).onChange((value) => choose(value));
    });

  if (provider.apiKey) {
    renderApiKey(containerEl, plugin, provider, refresh, checks);
    // With an API key the model is part of the choice (OpenRouter has hundreds), so its fields are
    // here rather than under Advanced.
    renderModelTiers(containerEl, { plugin, checks });
  }
  else if (provider.account) renderChatGptAccount(containerEl, plugin, refresh, checks);
  else renderCliPath(containerEl, plugin, provider, checks);

  const testSetting = new Setting(containerEl)
    .setName("Test")
    .setDesc(`Sends ${provider.label} one short message.`)
    .addButton((button) => button.setButtonText("Test").onClick(async () => {
      const done = busyButton(button.buttonEl, "Testing…");
      try {
        const { version, seconds, reply } = await testAiCli(settings);
        const { model, effort } = providerConfig(settings, provider);
        testSetting.setDesc(`✓ ${version} · ${model}${effort ? ` (${effort})` : ""} · replied “${reply.slice(0, 40)}” in ${seconds.toFixed(1)} s`);
      } catch (error) {
        testSetting.setDesc(`✗ ${error.message}`);
      } finally {
        done();
      }
    }));
}

// The main and fast models, each with an effort, kept per provider (under Advanced; with an API key,
// in the AI section instead).
export function renderModelSettings(containerEl, context) {
  if (aiProvider(context.plugin.settings).apiKey) return;
  new Setting(containerEl).setName("Models").setHeading();
  renderModelTiers(containerEl, context);
}

function renderModelTiers(containerEl, { plugin, checks }) {
  const { settings } = plugin;
  const provider = aiProvider(settings);
  const keys = provider.settingsKeys;
  const save = () => plugin.saveSettings();
  // With an API key, the service's usable models are offered as the model ID is typed.
  let listId = "";
  if (provider.apiKey) {
    listId = `rca-models-${provider.id}`;
    const list = containerEl.createEl("datalist", { attr: { id: listId } });
    void checks.apiModels().then((models) => {
      for (const model of models) list.createEl("option", { attr: { value: model.id, label: model.name } });
    });
  }

  const tier = ({ name, desc, role, modelKey, effortKey, defaultModel }) => {
    const setting = new Setting(containerEl).setName(name).setDesc(desc);
    if (provider.id === "chatgpt") setting.addDropdown((dropdown) => {
      const current = settings[modelKey] || defaultModel;
      dropdown.addOption(current, current).setValue(current).onChange(async (value) => {
        settings[modelKey] = value;
        await save();
      });
      // The models this ChatGPT account may use, once known.
      void checks.chatgpt().then((status) => (status?.planUsage ? plugin.chatgpt.models() : [])).then((models) => {
        if (!models.length) return;
        dropdown.selectEl.empty();
        if (!models.some((model) => model.id === current)) dropdown.addOption(current, `${current} (not in your plan's list)`);
        for (const model of models) dropdown.addOption(model.id, model.name);
        dropdown.setValue(current);
      }).catch(() => {});
    });
    else setting.addText((text) => {
      if (listId) text.inputEl.setAttribute("list", listId);
      text
        .setPlaceholder(defaultModel)
        .setValue(settings[modelKey] || "")
        .onChange(async (value) => {
          settings[modelKey] = value.trim();
          await save();
        });
    });
    if (provider.efforts) setting.addDropdown((dropdown) => {
      const standard = provider.defaultEffort;
      for (const level of provider.efforts) dropdown.addOption(level, level === standard ? `${level} effort (default)` : `${level} effort`);
      dropdown.setValue(providerConfig(settings, provider, { role }).effort).onChange(async (value) => {
        settings[effortKey] = value;
        await save();
      });
    });
  };

  tier({
    name: "Main model",
    desc: `Answers: the Agent, Ask this paper, Reference AI help. Higher effort thinks longer and uses more of your plan or API credit.${provider.apiKey ? ` ${provider.modelHelp} Empty: ${provider.defaultModel}.` : ""}`,
    modelKey: keys.model,
    effortKey: keys.effort,
    defaultModel: provider.defaultModel
  });
  if (plugin.isEnabled("agent") || plugin.isEnabled("searchProfiles")) tier({
    name: "Fast model",
    desc: `Reading many papers: the Agent reading each paper it chose, and AI search profiles.${provider.apiKey ? ` Empty: ${provider.defaultFastModel}.` : ""}`,
    role: "fast",
    modelKey: keys.fastModel,
    effortKey: keys.fastEffort,
    defaultModel: provider.defaultFastModel
  });
}

// The command-line tool's path, with Detect.
function renderCliPath(containerEl, plugin, provider, checks) {
  const { settings } = plugin;
  const keys = provider.settingsKeys;
  let pathInput = null;
  const pathSetting = new Setting(containerEl)
    .setName("CLI path")
    .setDesc("Checking…")
    .addText((text) => {
      pathInput = text;
      text
        .setPlaceholder(provider.candidates()[0] || provider.defaultCommand)
        .setValue(settings[keys.command] || "")
        .onChange(async (value) => {
          settings[keys.command] = value.trim();
          await plugin.saveSettings();
        });
    })
    .addButton((button) => button.setButtonText("Detect").onClick(async () => {
      const done = busyButton(button.buttonEl, "Detecting…");
      const found = await detectCli(provider, providerConfig(settings, provider).command);
      done();
      if (!found) {
        new Notice(`${provider.label} was not found. Install it, or enter its full path.`, 8000);
        return;
      }
      settings[keys.command] = found.command;
      pathInput.setValue(found.command);
      await plugin.saveSettings();
      pathSetting.setDesc(`Found ${found.version} at ${found.command}.`);
    }));
  void checks.cli().then((found) => {
    pathSetting.setDesc(found ? `Found ${found.version} at ${found.command}.` : `${provider.label} wasn't found. Install it, or enter its full path.`);
  });
}

// The ChatGPT account: Continue with ChatGPT, or who is signed in, Manage usage and Sign out.
function renderChatGptAccount(containerEl, plugin, refresh, checks) {
  const setting = new Setting(containerEl).setName("ChatGPT account");
  const show = (status) => {
    setting.clear();
    setting.setName("ChatGPT account");
    if (!status) {
      setting.setDesc("Uses your ChatGPT plan. Read Cite + Agents charges nothing itself; you can limit its use in ChatGPT's settings.");
      setting.addButton((button) => button.setButtonText("Continue with ChatGPT").setCta().onClick(() => signIn()));
      return;
    }
    setting.setDesc(status.planUsage
      ? `Signed in as ${status.email || "your ChatGPT account"}. Using your ChatGPT plan.`
      : `Signed in as ${status.email || "your ChatGPT account"}, but using your plan wasn't allowed. Sign out, continue with ChatGPT again and allow it.`);
    setting.addButton((button) => button.setButtonText("Manage usage").onClick(() => window.open(MANAGE_USAGE_URL)));
    setting.addButton((button) => button.setButtonText("Sign out").onClick(async () => {
      button.setDisabled(true);
      const { revoked } = await plugin.chatgpt.signOut();
      new Notice(revoked ? "Signed out of ChatGPT." : "Signed out here, but ChatGPT couldn't be reached to confirm it. You can disconnect Read Cite + Agents in ChatGPT's settings.", 8000);
      refresh();
    }));
  };
  const signIn = async () => {
    const controller = new AbortController();
    setting.clear();
    setting.setName("ChatGPT account");
    showBusy(setting.descEl, "Finish signing in in your browser…");
    setting.addButton((button) => button.setButtonText("Cancel").onClick(() => controller.abort()));
    try {
      const status = await plugin.chatgpt.signIn({ signal: controller.signal });
      if (status.planUsage && !plugin.settings.chatgptWelcomed) {
        plugin.settings.chatgptWelcomed = true;
        await plugin.saveSettings();
        new PlanWelcomeModal(plugin.app).open();
      }
      refresh();
    } catch (error) {
      if (error.name !== "AbortError") new Notice(error.message, 10000);
      show(await plugin.chatgpt.status().catch(() => null));
    }
  };
  setting.setDesc("Checking…");
  void checks.chatgpt().then(show);
}

// The service's API key: a field to enter it, or which key is saved, Usage and Remove. The key goes
// to the keychain (main.js), never into the settings.
function renderApiKey(containerEl, plugin, provider, refresh, checks) {
  const service = API_KEY_SERVICES[provider.id];
  const account = plugin.apiKeys[provider.id];
  const name = `${service.label} API key`;
  const setting = new Setting(containerEl).setName(name);
  const show = (status) => {
    setting.clear();
    setting.setName(name);
    if (status) {
      setting.setDesc(`Key …${status.keyEnd} is saved in Obsidian's keychain, not in your vault. Paid per use on your ${service.label} account; the line under each answer shows the tokens it used.`);
      setting.addButton((button) => button.setButtonText("Usage").onClick(() => window.open(service.usageUrl)));
      setting.addButton((button) => button.setButtonText("Remove").onClick(async () => {
        await account.removeKey();
        new Notice(`The ${name} was removed.`);
        refresh();
      }));
      return;
    }
    let value = "";
    setting.setDesc("");
    setting.descEl.createSpan({ text: provider.id === "openai" ? "Paid per use on your OpenAI API account, separate from a ChatGPT plan. " : "Paid per use from the credit on your OpenRouter account. " });
    setting.descEl.createEl("a", { text: "Create a key", href: service.keysUrl });
    setting.descEl.createSpan({ text: ". It is kept in Obsidian's keychain, not in your vault." });
    setting.addText((text) => {
      text.inputEl.type = "password";
      text.inputEl.autocomplete = "off";
      text.setPlaceholder("sk-…").onChange((input) => {
        value = input;
      });
    });
    setting.addButton((button) => button.setButtonText("Save").setCta().onClick(async () => {
      try {
        await account.setKey(value);
        refresh();
      } catch (error) {
        new Notice(error.message, 10000);
      }
    }));
  };
  setting.setDesc("Checking…");
  void checks.apiKey().then(show);
}

// Shown once, after the first sign-in that allows plan usage (OpenAI's guidelines for apps).
class PlanWelcomeModal extends Modal {
  onOpen() {
    this.setTitle("You're using your ChatGPT plan");
    this.contentEl.createEl("p", { text: "The AI features of Read Cite + Agents now use your ChatGPT plan. You can see and limit this usage in ChatGPT's settings." });
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText("Manage usage").onClick(() => window.open(MANAGE_USAGE_URL)))
      .addButton((button) => button.setButtonText("Got it").setCta().onClick(() => this.close()));
  }

  onClose() {
    this.contentEl.empty();
  }
}
