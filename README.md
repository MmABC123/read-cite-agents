<p align="center">
  <img src="assets/cover-en.png" alt="Read Cite + Agents. Read: AI help on every page you read. Cite: a reference library that cites in Word. Agents: answers from your papers, all checkable.">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Obsidian-plugin-7C3AED?logo=obsidian&logoColor=white" alt="Obsidian plugin">
  <img src="https://img.shields.io/badge/desktop-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-185FA5" alt="Desktop: macOS, Windows, Linux">
  <img src="https://img.shields.io/badge/license-MIT-2E7D32" alt="MIT License">
  <a href="https://buymeacoffee.com/maxmininal"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00?logo=buymeacoffee&logoColor=black" alt="Buy Me a Coffee"></a>
  <a href="https://afdian.com/a/mmstudio"><img src="https://img.shields.io/badge/Afdian-support-946CE6?logo=afdian&logoColor=white" alt="Afdian"></a>
</p>

<p align="center">
  <a href="docs/getting-started.md"><b>Getting started</b></a> ·
  <a href="#see-it-work">See it work</a> ·
  <a href="#add-ons">Add-ons</a> ·
  <a href="docs/features.md">All features</a> ·
  <a href="#disclosures">Disclosures</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

**Read Cite + Agents** is a reference library and research assistant inside Obsidian, in three parts:

- **Read**: read and annotate your papers' PDFs, and ask the AI about any passage as you go.
- **Cite**: collect papers into a verified library, and cite them in Word with a bibliography in the style you need.
- **Agents**: ask a research question, and an agent reads your papers and cites the page of every claim, so you can check it.

Your references, PDFs and notes are plain files in your vault.

## See it work

