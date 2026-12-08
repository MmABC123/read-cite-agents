<p align="center">
  <img src="assets/cover-en.png" alt="Read Cite + Agents. Read: AI help on every page you read. Cite: a reference library that cites in Word. Agents: answers from your papers, all checkable.">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Obsidian-plugin-7C3AED?logo=obsidian&logoColor=white" alt="Obsidian plugin">
  <img src="https://img.shields.io/badge/desktop-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-185FA5" alt="Desktop: macOS, Windows, Linux">
  <img src="https://img.shields.io/badge/license-MIT-2E7D32" alt="MIT License">
</p>

<p align="center">
  <a href="docs/getting-started.md"><b>Getting started</b></a> ·
  <a href="#why-read-cite--agents">Why</a> ·
  <a href="#see-it-work">See it work</a> ·
  <a href="#features">Features</a> ·
  <a href="#disclosures">Disclosures</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

**Read Cite + Agents** is a reference library and research assistant inside Obsidian, in three parts:

- **Read**: read and annotate your papers' PDFs, and ask the AI about any passage as you go.
- **Cite**: collect papers into a verified library, and cite them in Word with a bibliography in the style you need.
- **Agents**: turn the library into an AI knowledge base. Ask a research question and an agent searches and reads the papers themselves, citing the page of every claim so you can check it.

Your references, PDFs and notes are plain files in your vault.

## Why Read Cite + Agents

<table>
<tr>
<td width="33%" valign="top">
<img src="assets/icons/cite.svg" width="44" alt=""><br>
<b>Answers you can check</b><br>
Every claim cites a paper, a page and a quote. Click it and the PDF opens on that sentence.
</td>
<td width="33%" valign="top">
<img src="assets/icons/find.svg" width="44" alt=""><br>
<b>Finds every paper that matters</b><br>
The Agent searches your whole library, and AI search profiles help it find papers that put the same idea in other words.
</td>
<td width="33%" valign="top">
<img src="assets/icons/word.svg" width="44" alt=""><br>
<b>Cite as you write in Word</b><br>
Insert citations and the bibliography from your library. APA 7 and GB/T 7714 are built in, or add any CSL style.
</td>
</tr>
<tr>
<td width="33%" valign="top">
<img src="assets/icons/verify.svg" width="44" alt=""><br>
<b>References you can trust</b><br>
Drop in a PDF or save from the browser: each reference is confirmed with the DOI registry, and its PDF is checked to be the same paper.
</td>
<td width="33%" valign="top">
<img src="assets/icons/ai.svg" width="44" alt=""><br>
<b>Your own AI, no account</b><br>
Use a ChatGPT plan, an OpenAI or OpenRouter key, or Claude Code or Codex. The plugin has no account or fees of its own, and no telemetry.
</td>
<td width="33%" valign="top">
<img src="assets/icons/apps.svg" width="44" alt=""><br>
<b>Works with your AI apps</b><br>
Claude, Codex and Gemini can read the library over MCP, read-only, and check the citations in your drafts.
</td>
</tr>
</table>

## See it work

### Ask about your papers

**Ask the Agent a research question.** It searches and reads your papers, and every claim cites a paper and page. Click a citation and the PDF opens on the quoted sentence.

![The Agent answers a question about sleep and memory from the library, and a citation opens the PDF on the quoted sentence](assets/demo/agent-question.gif)

**Ask about a passage while you read.** Select it in the PDF, choose Ask, and get a plain-words answer with page citations, including what the paper does not establish.

