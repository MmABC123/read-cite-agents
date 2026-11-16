import { Notice, Setting } from "obsidian";
import { detectCli, testAiCli } from "../../ai/cli.js";
import { AI_PROVIDERS, AI_PROVIDER_IDS, aiProvider, providerConfig } from "../../ai/providers.js";

// The AI module: the command-line tool, the Agent's and AI search profiles' models, and the Agent's reading budget.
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
  if (plugin.isEnabled("agent")) {
    new Setting(containerEl)
      .setName("Agent reading budget")
      .setDesc("How much the Agent may read for one question in all, in estimated tokens (300000 by default). It keeps a working memory and is sent only its last two steps' reading, so this can exceed the AI's context: it caps how long and how costly one question gets.")
      .addText((text) => text
        .setValue(String(plugin.settings.agentReadBudget))
        .onChange(async (value) => {
          const parsed = Number(value);
          if (Number.isFinite(parsed) && parsed >= 5000) {
            plugin.settings.agentReadBudget = parsed;
            await plugin.saveSettings();
          }
        }));
  }
}

// Which AI command-line tool answers (chat, paper Q&A, structured tasks), with a path and model kept
// per provider.
function renderAiCliSettings(containerEl, plugin, refresh) {
  const { settings } = plugin;
  const provider = aiProvider(settings);
  const keys = provider.settingsKeys;
  const save = () => plugin.saveSettings();

  // A choice only once there is more than one.
  if (AI_PROVIDER_IDS.length > 1) new Setting(containerEl)
    .setName("Provider")
    .setDesc("The command-line tool Read Cite + Agents asks. It is used without tools: it can't read or change your vault, run commands or search the web.")
    .addDropdown((dropdown) => {
      for (const id of AI_PROVIDER_IDS) dropdown.addOption(id, AI_PROVIDERS[id].label);
      dropdown.setValue(provider.id).onChange(async (value) => {
        settings.aiProvider = value;
        await save();
        refresh();
      });
    });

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
          await save();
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
      await save();
      pathSetting.setDesc(`Found ${found.version} at ${found.command}.`);
    }));

  new Setting(containerEl)
    .setName("Model")
    .setDesc(provider.modelHelp)
    .addText((text) => text
      .setPlaceholder(provider.modelPlaceholder)
      .setValue(settings[keys.model] || "")
      .onChange(async (value) => {
        settings[keys.model] = value.trim();
        await save();
      }));

  if (plugin.isEnabled("agent")) new Setting(containerEl)
    .setName("Agent model")
    .setDesc("For Agent mode, which plans and reads over many steps, so a stronger model helps (e.g. sonnet while the model above is haiku). Empty: the model above. Ask this paper and the other AI features use the model above.")
    .addText((text) => text
      .setPlaceholder(settings[keys.model] || provider.defaultModel)
      .setValue(settings[keys.agentModel] || "")
      .onChange(async (value) => {
        settings[keys.agentModel] = value.trim();
        await save();
      }));

  if (plugin.isEnabled("searchProfiles") && keys.profileModel) new Setting(containerEl)
    .setName("AI search profile model")
    .setDesc("For AI search profiles. Making a profile is extraction from the full text, which a smaller model does well and cheaply (haiku by default). Empty: the model above.")
    .addText((text) => text
      .setPlaceholder(settings[keys.model] || provider.defaultModel)
      .setValue(settings[keys.profileModel] ?? "")
      .onChange(async (value) => {
        settings[keys.profileModel] = value.trim();
        await save();
      }));

  const testSetting = new Setting(containerEl)
    .setName("Test")
    .setDesc(`Sends one short message to ${provider.label} to check that it runs and is signed in.`)
    .addButton((button) => button.setButtonText("Test").onClick(async () => {
      button.setDisabled(true).setButtonText("Testing…");
      try {
        const { version, seconds, reply } = await testAiCli(settings);
        testSetting.setDesc(`✓ ${version} · ${providerConfig(settings, provider).model} · replied “${reply.slice(0, 40)}” in ${seconds.toFixed(1)} s`);
      } catch (error) {
        testSetting.setDesc(`✗ ${error.message}`);
      } finally {
        button.setDisabled(false).setButtonText("Test");
      }
    }));
}
