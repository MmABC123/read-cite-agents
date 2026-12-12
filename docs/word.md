# Word citations

English | [简体中文](word.zh-CN.md) · [Back to the README](../README.md)

![Citations from the library are inserted in Word, one with two papers, and a reference list is added](../assets/demo/word-citations.webp)

**Needs:** Microsoft Word (desktop) on macOS or Windows.

**What it's for.** Cite while you write in Word: search your library from a side panel, insert citations, add the bibliography, and switch styles at any time. APA 7 and GB/T 7714 are built in, and you can add other CSL styles.

**Set it up.**

1. In the settings, turn on Word citations under Features.
2. Click Trust next to the certificate, and confirm when your system asks.
3. Sideload the add-in's manifest, which the plugin serves at `https://localhost:23121/manifest.xml`:
   - macOS: save it to `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/` and restart Word.
   - Windows: put it in a shared folder and add that folder as a trusted add-in catalog (File → Options → Trust Center → Trusted Add-in Catalogs).
4. In Word, open the add-in under Home → Add-ins.

Obsidian must be running while you cite.

**Why the setup steps.** Word only loads add-ins over a secure (HTTPS) connection, even from your own computer, so the plugin makes a certificate that is valid for `localhost` only, and your system asks you to trust it. The add-in isn't in Microsoft's store, so you install it by "sideloading": putting its small manifest file where Word looks for add-ins.

**Other citation styles.** APA 7th edition and GB/T 7714-2015 (author-date) are built in. Other styles are managed in Obsidian: download a style's `.csl` file from the [CSL style repository](https://www.zotero.org/styles) and add it under Settings → Word citations → Citation styles (it goes in `ReadCiteAgents/Styles` in your vault), which also lists what any style lacks and removes styles. The add-in only picks among them, under Style → Change…, with a preview from your references. A journal's style there often only names a parent style (such as APA); the parent must be built in or added too. A style in another language than English or Chinese needs that language's `locales-xx-XX.xml` from the [CSL locales repository](https://github.com/citation-style-language/locales), added the same way, or it falls back to English. Footnote styles aren't supported. A document keeps a copy of its style, so it still formats after the style is removed, or in a vault that doesn't have it.

![The document's citation style is switched to GB/T 7714 with a preview, and every citation and the reference list follow](../assets/demo/howto-word-style.webp)

---

**Next:** [Browser extension](browser.md) · [AI apps (MCP)](ai-apps.md) · [Getting started](getting-started.md)