![A passage selected in the PDF is asked about on the paper's Ask tab, and a page citation opens its source](assets/demo/ask-about-passage.gif)

**Check a paragraph's citations from another AI app.** Here Codex reads the cited papers through the MCP server and gives each citation a verdict, with page, quote and suggested wording.

![Codex checks three citations in a paragraph against the papers in the library](assets/demo/check-citations.gif)

### Cite in Word

Search the library from Word, insert citations, add the bibliography, and change the style.

![Citations and a bibliography are inserted in Word from the library, then reformatted in GB/T 7714](assets/demo/word-citations.gif)

### Collect and read

<table>
<tr>
<td width="50%" valign="top">
<img src="assets/demo/add-from-pdf.gif" alt="Three PDFs dropped on the library are identified, verified and added with their full text"><br>
<b>Add papers from their PDFs.</b> Each is identified by its DOI or title and checked against its own text before it is added, and its full text is converted for search and the AI.
</td>
<td width="50%" valign="top">
<img src="assets/demo/save-from-browser.gif" alt="The browser extension confirms a PLoS ONE paper with the registry, checks its PDF and saves it, and the reference opens in Obsidian"><br>
<b>Save the paper you're reading in the browser.</b> The extension confirms the reference with the DOI registry, checks the PDF is this paper, and saves both to your library.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/demo/ai-reference.gif" alt="The AI help turns &quot;Walker and Stickgold 2004, the Neuron review&quot; into a filled reference form, which is then created"><br>
<b>Add a reference from a loose citation.</b> The AI help searches Crossref and OpenAlex, checks the DOI and your library, and fills the form. Nothing is saved until you click Create.
</td>
<td width="50%" valign="top">
<img src="assets/demo/pdf-annotations.gif" alt="Passages in a PDF are highlighted, one with a comment, and the annotations are listed and filtered in the Annotations tab"><br>
<b>Highlight and comment as you read.</b> Highlight or underline in four colours, add a comment, and find every annotation in the reference's Annotations tab.
</td>
</tr>
</table>

## Get started

Everything works right away except two things you bring yourself: **Docling**, for the full text of your papers, and **an AI of your own**. [Getting started](docs/getting-started.md) explains why each is needed, what you get, and how to set it up.

[![Two things to set up yourself: install Docling for full text, and connect your own AI (a ChatGPT plan, an API key, or a command-line tool)](assets/setup-en.png)](docs/getting-started.md)

## Features

- **Reference library**: references as notes in your vault (`ReadCiteAgents/References`), with collections, a library table, and import from DOI, ISBN, arXiv, BibTeX, RIS and other formats. Metadata is looked up online.
- **Add from PDF**: drop PDFs on the library and each is identified by its DOI or title. A reference counts as verified only when the PDF's own text agrees with the registry record. The PDF is copied into the library and linked.
- **Save from the browser**: a Chrome or Edge extension saves the paper you're reading, with its PDF when you have access, the way Add from PDF does: it counts as verified only when the registry record agrees with the page.
- **PDF reader**: highlight or underline passages in four colours and comment on them, saved in the reference's note.
- **Full text and search** (optional): converts PDFs and Word files to Markdown with [Docling](https://github.com/docling-project/docling), so you and the AI can search and read them page by page.
- **AI** (optional): an Agent for research questions over your whole library (and questions about the library itself, such as what a collection holds), "Ask this paper" for one paper, and AI help when filling in a reference. Answers cite papers as `[citekey, p. N, "quote"]`. AI search profiles, a search card per paper made from its full text, help the Agent find every paper that bears on a question ([why and how](docs/getting-started.md#ai-search-profiles)).
- **Integrations** (optional): a Word add-in for citations and bibliographies (APA 7 and GB/T 7714 built in, or any CSL style you add), and read-only access to the library over MCP from Claude, Codex, Gemini and other apps that run local MCP servers.

Every optional feature can be switched off under Features in Settings → Read Cite + Agents. The top of the settings shows what each feature that is on still needs.

## Requirements

Desktop only (macOS, Windows, Linux). The core library and reader need nothing else; the optional parts need software you install yourself:

| Part | Needs |
|---|---|
| Full text and search | Python 3 with `docling` installed (`pip install docling`); set its Python path in the settings |
| AI | One of three: a **ChatGPT plan** that other apps may use (Plus or Pro), through Continue with ChatGPT in the settings (the default); an **API key**, paid per use, from [OpenAI](https://platform.openai.com/api-keys) or [OpenRouter](https://openrouter.ai/settings/keys); or a **command-line tool**: [Claude Code](https://docs.anthropic.com/en/docs/claude-code), signed in with your own Anthropic account or subscription, or [Codex](https://developers.openai.com/codex/cli), signed in with your ChatGPT account |
| Word citations | Microsoft Word (desktop) on macOS or Windows |
| Browser extension | Google Chrome or Microsoft Edge on the same computer |
| AI apps (MCP) | Claude Desktop, Codex, Gemini or another app that runs local MCP servers, and Node.js 18 or later |

How to set up Word citations, the browser extension and AI apps, step by step, is in [Getting started → Optional add-ons](docs/getting-started.md#optional-add-ons).

## Disclosures

Read Cite + Agents does more than a typical plugin, so here is everything it does outside your vault or over the network. In short: no telemetry, no account or payment of its own, and nothing is sent anywhere but the services named here.

- **Network.** Looking up a reference's metadata contacts `api.crossref.org`, `api.openalex.org`, `doi.org`, `openlibrary.org`, `www.googleapis.com` (Google Books) and `arxiv.org`. Adding from a PDF sends the DOIs and the title read from its first pages to these services, not the PDF. If you enter a contact email in the settings, it is sent to Crossref and OpenAlex, as they ask. The reference AI help can open a web page you give it, and when you turn on web search in an AI chat, Claude Code or Codex may search the web and open pages for that answer. With ChatGPT as the AI, the plugin contacts `auth.openai.com` to sign in and `api.openai.com` for answers; with an API key, only `api.openai.com` (OpenAI) or `openrouter.ai` (OpenRouter). Nothing is sent anywhere else, and there is no telemetry.
- **AI and accounts.** The AI features use the AI you choose in the settings: your ChatGPT plan (the default), your OpenAI or OpenRouter API key, or Claude Code or Codex, command-line tools on your computer. Your questions and the passages they need go to Anthropic (Claude Code), to OpenAI through Codex, to OpenAI's API at `api.openai.com` (ChatGPT or an OpenAI key), or to OpenRouter at `openrouter.ai`, which passes them to the company whose model you chose, under your own account (when the AI fills in a reference for a PDF that couldn't be identified otherwise, that includes the text of the PDF's first two pages); the plugin has no account or payment of its own. With ChatGPT, you sign in at `auth.openai.com` in your browser, and the first sign-in registers this installation with OpenAI under a random ID made on your computer; the sign-in is kept in Obsidian's keychain, encrypted by your system (or, in Obsidian versions without one, in a file only you can read in the folder named under Certificate), never in the vault or the plugin's settings. Sign out in the settings to revoke it; you can also disconnect the plugin in ChatGPT's settings, where you can limit its usage too. API keys are kept the same way, and Remove in the settings deletes one; their use is billed to your account by OpenAI or OpenRouter.
- **External programs.** The plugin runs programs you installed: `claude` (AI, when you choose Claude Code), `codex` (AI, when you choose Codex; it runs in an empty temporary folder, read-only, with its tools turned off and without your Codex settings, and each Codex version is first checked to be unable to read a file), your Python with Docling (conversion; the plugin writes its converter script, `converter.bundled.py`, to its own folder), and `node` (the MCP server, run by Codex or another app; to give you its full path, the plugin asks your login shell where `node` is).
- **Local servers.** While the Word citations option is on, the plugin serves the Word add-in and a read-only API for your library on `https://localhost:23121`. While the Browser extension option is on and you have made a pairing code, it listens on `http://127.0.0.1:23122` for the extension, which must send that code; web pages are refused. Both are reachable from this computer only.
- **Browser extension.** It reads a page only when you click its button: the page's address, title, metadata tags and the start of its text, sent only to the plugin on this computer. While its popup is open it looks for the paper's PDF: it downloads the page's PDF link in that tab, with your access to the site, and the plugin may try that link and an open-access copy OpenAlex lists; a PDF is offered only once its text shows it is the same paper. It has no other permissions and sends nothing elsewhere.
- **Certificate.** Word loads add-ins only over HTTPS, so the plugin makes a certificate valid for `localhost` only, stored in `~/Library/Application Support/ReadCiteAgents` (macOS), `%APPDATA%\ReadCiteAgents` (Windows) or `~/.config/rca` (Linux). You can trust it from the settings; your system asks you to confirm, and you can remove the trust there again.
- **Files outside the vault.** While AI apps (MCP) is on, the settings read `~/.codex/config.toml` to show whether Codex is set up; the plugin never changes it. When you copy Codex's settings or the command for another app, the plugin writes the MCP server, `mcp-server.cjs`, to its own folder.
- **Your data.** References, PDFs, full texts and notes stay in your vault. AI conversations are kept in the plugin's folder (`history/`).

## Customizing and updates

<details>
<summary>What an update keeps, and how to change the plugin without losing your changes</summary>

<br>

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

</details>

## Development

```bash
npm install
npm run dev     # rebuild main.js on every change
npm test
npm run build   # lint, main.js and integrations/claude/rca.mcpb
```

<details>
<summary>Releases, and the privacy check for developing in the vault you use</summary>

<br>

Edit `src/` and `integrations/`, never `main.js`. The Word add-in's files and the MCP server are bundled into `main.js`, so a release needs only `main.js`, `manifest.json` and `styles.css`.

Releases are built from version tags (`npm run release -- x.y.z`), so whatever is committed goes into the next release. In a vault where you develop the plugin, build with `npm run build` rather than using Obsidian's Update, which would replace your `main.js` with the last release.

If you develop in the vault you use, `npm run hooks` turns on a check that refuses commits and pushes carrying your settings (`data.json`), AI conversations (`history/`), secrets, or your own words: the names and terms in a config you keep outside the repository (`~/.config/rca/privacy.json`), and the citekeys, titles, DOIs and co-authors of the references in your vault that you wrote. `npm run privacy` checks the files git would commit now, and `npm run release` checks every commit first. The format is at the top of `scripts/privacy-check.mjs`.

</details>

## Licenses

Read Cite + Agents is under the MIT License (see `LICENSE`). `main.js` also bundles:

- [citeproc-js](https://github.com/Juris-M/citeproc-js) by Frank Bennett, under the CPAL 1.0 or the AGPL 3.0, used by the Word add-in.
- [CSL](https://citationstyles.org/) styles (APA, GB/T 7714-2015 author-date) and locales, under CC BY-SA 3.0. The APA style is modified (datasets are labelled "[Data set]").
- [fflate](https://github.com/101arrowz/fflate) (MIT, in the Word add-in), [pinyin-pro](https://github.com/zh-lx/pinyin-pro) (MIT) and [yaml](https://github.com/eemeli/yaml) (ISC).

The full notices are in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), which the build also appends to `main.js` and packs into `rca.mcpb`.
