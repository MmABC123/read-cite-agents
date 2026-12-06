import { Notice, Setting, setIcon } from "obsidian";
import { RENEW_WITHIN_DAYS } from "../../word/certificate.js";
import { STYLES_FOLDER, addStyleFiles, localeOfFile, pickStyleFiles, readStyleFiles, removeStyleFile } from "../../word/styles.js";
import { revealInSystem } from "../../util.js";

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
  const run = (button, label, action, done) => button.setButtonText(label).onClick(async () => {
    button.setDisabled(true);
    try {
      await action();
      new Notice(done);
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
  renderStyleSettings(containerEl, plugin, refresh);
}

// The citation styles in the vault's Styles folder (word/styles.js): added and removed here, each
// listed with what keeps it out of Word's list or what it lacks. Word only picks among them.
function renderStyleSettings(containerEl, plugin, refresh) {
  const { app } = plugin;
  const setting = new Setting(containerEl)
    .setName("Citation styles")
    .setDesc("APA 7th edition and GB/T 7714-2015 are built in. Add other CSL styles here, downloaded from zotero.org/styles; Word then offers them under Style → Change…. A journal's style there often names a parent style, which must be added too. A style in a language other than English or Chinese also needs its locales-xx-XX.xml from the CSL locales repository.");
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
  setting.addButton((button) => button.setButtonText("Add from file…").setCta().onClick(() => {
    void addFromFile();
  }));
  setting.addExtraButton((button) => button.setIcon("folder-open").setTooltip("Open the Styles folder").onClick(async () => {
    try {
      if (!await app.vault.adapter.exists(STYLES_FOLDER)) await app.vault.createFolder(STYLES_FOLDER);
      revealInSystem(app, { path: STYLES_FOLDER });
    } catch (error) {
      new Notice(`Read Cite + Agents: ${error.message}`, 10000);
    }
  }));
  const list = setting.descEl.createEl("ul", { cls: "rca-style-list" });
  const removable = (item, path, label) => {
    const remove = item.createEl("button", { cls: "rca-style-remove clickable-icon", attr: { "aria-label": `Remove ${label}` } });
    setIcon(remove, "trash-2");
    remove.addEventListener("click", async () => {
      try {
        await removeStyleFile(app, path);
        new Notice(`Removed ${label}.`);
      } catch (error) {
        new Notice(`Read Cite + Agents: ${error.message}`, 10000);
      }
      refresh();
    });
  };
  void Promise.resolve().then(async () => {
    const [styles, files] = await Promise.all([plugin.wordServer.vaultStyles(), readStyleFiles(app.vault)]);
    for (const style of styles) {
      const usable = style.problems.length === 0;
      const item = list.createEl("li", { cls: usable ? "" : "is-unusable" });
      const label = usable ? style.label : style.path.split("/").pop();
      item.createSpan({ text: label });
      const notes = usable ? [style.locale, ...style.warnings] : style.problems;
      item.createSpan({ cls: "rca-style-note", text: ` — ${usable ? "" : "not offered: "}${notes.join("; ")}` });
      removable(item, style.path, label);
    }
    for (const { path } of files.filter((file) => localeOfFile(file.path)).sort((a, b) => a.path.localeCompare(b.path))) {
      const item = list.createEl("li");
      item.createSpan({ text: `Language ${localeOfFile(path)}` });
      item.createSpan({ cls: "rca-style-note", text: ` — ${path.split("/").pop()}` });
      removable(item, path, path.split("/").pop());
    }
  }).catch((error) => {
    list.createEl("li", { cls: "is-unusable", text: `Couldn't read the Styles folder: ${error.message}` });
  });
}
