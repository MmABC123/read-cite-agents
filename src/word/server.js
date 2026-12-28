import { Notice } from "obsidian";
import * as https from "https";
import addinFiles from "rca:word-addin";
import { CITATION_SERVER_PORT, REFERENCE_ITEMS_FOLDER } from "../constants.js";
import { literatureToCsl } from "../literature/csl.js";
import { addedTime, filterLiteratureEntries, formatCreatorsShort } from "../literature/entries.js";
import { filesInFolder } from "../paths.js";
import { showAddinFile } from "./addinFile.js";
import { RENEW_WITHIN_DAYS, ensureCertificate, isCertificateTrusted, trustCertificate, untrustCertificate } from "./certificate.js";
import { contentTypeFor, sendJson } from "./http.js";
import { builtInStyles, collectStyles, readStyleFiles } from "./styles.js";

// The https://localhost server the Word add-in talks to, and the certificate it needs trusted.
export class WordServer {
  constructor(plugin) {
    this.plugin = plugin;
    this.server = null;
    this.certificate = null;
    this.portInUse = false;
  }

  get running() {
    return Boolean(this.server?.listening);
  }

  stop() {
    this.server?.close();
  }

  // Serves the Word task pane and the literature library on https://localhost, the way Zotero's
  // Word plugin talks to a running Zotero.
  async start() {
    this.portInUse = false;
    let certificate;
    try {
      certificate = await ensureCertificate();
    } catch (error) {
      console.warn("[Read Cite + Agents] Word citation server not started: no certificate", error);
      return;
    }
    this.certificate = certificate;
    this.server = https.createServer({ key: certificate.key, cert: certificate.cert }, (request, response) => {
      this.handleRequest(request, response)
        .catch((error) => sendJson(response, 500, { error: error.message || String(error) }));
    });
    this.server.on("error", (error) => {
      this.server = null;
      // Usually the plugin in another open vault: only one vault at a time can serve Word.
      this.portInUse = error.code === "EADDRINUSE";
      if (this.portInUse) {
        new Notice(`Read Cite + Agents: Word citations are off in this vault. Port ${CITATION_SERVER_PORT} is in use, most likely by the plugin in another open vault; close that vault and reload the plugin to use this one in Word.`, 8000);
        return;
      }
      console.warn("[Read Cite + Agents] Word citation server failed", error);
      new Notice(`Read Cite + Agents Word citation server could not start: ${error.message}`, 8000);
    });
    this.server.listen(CITATION_SERVER_PORT, "127.0.0.1");
    void this.warnAboutCertificate(certificate);
  }

  // Only for users who trusted a certificate before: everyone else may never use Word.
  async warnAboutCertificate(certificate) {
    const trusted = this.plugin.settings.wordCertificateFingerprint;
    if (!trusted) return;
    const where = "Settings → Read Cite + Agents → Word citations";
    if (trusted !== certificate.fingerprint) {
      new Notice(`Read Cite + Agents: the Word certificate expired and was replaced. Trust the new one in ${where}.`, 15000);
    } else if (certificate.daysLeft < RENEW_WITHIN_DAYS) {
      new Notice(`Read Cite + Agents: the Word certificate expires in ${certificate.daysLeft} days. Renew it in ${where}.`, 15000);
    } else if (await isCertificateTrusted(certificate) === false) {
      new Notice(`Read Cite + Agents: the Word certificate is no longer trusted, so Word can't load the add-in. Trust it again in ${where}.`, 15000);
    }
  }

  async trustCertificate() {
    await trustCertificate(this.certificate);
    this.plugin.settings.wordCertificateFingerprint = this.certificate.fingerprint;
    await this.plugin.saveSettings();
  }

  // Removes the old certificate's trust, then serves and trusts a new one.
  async renewCertificate() {
    if (this.certificate) await untrustCertificate(this.certificate);
    this.certificate = await ensureCertificate({ renew: true });
    this.server?.setSecureContext({ key: this.certificate.key, cert: this.certificate.cert });
    await this.trustCertificate();
  }

  // The add-in's manifest, as served at /manifest.xml.
  manifestXml(files = addinFiles) {
    const [encoding, data] = files["manifest.xml"];
    return Buffer.from(data, encoding).toString("utf8");
  }

  // Saves the manifest and shows it for the user to install (word/addinFile.js).
  showAddinFile() {
    return showAddinFile(this.manifestXml());
  }