▶ **Watch the 75-second overview:** [YouTube](https://youtu.be/wbcoir139xQ) · [Bilibili](https://www.bilibili.com/video/BV1vrCXzTEC9/)

### Read: ask AI about any passage

Select a passage, choose Ask, and get a plain-words answer from the whole paper. Click a page to see the source.

![A passage selected in the PDF is asked about on the paper's Ask tab, and a page citation opens its source](assets/demo/ask-about-passage.webp)

### Cite: cite as you write in Word

Search your library from Word, insert citations, and add the reference list in one click.

![Citations from the library are inserted in Word, one with two papers, and a reference list is added](assets/demo/word-citations.webp)

[Set up Word citations →](docs/word.md)

### Agents: ask your papers, check every answer

Ask in plain words. Every claim in the answer cites a paper and page; click one to see the sentence in the PDF.

![The Agent answers a question about sleep and memory from the library, and a citation opens the PDF on the quoted sentence](assets/demo/agent-question.webp)

Claude, Codex and Gemini can read your library too, and check the citations in your drafts: [set up AI apps →](docs/ai-apps.md)

## Get started

1. **Install the plugin**: Settings → Community plugins → Browse, and search for Read Cite + Agents (once it's listed), or [install it by hand](docs/getting-started.md#1-install-and-open).
2. **Add your papers**: by DOI, from Zotero, EndNote or Mendeley, or by dropping in PDFs. Nothing else to install.
3. **Optional: full text and AI.** For the AI features, install [Docling](docs/getting-started.md#3-full-text-docling) (the settings give you one command to paste) and connect [an AI of your own](docs/getting-started.md#4-ai): a ChatGPT plan, an API key, Claude Code or Codex.

The full guide, step by step: [Getting started →](docs/getting-started.md)

### Add-ons

Optional, and part of the plugin: switch one on in the settings.

| Add-on | What it gives you | What it needs |
|---|---|---|
| [Word citations](docs/word.md) | Citations and a bibliography in Word, in APA, GB/T 7714 or another style | Word on macOS or Windows |
| [Browser extension](docs/browser.md) | Save the paper you're reading, with its PDF, in one click | Chrome or Edge |
| [AI apps (MCP)](docs/ai-apps.md) | Ask Claude, Codex or Gemini about your library, and check your drafts' citations there | Node.js |

## Disclosures

Read Cite + Agents does more than a typical plugin, so here is everything it does outside your vault or over the network. In short: no telemetry, no account or payment of its own, and nothing is sent anywhere but the services named here.

- **Network.** Looking up a reference's metadata contacts `api.crossref.org`, `api.openalex.org`, `doi.org`, `openlibrary.org`, `www.googleapis.com` (Google Books) and `arxiv.org`. Adding from a PDF sends the DOIs and the title read from its first pages to these services, not the PDF. If you enter a contact email in the settings, it is sent to Crossref and OpenAlex, as they ask. Two lookups run on their own, in the background: journal articles you import from a file are checked once, and articles that have no volume and issue yet are checked again when the library opens, at most once a month each. They send only the DOI, to `doi.org`, and fill in the empty volume, issue and pages, and the issue's year where the saved one is the online-first year. "Add a reference with AI" can open a web page you give it, and when you turn on web search in an AI chat or in "New citation style with AI", Claude Code or Codex may search the web and open pages for that answer (for a style: the journal's reference guidelines). **Find a style** (Word citations) downloads the official style list from `www.zotero.org` (at most once a day), and the style you pick, with its parent style, from `www.zotero.org` and its language file from `raw.githubusercontent.com` (the CSL locales repository); only the style's name goes in the request. Docling (full text) downloads its models once, the first time it converts a file, from `huggingface.co`, or from the Model download address you set; your PDFs are not sent. With ChatGPT as the AI, the plugin contacts `auth.openai.com` to sign in and `api.openai.com` for answers; with an API key, only `api.openai.com` (OpenAI) or `openrouter.ai` (OpenRouter). Nothing is sent anywhere else, and there is no telemetry.
- **AI and accounts.** The AI features use the AI you choose in the settings: your ChatGPT plan (the default), your OpenAI or OpenRouter API key, or Claude Code or Codex, command-line tools on your computer. Your questions and the passages they need go to Anthropic (Claude Code), to OpenAI through Codex, to OpenAI's API at `api.openai.com` (ChatGPT or an OpenAI key), or to OpenRouter at `openrouter.ai`, which passes them to the company whose model you chose, under your own account (when the AI fills in a reference for a PDF that couldn't be identified otherwise, that includes the text of the PDF's first two pages); the plugin has no account or payment of its own. With ChatGPT, you sign in at `auth.openai.com` in your browser, and the first sign-in registers this installation with OpenAI under a random ID made on your computer; the sign-in is kept in Obsidian's keychain, encrypted by your system (or, in Obsidian versions without one, in a file only you can read in the folder named under Certificate), never in the vault or the plugin's settings. Sign out in the settings to revoke it; you can also disconnect the plugin in ChatGPT's settings, where you can limit its usage too. API keys are kept the same way, and Remove in the settings deletes one; their use is billed to your account by OpenAI or OpenRouter.
- **External programs.** The plugin runs programs you installed: `claude` (AI, when you choose Claude Code), `codex` (AI, when you choose Codex; it runs in an empty temporary folder, read-only, with its tools turned off except, when you turn on web search, the code runner its web search needs, which has no file access; without your Codex settings; and each Codex version is first checked to be unable to read a file, with web search off and on), your Python with Docling (conversion; the plugin writes its converter script, `converter.bundled.py`, to its own folder), and `node` (the MCP server, run by Codex or another app; to give you its full path, the plugin asks your login shell where `node` is).
- **Local servers.** While the Word citations option is on, the plugin serves the Word add-in and a read-only API for your library on `https://localhost:23121`. While the Browser extension option is on and you have made a pairing code, it listens on `http://127.0.0.1:23122` for the extension, which must send that code; web pages are refused. Both are reachable from this computer only.
- **Browser extension.** It reads a page only when you click its button: the page's address, title, metadata tags and the start of its text, sent only to the plugin on this computer. While its popup is open it looks for the paper's PDF: it downloads the page's PDF link in that tab, with your access to the site, and the plugin may try that link and an open-access copy OpenAlex lists; a PDF is offered only once its text shows it is the same paper. It has no other permissions and sends nothing elsewhere.
- **Certificate.** Word loads add-ins only over HTTPS, so the plugin makes a certificate valid for `localhost` only, stored in `~/Library/Application Support/ReadCiteAgents` (macOS), `%APPDATA%\ReadCiteAgents` (Windows) or `~/.config/rca` (Linux). You can trust it from the settings; your system asks you to confirm, and you can remove the trust there again.
- **Files outside the vault.** When you click Show the extension folder, the plugin saves the browser extension it carries to `browser-extension` in the folder named under Certificate, because the browser runs it from there; after an update of the plugin it brings that copy up to date, without downloading anything. Show the add-in file saves the Word add-in's manifest to `word-addin` in the same folder. While AI apps (MCP) is on, the settings read `~/.codex/config.toml` to show whether Codex is set up; the plugin never changes it. When you copy Codex's settings or the command for another app, the plugin writes the MCP server, `mcp-server.cjs`, to its own folder.
- **Your data.** References, PDFs, full texts and notes stay in your vault. AI conversations are kept in the plugin's folder (`history/`).

## Support

Read Cite + Agents is free, and it has no account or payment of its own. If it helps your research, you can support its development on [Buy Me a Coffee](https://buymeacoffee.com/maxmininal) or [Afdian](https://afdian.com/a/mmstudio) (爱发电).

## License

Read Cite + Agents is under the MIT License (see [`LICENSE`](LICENSE)). `main.js` also bundles citeproc-js (CPAL 1.0 or AGPL 3.0), CSL styles and locales (CC BY-SA 3.0; the APA style is modified), fflate, pinyin-pro and yaml; the full notices are in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

Changing the plugin with your own coding AI (Settings → Make it work your way), what an update keeps, keeping your own copy without updates, and building it from source: [Customizing, updates and development](docs/development.md).
