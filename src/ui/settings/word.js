import { Notice, Setting } from "obsidian";
import { RENEW_WITHIN_DAYS, isCertificateTrusted } from "../../word/certificate.js";

// The Word citations module: the localhost certificate and installing the add-in. Word loads the
// task pane from https://localhost, so it needs this machine's localhost certificate trusted. The
// OS asks for confirmation; the certificate is only valid for localhost.
export function renderWordSettings(containerEl, { plugin, refresh }) {
  new Setting(containerEl).setName("Word citations").setHeading();
  const certificate = plugin.wordServer.certificate;
  const setting = new Setting(containerEl).setName("Certificate");
  if (!certificate) {
    setting.setDesc("The Word citation server is not running. Restart Obsidian, then check the developer console for errors.");
    return;
  }
  const expiry = `Valid until ${certificate.notAfter.toLocaleDateString()} (${certificate.daysLeft} days). Valid only for localhost; it can't vouch for any other website.`;
  setting.setDesc(`${expiry} Checking whether it is trusted...`);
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
  void isCertificateTrusted(certificate).then((trusted) => {
    if (trusted === null) {
      setting.setDesc(`${expiry} Trusting it from here is supported on macOS and Windows.`);
      return;
    }
    if (!trusted) {
      setting.setDesc(`${expiry} Not trusted: Word shows "The content is blocked because it isn't signed by a valid security certificate". Trust it once; your system asks you to confirm.`);
      setting.addButton((button) => run(button.setCta(), "Trust", () => plugin.wordServer.trustCertificate(), "Certificate trusted. Restart the Read Cite + Agents add-in in Word."));
      return;
    }
    const renew = certificate.daysLeft < RENEW_WITHIN_DAYS;
    setting.setDesc(`${expiry} ${renew ? "Trusted, but expiring soon: renew it." : "Trusted."}`);
    setting.addButton((button) => {
      run(button, "Renew", () => plugin.wordServer.renewCertificate(), "New certificate trusted. Restart the Read Cite + Agents add-in in Word.");
      if (renew) button.setCta();
    });
    setting.addButton((button) => run(button, "Remove trust", () => plugin.wordServer.untrustCertificate(), "Certificate no longer trusted."));
  });
}
