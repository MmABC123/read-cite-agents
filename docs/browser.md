# Browser extension

English | [简体中文](browser.zh-CN.md) · [Back to the README](../README.md)

![The browser extension confirms a PLoS ONE paper with the registry, checks its PDF and saves it, and the reference appears in the library, where its full text is converted](../assets/demo/howto-save-from-browser.webp)

**Needs:** Google Chrome or Microsoft Edge on the same computer.

**What it's for.** On a paper's page at a publisher, click the extension: it reads the page, confirms the reference with the DOI registry, finds the PDF you have access to, checks it is the same paper, and saves both to your library. With full text on, the PDF is converted too.

## Set it up

You install it once; the plugin keeps it up to date.

1. In the settings, switch on Browser extension, reload the plugin, and click **Make a pairing code**.
2. Click **Show the extension folder**. The plugin saves the extension as a folder named `rca-browser` and shows it in Finder (File Explorer on Windows).
3. Open `chrome://extensions` (Edge: `edge://extensions`), turn on Developer mode, and drag the `rca-browser` folder onto the page. You can also click Load unpacked and choose the folder: on macOS, drag it from Finder into the dialog that opens.
4. Open the extension's options (its menu, or Options in its popup), paste the pairing code and click Save and test.

Leave the folder where it is, and Developer mode on: the browser runs the extension from that folder, and turns it off without Developer mode. After an update of the plugin, the extension updates itself the next time you click it, and asks you to click again.

**If you installed it from `rca-browser.zip` before,** remove that one on `chrome://extensions`, then follow steps 2 to 4 once.

**If your browser can't open the folder** (some Linux packages keep browsers out of hidden folders), download `rca-browser.zip` from the [latest release](../../../releases/latest), unzip it to a folder of your choice and load that one. To update it, replace the folder's contents with the new zip's.

**Using it.** On a paper's page, click the extension's button: it shows the reference (type, authors, year, where it was published, DOI, abstract), whether the registry record confirms it, and any fields the record lacked that came from the page or OpenAlex. It also looks for the PDF (the page's link, or an open-access copy) and checks it is this paper; you can save it with the reference or leave it out. Without a PDF, save now and add it later: open the publisher's page and click again, or drag the PDF onto the reference. A reference the registries don't confirm opens in Obsidian's reference editor for you to check. On a PDF open in the browser, it opens Add from PDF in Obsidian. Obsidian must be running.

**Why the setup steps.** The extension isn't in the Chrome Web Store, so you load it in developer mode. It talks only to the plugin on your computer, and the pairing code makes sure only your extension can: web pages can't.

---

**Next:** [Word citations](word.md) · [AI apps (MCP)](ai-apps.md) · [Getting started](getting-started.md)
