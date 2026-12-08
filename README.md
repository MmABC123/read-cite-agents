<img src="assets/logo-color.svg" alt="" width="88" align="right">

# Read Cite + Agents

English | [简体中文](README.zh-CN.md)

A reference library inside Obsidian: collect papers, read and annotate their PDFs, cite them in Word, and ask an AI agent questions that it answers from the papers themselves, with page citations.

Desktop only (macOS, Windows, Linux).

Everything works right away except two things you set up yourself: Docling, for the full text of your papers, and an AI of your own. [Getting started](docs/getting-started.md) explains why each is needed, what you get, and how to set it up.

[![Two things to set up yourself: install Docling for full text, and connect your own AI (a ChatGPT plan, an API key, or a command-line tool)](assets/setup-en.png)](docs/getting-started.md)

## See it work

**Ask the Agent a research question.** It searches and reads your papers, and every claim cites a paper and page. Click a citation and the PDF opens on the quoted sentence.

![The Agent answers a question about sleep and memory from the library, and a citation opens the PDF on the quoted sentence](assets/demo/agent-question.gif)

**Ask about a passage while you read.** Select it in the PDF, choose Ask, and get a plain-words answer with page citations, including what the paper does not establish.

![A passage selected in the PDF is asked about on the paper's Ask tab, and a page citation opens its source](assets/demo/ask-about-passage.gif)

**Check a paragraph's citations from another AI app.** Here Codex reads the cited papers through the MCP server and gives each citation a verdict, with page, quote and suggested wording.

![Codex checks three citations in a paragraph against the papers in the library](assets/demo/check-citations.gif)

**Cite in Word.** Search the library from Word, insert citations, add the bibliography, and change the style.

![Citations and a bibliography are inserted in Word from the library, then reformatted in GB/T 7714](assets/demo/word-citations.gif)

**Add papers from their PDFs.** Drop PDFs on the library: each is identified by its DOI or title and checked against its own text before it is added, and its full text is converted for search and the AI.

![Three PDFs dropped on the library are identified, verified and added with their full text](assets/demo/add-from-pdf.gif)

**Save the paper you're reading in the browser.** Click the extension on a paper's page: it confirms the reference with the DOI registry, checks the PDF is this paper, and saves both to your library.

![The browser extension confirms a PLoS ONE paper with the registry, checks its PDF and saves it, and the reference opens in Obsidian](assets/demo/save-from-browser.gif)

**Add a reference from a loose citation.** Tell the AI help what you know. It searches Crossref and OpenAlex, checks the DOI and your library, and fills the form. Nothing is saved until you click Create.

![The AI help turns "Walker and Stickgold 2004, the Neuron review" into a filled reference form, which is then created](assets/demo/ai-reference.gif)

**Highlight and comment as you read.** Highlight or underline in four colours, add a comment, and find every annotation in the reference's Annotations tab.

![Passages in a PDF are highlighted, one with a comment, and the annotations are listed and filtered in the Annotations tab](assets/demo/pdf-annotations.gif)

## Features

- **Reference library**: references as notes in your vault (`ReadCiteAgents/References`), with collections, a library table, and import from DOI, ISBN, arXiv, BibTeX, RIS and other formats. Metadata is looked up online.
- **Save from the browser**: a Chrome or Edge extension saves the paper you're reading, with its PDF when you have access, the way Add from PDF does: it counts as verified only when the registry record agrees with the page.
- **Add from PDF**: drop PDFs on the library and each is identified by its DOI or title. A reference counts as verified only when the PDF's own text agrees with the registry record. The PDF is copied into the library and linked.
- **PDF reader**: highlight or underline passages in four colours and comment on them, saved in the reference's note.
- **Full text and search** (optional): converts PDFs and Word files to Markdown with [Docling](https://github.com/docling-project/docling), so you and the AI can search and read them page by page.
- **AI** (optional): an Agent for research questions over your whole library (and questions about the library itself, such as what a collection holds), "Ask this paper" for one paper, and AI help when filling in a reference. Answers cite papers as `[citekey, p. N, "quote"]`. AI search profiles, a search card per paper made from its full text, help the Agent find every paper that bears on a question ([why and how](docs/getting-started.md#ai-search-profiles)).
- **Integrations** (optional): a Word add-in for citations and bibliographies (APA 7 and GB/T 7714 built in, or any CSL style you add), and read-only access to the library over MCP from Claude, Codex, Gemini and other apps that run local MCP servers.

Every optional feature can be switched off under Features in Settings → Read Cite + Agents. The top of the settings shows what each feature that is on still needs.

## Requirements

The core library and reader need nothing else. The optional modules need software you install yourself:

| Module | Needs |
|---|---|
| Full text and search | Python 3 with `docling` installed (`pip install docling`); set its Python path in the settings |
| AI | One of: a ChatGPT plan that other apps may use (Plus or Pro), through Continue with ChatGPT in the settings (the default); an API key, paid per use, from [OpenAI](https://platform.openai.com/api-keys) or [OpenRouter](https://openrouter.ai/settings/keys); or a command-line tool: the [Claude Code](https://docs.anthropic.com/en/docs/claude-code) command-line tool, signed in with your own Anthropic account or subscription, or the [Codex](https://developers.openai.com/codex/cli) command-line tool, signed in with your ChatGPT account |
| Claude Desktop (MCP) | Claude Desktop, and Node.js 18 or later |
| Codex (MCP) | Codex, and Node.js 18 or later |
| Gemini or another app (MCP) | An app that runs local MCP servers, Node.js 18 or later, and the AI apps (MCP) feature turned on (see below) |
| Word citations | Microsoft Word (desktop) on macOS or Windows |
| Browser extension | Google Chrome or Microsoft Edge on the same computer |

## Disclosures

Read Cite + Agents does more than a typical plugin, so here is everything it does outside your vault or over the network:

- **Network.** Looking up a reference's metadata contacts `api.crossref.org`, `api.openalex.org`, `doi.org`, `openlibrary.org`, `www.googleapis.com` (Google Books) and `arxiv.org`. Adding from a PDF sends the DOIs and the title read from its first pages to these services, not the PDF. If you enter a contact email in the settings, it is sent to Crossref and OpenAlex, as they ask. The reference AI help can open a web page you give it, and when you turn on web search in an AI chat, Claude Code or Codex may search the web and open pages for that answer. With ChatGPT as the AI, the plugin contacts `auth.openai.com` to sign in and `api.openai.com` for answers; with an API key, only `api.openai.com` (OpenAI) or `openrouter.ai` (OpenRouter). Nothing is sent anywhere else, and there is no telemetry.
- **AI and accounts.** The AI features use the AI you choose in the settings: your ChatGPT plan (the default), your OpenAI or OpenRouter API key, or Claude Code or Codex, command-line tools on your computer. Your questions and the passages they need go to Anthropic (Claude Code), to OpenAI through Codex, to OpenAI's API at `api.openai.com` (ChatGPT or an OpenAI key), or to OpenRouter at `openrouter.ai`, which passes them to the company whose model you chose, under your own account (when the AI fills in a reference for a PDF that couldn't be identified otherwise, that includes the text of the PDF's first two pages); the plugin has no account or payment of its own. With ChatGPT, you sign in at `auth.openai.com` in your browser, and the first sign-in registers this installation with OpenAI under a random ID made on your computer; the sign-in is kept in Obsidian's keychain, encrypted by your system (or, in Obsidian versions without one, in a file only you can read in the folder named under Certificate), never in the vault or the plugin's settings. Sign out in the settings to revoke it; you can also disconnect the plugin in ChatGPT's settings, where you can limit its usage too. API keys are kept the same way, and Remove in the settings deletes one; their use is billed to your account by OpenAI or OpenRouter.
- **External programs.** The plugin runs programs you installed: `claude` (AI, when you choose Claude Code), `codex` (AI, when you choose Codex; it runs in an empty temporary folder, read-only, with its tools turned off and without your Codex settings, and each Codex version is first checked to be unable to read a file), your Python with Docling (conversion; the plugin writes its converter script, `converter.bundled.py`, to its own folder), and `node` (the MCP server, run by Codex or another app; to give you its full path, the plugin asks your login shell where `node` is).
- **Local servers.** While the Word citations option is on, the plugin serves the Word add-in and a read-only API for your library on `https://localhost:23121`. While the Browser extension option is on and you have made a pairing code, it listens on `http://127.0.0.1:23122` for the extension, which must send that code; web pages are refused. Both are reachable from this computer only.
- **Browser extension.** It reads a page only when you click its button: the page's address, title, metadata tags and the start of its text, sent only to the plugin on this computer. While its popup is open it looks for the paper's PDF: it downloads the page's PDF link in that tab, with your access to the site, and the plugin may try that link and an open-access copy OpenAlex lists; a PDF is offered only once its text shows it is the same paper. It has no other permissions and sends nothing elsewhere.
- **Certificate.** Word loads add-ins only over HTTPS, so the plugin makes a certificate valid for `localhost` only, stored in `~/Library/Application Support/ReadCiteAgents` (macOS), `%APPDATA%\ReadCiteAgents` (Windows) or `~/.config/rca` (Linux). You can trust it from the settings; your system asks you to confirm, and you can remove the trust there again.
- **Files outside the vault.** While AI apps (MCP) is on, the settings read `~/.codex/config.toml` to show whether Codex is set up; the plugin never changes it. When you copy Codex's settings or the command for another app, the plugin writes the MCP server, `mcp-server.cjs`, to its own folder.
- **Your data.** References, PDFs, full texts and notes stay in your vault. AI conversations are kept in the plugin's folder (`history/`).

## Setting up the integrations

What each integration is for, and why it needs these steps, is in [Getting started](docs/getting-started.md). The steps themselves:

### Word citations

Turn on Word citations, trust the certificate in the settings, then sideload the add-in's manifest, which the plugin serves at `https://localhost:23121/manifest.xml`:

- macOS: save it to `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/` and restart Word.
- Windows: put it in a shared folder and add that folder as a trusted add-in catalog (File → Options → Trust Center → Trusted Add-in Catalogs).

The add-in appears under Home → Add-ins. Obsidian must be running while you cite.

APA 7th edition and GB/T 7714-2015 (author-date) are built in. Other styles are managed in Obsidian: download a style's `.csl` file from the [CSL style repository](https://www.zotero.org/styles) and add it under Settings → Word citations → Citation styles (it goes in `ReadCiteAgents/Styles` in your vault), which also lists what any style lacks and removes styles. The add-in only picks among them, under Style → Change…, with a preview from your references. A journal's style there often only names a parent style (such as APA); the parent must be built in or added too. A style in another language than English or Chinese needs that language's `locales-xx-XX.xml` from the [CSL locales repository](https://github.com/citation-style-language/locales), added the same way, or it falls back to English. Footnote styles aren't supported. A document keeps a copy of its style, so it still formats after the style is removed, or in a vault that doesn't have it.

### Browser extension (Chrome, Edge)

1. In the settings, turn on Browser extension under Features, reload the plugin, and click Make a pairing code.
2. Download `rca-browser.zip` from the [latest release](../../releases/latest) and unzip it to a folder you'll keep (the extension runs from it).
3. Open `chrome://extensions` (Edge: `edge://extensions`), turn on Developer mode, click Load unpacked and choose the `rca-browser` folder.
4. Open the extension's options (its menu, or Options in its popup), paste the pairing code and click Save and test.

On a paper's page, click the extension's button: it shows the reference (type, authors, year, where it was published, DOI, abstract), whether the registry record confirms it, and any fields the record lacked that came from the page or OpenAlex. It also looks for the PDF (the page's link, or an open-access copy) and checks it is this paper; you can save it with the reference or leave it out. Without a PDF, save now and add it later: open the publisher's page and click again, or drag the PDF onto the reference. A reference the registries don't confirm opens in Obsidian's reference editor for you to check. On a PDF open in the browser, it opens Add from PDF in Obsidian. Obsidian must be running. To update, download the new zip, replace the folder's contents and click the reload arrow on `chrome://extensions`.

### Reading the library from AI apps (MCP)

The library is available to AI apps on your computer through a read-only MCP server with five tools: `find_references`, `get_reference`, `search_fulltext`, `read_fulltext` and `check_citations`. It never changes your vault, calls no AI of its own (each app answers with its own model), and reads the vault's files directly, so Obsidian doesn't need to be open. Only apps that run local MCP servers can use it; web versions (claude.ai, chatgpt.com, the Gemini website) can't reach your computer.

**Claude** (Claude Desktop, including its Cowork and Code tabs). Download `rca.mcpb` from the [latest release](../../releases/latest), open it, and choose your vault folder when Claude Desktop asks. Claude then uses the library when you mention it ("my references", "RCA"). Claude Code in a terminal doesn't use Claude Desktop's extensions; add the server there as for other apps below.

**Codex** (the app, the command line and the IDE extension). Turn on AI apps (MCP) under Features in the settings and click Copy settings next to Codex. That writes the server file, `mcp-server.cjs`, to the plugin's folder and copies an `[mcp_servers.rca]` table with your paths. Paste it at the end of `~/.codex/config.toml`, which all three share (create the file if there is none), and restart Codex. In Codex, type `/mcp` to check that `rca` is listed; the settings say Set up once it points at this vault. To remove it, delete that table.

**Gemini** (the Gemini desktop app) **and other apps.** These run the same `mcp-server.cjs`. Turn on AI apps (MCP) and click Copy command next to Gemini and other apps: that writes the file, which the plugin then keeps current after each update, and copies the command with your paths. Then add a local MCP server in the app. In Gemini, add a custom connected app:

- Name: `RCA`
- Description: what it is and when to use it, since the app decides from this when to call it, for example: *Read-only access to my reference library in Read Cite + Agents (Obsidian): papers, abstracts, full texts and my notes. Use it when I mention RCA, my references or my papers.*
- Command: paste the one you copied. It looks like this:

  ```
  /opt/homebrew/bin/node /path/to/vault/.obsidian/plugins/rca/mcp-server.cjs --vault /path/to/vault
  ```

- File access: the server only reads the vault, so full file access isn't needed; allow the vault folder if asked.

Apps that ask for the command and its arguments separately take `node` (its full path) as the command, and `/path/to/vault/.obsidian/plugins/rca/mcp-server.cjs --vault /path/to/vault` as the arguments. After an update that changes the tools, remove the server from the app and add it again if the app keeps an old list of tools.

## Customizing and updates

An update from Obsidian replaces `main.js`, `manifest.json` and `styles.css` in the plugin's folder, and nothing else. So:

| What you changed | After an update |
|---|---|
| Settings | Kept |
| Your references, PDFs, full texts, notes and AI conversations | Kept |
| A [CSS snippet](https://help.obsidian.md/snippets) in `.obsidian/snippets/` | Kept: the way to change how the plugin looks |
| `main.js` or `styles.css` in the plugin's folder | **Replaced, and your edits are lost** |
| Your own build from a fork, still with the id `rca` | **Replaced** by the release once its version is higher |

To change the code, fork this repository and keep your changes as commits on top of it. When a new version comes out, pull it into your fork, resolve any conflicts and build again. If you give your build a different `id` in `manifest.json`, Obsidian treats it as a separate plugin: updates from here never touch it, and it doesn't get them either. If your change would help others too, open an issue or a pull request, so it can go into the plugin itself and you don't have to carry it.

Each version reads the notes and settings written by earlier versions. When a release changes what it writes (a new frontmatter format, a renamed setting), its release notes say so.

## Development

```bash
npm install
npm run dev     # rebuild main.js on every change
npm test
npm run build   # lint, main.js and integrations/claude/rca.mcpb
```

Edit `src/` and `integrations/`, never `main.js`. The Word add-in's files and the MCP server are bundled into `main.js`, so a release needs only `main.js`, `manifest.json` and `styles.css`.

Releases are built from version tags (`npm run release -- x.y.z`), so whatever is committed goes into the next release. In a vault where you develop the plugin, build with `npm run build` rather than using Obsidian's Update, which would replace your `main.js` with the last release.

If you develop in the vault you use, `npm run hooks` turns on a check that refuses commits and pushes carrying your settings (`data.json`), AI conversations (`history/`), secrets, or your own words: the names and terms in a config you keep outside the repository (`~/.config/rca/privacy.json`), and the citekeys, titles, DOIs and co-authors of the references in your vault that you wrote. `npm run privacy` checks the files git would commit now, and `npm run release` checks every commit first. The format is at the top of `scripts/privacy-check.mjs`.

## Licenses

Read Cite + Agents is under the MIT License (see `LICENSE`). `main.js` also bundles:

- [citeproc-js](https://github.com/Juris-M/citeproc-js) by Frank Bennett, under the CPAL 1.0 or the AGPL 3.0, used by the Word add-in.
- [CSL](https://citationstyles.org/) styles (APA, GB/T 7714-2015 author-date) and locales, under CC BY-SA 3.0. The APA style is modified (datasets are labelled "[Data set]").
- [fflate](https://github.com/101arrowz/fflate) (MIT, in the Word add-in), [pinyin-pro](https://github.com/zh-lx/pinyin-pro) (MIT) and [yaml](https://github.com/eemeli/yaml) (ISC).

The full notices are in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), which the build also appends to `main.js` and packs into `rca.mcpb`.
