import { Modal, Notice, Setting } from "obsidian";
import { MANAGE_USAGE_URL } from "../../ai/chatgpt.js";
import { detectCli, testAiCli } from "../../ai/cli.js";
import { AI_PROVIDERS, AI_PROVIDER_IDS, aiProvider, providerConfig } from "../../ai/providers.js";
import { busyButton, showBusy } from "../busy.js";

// The AI section: which AI answers, its account or command, and Test. The models are under Advanced
// (renderModelSettings).
export function renderAiSettings(containerEl, { plugin, refresh, checks }) {
  const { settings } = plugin;
  const provider = aiProvider(settings);
  new Setting(containerEl).setName("AI").setHeading();

  // A choice only once there is more than one.
  if (AI_PROVIDER_IDS.length > 1) new Setting(containerEl)
    .setName("AI provider")
    .setDesc("None of them can read or change your vault.")
    .addDropdown((dropdown) => {
      for (const id of AI_PROVIDER_IDS) dropdown.addOption(id, AI_PROVIDERS[id].label);
      dropdown.setValue(provider.id).onChange(async (value) => {
        settings.aiProvider = value;
        await plugin.saveSettings();
        refresh();
      });
    });

  if (provider.account) renderChatGptAccount(containerEl, plugin, refresh, checks);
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

// The main and fast models, each with an effort, kept per provider (under Advanced).
export function renderModelSettings(containerEl, { plugin, checks }) {
  const { settings } = plugin;
  const provider = aiProvider(settings);
  const keys = provider.settingsKeys;
  const save = () => plugin.saveSettings();
  new Setting(containerEl).setName("Models").setHeading();

  const tier = ({ name, desc, role, modelKey, effortKey, defaultModel }) => {
    const setting = new Setting(containerEl).setName(name).setDesc(desc);
    if (provider.account) setting.addDropdown((dropdown) => {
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
    else setting.addText((text) => text
      .setPlaceholder(defaultModel)
      .setValue(settings[modelKey] || "")
      .onChange(async (value) => {
        settings[modelKey] = value.trim();
        await save();
      }));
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
    desc: "Answers: the Agent, Ask this paper, Reference AI help. Higher effort thinks longer and uses more of your plan.",
    modelKey: keys.model,
    effortKey: keys.effort,
    defaultModel: provider.defaultModel
  });
  if (plugin.isEnabled("agent") || plugin.isEnabled("searchProfiles")) tier({
    name: "Fast model",
    desc: "Reading many papers: the Agent reading each paper it chose, and AI search profiles.",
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
