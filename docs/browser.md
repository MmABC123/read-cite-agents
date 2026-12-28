# Browser extension

English | [简体中文](browser.zh-CN.md) · [Back to the README](../README.md)

![The browser extension confirms a PLoS ONE paper with the registry, checks its PDF and saves it, and the reference appears in the library, where its full text is converted](../assets/demo/howto-save-from-browser.webp)

**Needs:** Google Chrome or Microsoft Edge on the same computer.

**What it's for.** On a paper's page at a publisher, click the extension: it reads the page, confirms the reference with the DOI registry, finds the PDF you have access to, checks it is the same paper, and saves both to your library. With full text on, the PDF is converted too.

**Set it up.**

1. In the settings, switch on Browser extension, reload the plugin, and click Make a pairing code.
2. Download `rca-browser.zip` from the [latest release](../../../releases/latest) and unzip it to a folder you'll keep (the extension runs from it).
3. Open `chrome://extensions` (Edge: `edge://extensions`), turn on Developer mode, click Load unpacked and choose the `rca-browser` folder.
4. Open the extension's options (its menu, or Options in its popup), paste the pairing code and click Save and test.

**Using it.** On a paper's page, click the extension's button: it shows the reference (type, authors, year, where it was published, DOI, abstract), whether the registry record confirms it, and any fields the record lacked that came from the page or OpenAlex. It also looks for the PDF (the page's link, or an open-access copy) and checks it is this paper; you can save it with the reference or leave it out. Without a PDF, save now and add it later: open the publisher's page and click again, or drag the PDF onto the reference. A reference the registries don't confirm opens in Obsidian's reference editor for you to check. On a PDF open in the browser, it opens Add from PDF in Obsidian. Obsidian must be running. To update, download the new zip, replace the folder's contents and click the reload arrow on `chrome://extensions`.

**Why the setup steps.** The extension isn't in the Chrome Web Store, so you load it in developer mode. It talks only to the plugin on your computer, and the pairing code makes sure only your extension can: web pages can't.

---

**Next:** [Word citations](word.md) · [AI apps (MCP)](ai-apps.md) · [Getting started](getting-started.md)
