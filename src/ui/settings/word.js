import { Notice, Setting, setIcon } from "obsidian";
import { WORD_GUIDE_URL } from "../../constants.js";
import { canShowAddinFile } from "../../word/addinFile.js";
import { RENEW_WITHIN_DAYS } from "../../word/certificate.js";
import { STYLES_FOLDER, addStyleFiles, localeOfFile, pickStyleFiles, readStyleFiles, removeStyleFile } from "../../word/styles.js";
import { revealInSystem } from "../../util.js";
import { StyleAiModal } from "../styleAiModal.js";
import { FindStyleModal } from "../findStyleModal.js";

// The Word citations module: the localhost certificate and installing the add-in. Word loads the
// task pane from https://localhost, so it needs this machine's localhost certificate trusted. The
// OS asks for confirmation; the certificate is only valid for localhost.
export function renderWordSettings(containerEl, { plugin, refresh, checks }) {
  new Setting(containerEl).setName("Word citations").setHeading();
  const certificate = plugin.wordServer.certificate;
  const setting = new Setting(containerEl).setName("Certificate");
  if (!certificate) {
    setting.setDesc("The Word citation server is not running. Restart Obsidian, then check the developer console for errors.");
    renderStyleSettings(containerEl, plugin, refresh);
    return;
  }
  const expiry = `Valid until ${certificate.notAfter.toLocaleDateString()}.`;
  setting.setDesc("Checking…");
  // done: the notice, or a function of what the action returned → [notice, seconds].
  const run = (button, label, action, done) => button.setButtonText(label).onClick(async () => {
    button.setDisabled(true);
    try {
      const result = await action();
      const [message, seconds] = typeof done === "function" ? done(result) : [done, 5];
      new Notice(message, seconds * 1000);
    } catch (error) {
      new Notice(`Read Cite + Agents: ${error.message}`, 10000);
    }
    refresh();
  });
  void checks.wordTrust().then((trusted) => {
    if (trusted === null) {
      setting.setDesc(`${expiry} Trusting it from here is supported on macOS and Windows.`);
      return;
    }
    if (!trusted) {
      setting.setDesc(`Not trusted yet, so Word blocks the add-in. Trust it once (only for localhost); your system asks you to confirm. ${expiry}`);
      setting.addButton((button) => run(button.setCta(), "Trust", () => plugin.wordServer.trustCertificate(), "Certificate trusted. Restart the Read Cite + Agents add-in in Word."));
      return;
    }
    const renew = certificate.daysLeft < RENEW_WITHIN_DAYS;
    setting.setDesc(`${renew ? "Trusted, but expiring soon: renew it." : "Trusted."} ${expiry}`);
    setting.addButton((button) => {
      run(button, "Renew", () => plugin.wordServer.renewCertificate(), "New certificate trusted. Restart the Read Cite + Agents add-in in Word.");
      if (renew) button.setCta();
    });
    setting.addButton((button) => run(button, "Remove trust", () => plugin.wordServer.untrustCertificate(), "Certificate no longer trusted."));
  });
  renderAddinSetting(containerEl, plugin, run);
  renderStyleSettings(containerEl, plugin, refresh);
}

// Installing the add-in in Word is done by hand, with the Word guide: Setup guide opens it, and
// Show the add-in file saves the manifest and shows it next to where it goes (word/addinFile.js).
function renderAddinSetting(containerEl, plugin, run) {
  if (!canShowAddinFile()) return;
  const mac = process.platform === "darwin";
  new Setting(containerEl)
    .setName("Add-in in Word")
    .setDesc(`Install it once, by hand: the guide shows each step. Show the add-in file saves it and opens ${mac ? "Finder at Word's add-in folder" : "File Explorer"}, ready to ${mac ? "drag it in" : "put it in place"}.`)
    .addButton((button) => button.setButtonText("Setup guide").onClick(() => window.open(WORD_GUIDE_URL)))
    .addButton((button) => run(button.setCta(), "Show the add-in file", () => plugin.wordServer.showAddinFile(), ({ needsFolder }) => [
      mac
        ? `${needsFolder ? "Word has no wef folder yet: make one in the Documents folder Finder shows, then drag" : "Drag"} read-cite-agents.xml into the wef folder, then restart Word. The add-in is under Home → Add-ins.`
        : "Put read-cite-agents.xml in your shared add-in folder, as the Setup guide shows, then restart Word.",
      30
    ]));
}

// The citation styles, all in one card: the list Word picks from (the two built-in styles, then
// those in the vault's Styles folder, word/styles.js, each with what keeps it out of Word's list or
// what it lacks, and a button to remove it), and under it the ways to add one: find it in the official
// CSL style repository (FindStyleModal), describe it to the AI (StyleAiModal, with the AI module on),
// or add a .csl file the user has.
const BUILT_IN_STYLES = ["APA 7th edition", "GB/T 7714-2015 (author-date)"];

