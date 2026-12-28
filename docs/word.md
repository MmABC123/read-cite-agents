# Word citations

English | [简体中文](word.zh-CN.md) · [Back to the README](../README.md)

![Citations from the library are inserted in Word, one with two papers, and a reference list is added](../assets/demo/word-citations.webp)

**Needs:** Microsoft Word (desktop) on macOS or Windows.

**What it's for.** Cite while you write in Word: search your library from a side panel, insert citations, add the bibliography, and switch styles at any time. APA 7 and GB/T 7714 are built in, and you can add other CSL styles.

## Install the add-in

You do this once. Obsidian must be running while you cite.

1. In the settings, switch on Word citations and reload the plugin.
2. Click **Trust** next to the certificate, and confirm when your system asks.
3. Click **Show the add-in file** next to Add-in in Word. The plugin saves the add-in as `read-cite-agents.xml` and shows it in Finder (on Windows, File Explorer).

   ![Under Word citations in the settings: Setup guide opens this page, and Show the add-in file shows the add-in](../assets/setup/word-settings.png)

4. **On macOS,** Finder also opens Word's add-in folder, `wef`. Drag `read-cite-agents.xml` into it. If Finder opened a `Documents` folder instead, Word hasn't made `wef` yet: make a folder named `wef` there and drag the file into it. If `wef` already has a `manifest.xml` you saved from this plugin before, delete it, or the add-in is listed twice.

   ![Finder: read-cite-agents.xml is dragged from its folder into Word's wef folder](../assets/setup/word-finder.png)

   **On Windows,** make a folder for add-ins (for example `C:\Word add-ins`), share it (right-click → Properties → Sharing → Share), and put `read-cite-agents.xml` in it. In Word, go to File → Options → Trust Center → Trust Center Settings → Trusted Add-in Catalogs, add the folder's network path (such as `\\YOUR-PC\Word add-ins`), tick Show in Menu, and click OK.

5. Restart Word. Open a document, then Home → **Add-ins**, and pick Read Cite + Agents (on Windows, under Shared Folder).

   ![Word's Home tab, with the Add-ins button](../assets/setup/word-addins.png)

**Why these steps.** Word only loads add-ins over a secure (HTTPS) connection, even from your own computer, so the plugin makes a certificate that is valid for `localhost` only, and your system asks you to trust it. The add-in isn't in Microsoft's store, so it is "sideloaded": its small manifest file goes where Word looks for add-ins. Recent macOS doesn't let other apps into Word's folder, so you put it there yourself. To remove the add-in, delete the file and restart Word. The plugin also serves the manifest at `https://localhost:23121/manifest.xml`.

**Other citation styles.** APA 7th edition and GB/T 7714-2015 (author-date) are built in. Every other style is added and managed in Obsidian, under Settings → Word citations → Citation styles; the add-in only picks among them, under Style → Change…, with a preview from your references.

- **Find a style:** click **Find a style…** and type a style (Chicago author-date, Harvard, Vancouver, GB/T 7714 numeric) or your journal's name. The plugin searches the official [CSL style repository](https://www.zotero.org/styles), over 10,000 styles, and lists what matches, widely used styles first. Pick one: the plugin downloads it and shows it with made-up sample references, so you see what it does before you add it. **Add style** adds it with what it needs: the general style a journal's style is based on, and its language file when it isn't English or Chinese.
- **With AI** (needs the AI module): for a style the repository doesn't have, such as many Chinese journals', or a change to one. Click **New style with AI…**, or **Ask AI…** in Find a style, and tell the AI the journal you're submitting to, or describe the style ("APA 7, but Chinese references first, sorted by pinyin"). With Web on (the default here), it looks up the journal's reference guidelines and the CSL style repository first; when the repository has the style as you asked, it points you to the original, which you add as above. It builds the style from a style you have when one is close, or writes it whole. Before you can save it, the plugin checks it: the XML must be valid CSL that the add-in can use, and it must render a citation and a reference list from made-up sample references, which you see next to the AI's notes on what it did. Ask for changes in the same dialog, then **Save style**. The AI gets your description and the styles you have, nothing from your library.
- **From a file:** a `.csl` file you have: click **Add .csl file…**.

![Find a style: Chicago author-date is found in the official repository, previewed with sample references and added; then a journal's style is added together with the general style it is based on](../assets/demo/howto-find-style.webp)

![A Chinese journal isn't in the repository, so Find a style hands it to the AI: it reads the journal's reference rules, writes the style, which is checked on sample references in Chinese and English, and it is saved to the list](../assets/demo/howto-ai-style.webp)

Styles go in `ReadCiteAgents/Styles` in your vault; the settings list what any style lacks, and remove styles. A journal's style in the CSL repository often only names a parent style (such as APA); the parent must be built in or added too (Find a style adds it for you). A style in another language than English or Chinese needs that language's `locales-xx-XX.xml` from the [CSL locales repository](https://github.com/citation-style-language/locales) (Find a style adds it too), or it falls back to English. Footnote styles aren't supported. A document keeps a copy of its style, so it still formats after the style is removed, or in a vault that doesn't have it.

**References in Chinese, in a paper in English.** A journal in English wants a work in Chinese cited in English: (Chen & Liu, 2022), and in the reference list the authors in pinyin, the English title with "(in Chinese)" after it, and the journal's English name. So a reference in Chinese has an **English version** in Obsidian's reference editor: the English title, journal and publisher, which most Chinese journals print above the English abstract, and the authors in English, which are the pinyin of the Chinese names when left empty (曾 as Zeng, 欧阳 as Ouyang). A DOI lookup whose record is in English, as Crossref's often is for Chinese articles, fills the English version and keeps the Chinese, and the AI fills it from what the work prints. Every style in English (APA, and any you add) then cites the work in English; a style in Chinese (GB/T 7714), or one that sorts Chinese first by pinyin, keeps the Chinese. A reference with no English title keeps its Chinese title, and a refresh lists those references.

Each document can also decide for itself, under Style → Change… → References in Chinese: as the style's language (the default), always in Chinese (a paper in Chinese that uses APA), or always in English.

![The document's citation style is switched to GB/T 7714 and then to Chicago, each with a preview, and every citation and the reference list follow](../assets/demo/howto-word-style.webp)

---

**Next:** [Browser extension](browser.md) · [AI apps (MCP)](ai-apps.md) · [Getting started](getting-started.md)