  async untrustCertificate() {
    await untrustCertificate(this.certificate);
    this.plugin.settings.wordCertificateFingerprint = "";
    await this.plugin.saveSettings();
  }

  // The citation styles in the vault's Styles folder, each usable or with its problem (styles.js).
  async vaultStyles(files = addinFiles) {
    return collectStyles(await readStyleFiles(this.plugin.app.vault), builtInStyles(files));
  }

  // The Word task pane's API: GET only. No response has CORS headers, so other web pages can't read
  // anything from it. The task pane's own files come from main.js (esbuild.addins.mjs), not the plugin
  // folder: a plugin installed from the community list has only main.js, manifest.json and styles.css.
  async handleRequest(request, response, files = addinFiles) {
    // A page whose domain resolves to 127.0.0.1 (DNS rebinding) would send its own name here.
    const host = String(request.headers.host || "").toLowerCase();
    if (host !== `localhost:${CITATION_SERVER_PORT}` && host !== `127.0.0.1:${CITATION_SERVER_PORT}`) {
      return sendJson(response, 421, { error: "Unknown host" });
    }
    const url = new URL(request.url, `https://localhost:${CITATION_SERVER_PORT}`);
    if (request.method !== "GET") return sendJson(response, 405, { error: "Method not allowed" });
    if (url.pathname === "/api/ping") {
      // The vault's name, so the add-in shows which library it reads (one vault serves Word at a time).
      return sendJson(response, 200, { ok: true, vault: this.plugin.app.vault.getName?.() || "", references: this.plugin.getLiteratureEntries().length });
    }
    const summary = (entry) => ({
      citekey: entry.citekey,
      title: entry.title,
      authors: formatCreatorsShort(entry),
      year: entry.year,
      container: entry.container,
      evidence: entry.evidence
    });
    if (url.pathname === "/api/search") {
      const matches = filterLiteratureEntries(this.plugin.getLiteratureEntries(), url.searchParams.get("q") || "")
        .sort((a, b) => (b.year || 0) - (a.year || 0) || a.citekey.localeCompare(b.citekey))
        .slice(0, 40);
      return sendJson(response, 200, matches.map(summary));
    }
    // The references added to the library most recently (by "date-added", see addedTime), for the
    // task pane's empty search box.
    if (url.pathname === "/api/recent") {
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 5, 1), 20);
      const created = (entry) => entry.file?.stat?.ctime || 0;
      const recent = this.plugin.getLiteratureEntries()
        .sort((a, b) => addedTime(b) - addedTime(a) || created(b) - created(a))
        .slice(0, limit);
      return sendJson(response, 200, recent.map(summary));
    }
    if (url.pathname === "/api/items") {
      const keys = new Set((url.searchParams.get("keys") || "").split(",").map((key) => key.trim()).filter(Boolean));
      const items = filesInFolder(this.plugin.app.vault, REFERENCE_ITEMS_FOLDER, ["md"])
        .map((file) => this.plugin.app.metadataCache.getFileCache(file)?.frontmatter)
        .filter((frontmatter) => frontmatter && keys.has(String(frontmatter.citekey)))
        .map(literatureToCsl);
      return sendJson(response, 200, items);
    }
    // The styles in the vault's Styles folder that the task pane can use (styles.js), and one of
    // them ready to render: a dependent style comes with its parent's XML.
    if (url.pathname === "/api/styles" || url.pathname === "/api/style") {
      const usable = (await this.vaultStyles(files)).filter((style) => style.problems.length === 0);
      if (url.pathname === "/api/styles") return sendJson(response, 200, usable.map(({ id, label, locale }) => ({ id, label, locale })));
      const style = usable.find((candidate) => candidate.id === url.searchParams.get("id"));
      if (!style) return sendJson(response, 404, { error: "No such style in the Styles folder" });
      const { id, label, locale, apa, xml, localeXml } = style;
      return sendJson(response, 200, { id, label, locale, apa, xml, localeXml });
    }
    const relative = url.pathname === "/" ? "taskpane.html" : decodeURIComponent(url.pathname.slice(1));
    if (!Object.hasOwn(files, relative)) return sendJson(response, 404, { error: "Not found" });
    const [encoding, data] = files[relative];
    response.writeHead(200, { "Content-Type": contentTypeFor(relative), "Cache-Control": "no-cache" });
    response.end(Buffer.from(data, encoding));
  }
}