function renderStyleSettings(containerEl, plugin, refresh) {
  const { app } = plugin;
  const ai = plugin.isEnabled("ai");
  const setting = new Setting(containerEl)
    .setName("Citation styles")
    .setDesc("The styles Word offers under Style → Change…. Need another, or your journal's? Add it here.")
    .setClass("rca-style-setting");
  const panel = setting.descEl.createDiv({ cls: "rca-style-panel" });
  const list = panel.createDiv({ cls: "rca-style-list", attr: { role: "list" } });
  for (const label of BUILT_IN_STYLES) {
    const item = list.createDiv({ cls: "rca-style-row is-built-in", attr: { role: "listitem" } });
    item.createSpan({ text: label });
    item.createSpan({ cls: "rca-style-badge", text: "Built in" });
  }

  // Not awaited by the button: a file dialog that never opens (a click without a user gesture)
  // would leave it busy.
  const addFromFile = async () => {
    try {
      const results = await addStyleFiles(app, await pickStyleFiles());
      if (results.length === 0) return;
      const styles = await plugin.wordServer.vaultStyles();
      for (const result of results) {
        if (result.problem) {
          new Notice(`${result.name} wasn't added: ${result.problem}.`, 8000);
          continue;
        }
        const style = styles.find((candidate) => candidate.path.endsWith(`/${result.name}`));
        const verb = result.replaced ? "Replaced" : "Added";
        if (style?.problems.length) new Notice(`${verb} ${result.name}, but Word won't offer it: ${style.problems.join("; ")}.`, 10000);
        else new Notice(`${verb} ${style ? style.label : result.name}.`);
      }
    } catch (error) {
      new Notice(`Read Cite + Agents: ${error.message}`, 10000);
    }
    refresh();
  };
  const askAi = ai ? (text = "") => new StyleAiModal(plugin, { onSaved: refresh, text }).open() : null;
  const actions = panel.createDiv({ cls: "rca-style-actions" });
  const find = actions.createEl("button", { cls: "mod-cta rca-style-find" });
  setIcon(find.createSpan({ cls: "rca-style-button-icon" }), "search");
  find.createSpan({ text: "Find a style…" });
  find.onclick = () => new FindStyleModal(plugin, { onSaved: refresh, askAi }).open();
  if (ai) {
    const create = actions.createEl("button", { cls: "rca-style-add-ai" });
    setIcon(create.createSpan({ cls: "rca-style-button-icon" }), "sparkles");
    create.createSpan({ text: "New style with AI…" });
    create.onclick = () => askAi();
  }
  const fromFile = actions.createEl("button", { text: "Add .csl file…" });
  fromFile.onclick = () => void addFromFile();
  const folder = actions.createEl("button", { cls: "clickable-icon rca-style-icon-button", attr: { "aria-label": "Open the Styles folder" } });
  setIcon(folder, "folder-open");
  folder.onclick = async () => {
    try {
      if (!await app.vault.adapter.exists(STYLES_FOLDER)) await app.vault.createFolder(STYLES_FOLDER);
      revealInSystem(app, { path: STYLES_FOLDER });
    } catch (error) {
      new Notice(`Read Cite + Agents: ${error.message}`, 10000);
    }
  };
  const help = panel.createDiv({ cls: "rca-style-help" });
  help.createDiv({ text: "Find a style: search the official CSL style repository (zotero.org/styles) for a general style (Chicago, Harvard, Vancouver…) or your journal's, see it with sample references, and add it. The style it is based on and its language come with it." });
  if (ai) help.createDiv({ text: "With AI: for a style the repository lacks, or a change to one (\"APA 7, Chinese references first by pinyin\"). With Web on, it looks up the journal's reference rules. The style is checked with sample references before you save it." });
  help.createDiv({ text: "From a file: a .csl you have. If it only names a parent style (such as APA), add that too; a style in a language other than English or Chinese also needs its locales-xx-XX.xml." });

  const removable = (item, path, label) => {
    const remove = item.createEl("button", { cls: "rca-style-remove clickable-icon", attr: { "aria-label": `Remove ${label}` } });
    setIcon(remove, "trash-2");
    remove.onclick = async () => {
      try {
        await removeStyleFile(app, path);
        new Notice(`Removed ${label}.`);
      } catch (error) {
        new Notice(`Read Cite + Agents: ${error.message}`, 10000);
      }
      refresh();
    };
  };
  void Promise.resolve().then(async () => {
    const [styles, files] = await Promise.all([plugin.wordServer.vaultStyles(), readStyleFiles(app.vault)]);
    for (const style of styles) {
      const usable = style.problems.length === 0;
      const item = list.createDiv({ cls: `rca-style-row${usable ? "" : " is-unusable"}`, attr: { role: "listitem" } });
      const label = usable ? style.label : style.path.split("/").pop();
      item.createSpan({ text: label });
      const notes = usable ? [style.locale, ...style.warnings] : style.problems;
      item.createSpan({ cls: "rca-style-note", text: `${usable ? "" : "not offered: "}${notes.join("; ")}` });
      removable(item, style.path, label);
    }
    for (const { path } of files.filter((file) => localeOfFile(file.path)).sort((a, b) => a.path.localeCompare(b.path))) {
      const item = list.createDiv({ cls: "rca-style-row", attr: { role: "listitem" } });
      item.createSpan({ text: `Language ${localeOfFile(path)}` });
      item.createSpan({ cls: "rca-style-note", text: path.split("/").pop() });
      removable(item, path, path.split("/").pop());
    }
  }).catch((error) => {
    list.createDiv({ cls: "rca-style-row is-unusable", text: `Couldn't read the Styles folder: ${error.message}` });
  });
}
