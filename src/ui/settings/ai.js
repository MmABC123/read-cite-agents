import { Modal, Notice, Setting } from "obsidian";
import { MANAGE_USAGE_URL } from "../../ai/chatgpt.js";
import { detectCli, testAiCli } from "../../ai/cli.js";
import { AI_PROVIDERS, AI_PROVIDER_IDS, aiProvider, providerConfig } from "../../ai/providers.js";

// The AI module: Claude Code or ChatGPT, and the main and fast models.
export function renderAiSettings(containerEl, { plugin, refresh }) {
  new Setting(containerEl).setName("AI").setHeading();
  renderAiCliSettings(containerEl, plugin, refresh);

  new Setting(containerEl)
    .setName("AI context window")
    .setDesc("The AI model's context window, in tokens, for the usage line under each answer (how much of it the largest prompt took). Claude Code reports it itself; this is used when the AI doesn't.")
    .addText((text) => text
      .setValue(String(plugin.settings.aiContextWindow))
      .onChange(async (value) => {
        const parsed = Number(value);
        if (Number.isFinite(parsed) && parsed >= 1000) {
          plugin.settings.aiContextWindow = parsed;
          await plugin.saveSettings();
        }
      }));
}

// Which AI answers (chat, paper Q&A, structured tasks), with its path or account and models kept per
// provider.
function renderAiCliSettings(containerEl, plugin, refresh) {
  const { settings } = plugin;
  const provider = aiProvider(settings);
  const keys = provider.settingsKeys;
  const save = () => plugin.saveSettings();

  // A choice only once there is more than one.
  if (AI_PROVIDER_IDS.length > 1) new Setting(containerEl)
    .setName("AI")
    .setDesc("Claude Code: the command-line tool, signed in with your Anthropic account. ChatGPT: your ChatGPT plan, after you continue with ChatGPT below. Either way the AI can't read or change your vault or run commands, and searches the web only where a chat's web switch is on. Each keeps its own models.")
    .addDropdown((dropdown) => {
      for (const id of AI_PROVIDER_IDS) dropdown.addOption(id, AI_PROVIDERS[id].label);
      dropdown.setValue(provider.id).onChange(async (value) => {
        settings.aiProvider = value;
        await save();
        refresh();
      });
    });

  if (provider.account) renderChatGptAccount(containerEl, plugin, refresh);
  else renderCliPath(containerEl, plugin, provider);

  // Two tiers, each a model and an effort, described by the features (switched on) that use them.
  const uses = (parts) => parts.filter(([id]) => plugin.isEnabled(id)).map(([, text]) => text);
  const tier = ({ name, intro, used, role, modelKey, effortKey, defaultModel }) => {
    const desc = `${intro} ${used.length ? `Used by ${used.join(", ")}.` : "No feature that uses it is switched on."} ${provider.modelHelp} Effort: how long it thinks before answering; higher is slower and uses more of your plan.`;
    const setting = new Setting(containerEl).setName(name).setDesc(desc);
    if (provider.account) setting.addDropdown((dropdown) => {
      const current = settings[modelKey] || defaultModel;
      dropdown.addOption(current, current).setValue(current).onChange(async (value) => {
        settings[modelKey] = value;
        await save();
      });
      // The models this ChatGPT account may use, once known.
      void plugin.chatgpt.status().then((status) => (status?.planUsage ? plugin.chatgpt.models() : [])).then((models) => {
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
      for (const level of provider.efforts) dropdown.addOption(level, level === standard ? `${level} (default)` : level);
      dropdown.setValue(providerConfig(settings, provider, { role }).effort).onChange(async (value) => {
        settings[effortKey] = value;
        await save();
      });
    });
  };

  tier({
    name: "Main model",
    intro: "For work that needs judgement.",
    used: uses([["agent", "the Agent (choosing papers from the whole library, and the answer)"], ["paperChat", "Ask this paper"], ["referenceAi", "Reference AI help"]]),
    modelKey: keys.model,
    effortKey: keys.effort,
    defaultModel: provider.defaultModel
  });
  if (plugin.isEnabled("agent") || plugin.isEnabled("searchProfiles")) tier({
    name: "Fast model",
    intro: "For pulling what matters out of one full text, done many times over, where a smaller model does well and costs less.",
    used: uses([["agent", "the Agent (reading each paper it chose, up to 40 per question)"], ["searchProfiles", "AI search profiles"]]),
    role: "fast",
    modelKey: keys.fastModel,
    effortKey: keys.fastEffort,
    defaultModel: provider.defaultFastModel
  });

  const testSetting = new Setting(containerEl)
    .setName("Test")
    .setDesc(`Sends one short message to ${provider.label} to check that it runs and is signed in.`)
    .addButton((button) => button.setButtonText("Test").onClick(async () => {
      button.setDisabled(true).setButtonText("Testing…");
      try {
        const { version, seconds, reply } = await testAiCli(settings);
        const { model, effort } = providerConfig(settings, provider);
        testSetting.setDesc(`✓ ${version} · ${model}${effort ? ` (${effort})` : ""} · replied “${reply.slice(0, 40)}” in ${seconds.toFixed(1)} s`);
      } catch (error) {
        testSetting.setDesc(`✗ ${error.message}`);
      } finally {
        button.setDisabled(false).setButtonText("Test");
      }
    }));
}

// The command-line tool's path, with Detect.
function renderCliPath(containerEl, plugin, provider) {
  const { settings } = plugin;
  const keys = provider.settingsKeys;
  let pathInput = null;
  const pathSetting = new Setting(containerEl)
    .setName("CLI path")
    .setDesc(`The ${provider.label} command or its full path. Detect looks in the usual install locations.`)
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
      button.setDisabled(true).setButtonText("Detecting…");
      const found = await detectCli(provider, providerConfig(settings, provider).command);
      button.setDisabled(false).setButtonText("Detect");
      if (!found) {
        new Notice(`${provider.label} was not found. Install it, or enter its full path.`, 8000);
        return;
      }
      settings[keys.command] = found.command;
      pathInput.setValue(found.command);
      await plugin.saveSettings();
      pathSetting.setDesc(`Found ${found.version} at ${found.command}.`);
    }));
}

// The ChatGPT account: Continue with ChatGPT, or who is signed in, Manage usage and Sign out.
function renderChatGptAccount(containerEl, plugin, refresh) {
  const setting = new Setting(containerEl).setName("ChatGPT account");
  const show = async () => {
    setting.clear();
    setting.setName("ChatGPT account");
    const status = await plugin.chatgpt.status().catch(() => null);
    if (!status) {
      setting.setDesc("Use your ChatGPT plan for the AI features. Read Cite + Agents has no charges of its own: what it asks counts against your plan, and you can set a limit for it in ChatGPT's settings.");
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
    setting.setName("ChatGPT account").setDesc("Finish signing in in your browser…");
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
      await show();
    }
  };
  void show();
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
