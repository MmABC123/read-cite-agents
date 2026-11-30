<img src="assets/logo-color.svg" alt="" width="88" align="right">

# Read Cite + Agents

A reference library inside Obsidian: collect papers, read and annotate their PDFs, cite them in Word, and ask an AI agent questions that it answers from the papers themselves, with page citations.

Desktop only (macOS, Windows, Linux).

## Features

- **Reference library**: references as notes in your vault (`ReadCiteAgents/References`), with collections, a library table, and import from DOI, ISBN, arXiv, BibTeX, RIS and other formats. Metadata is looked up online.
- **Add from PDF**: drop PDFs on the library and each is identified by its DOI or title. A reference counts as verified only when the PDF's own text agrees with the registry record. The PDF is copied into the library and linked.
- **PDF reader**: highlights, notes and pen annotations, kept with the reference.
- **Full text and search** (optional): converts PDFs and Word files to Markdown with [Docling](https://github.com/docling-project/docling), so you and the AI can search and read them page by page.
- **AI** (optional): an Agent for research questions over your whole library, "Ask this paper" for one paper, and AI help when filling in a reference. Answers cite papers as `[citekey, p. N, "quote"]`.
- **Integrations** (optional): a Word add-in for citations and bibliographies (APA 7 and GB/T 7714), and read-only access to the library over MCP from Claude, Codex, Gemini and other apps that run local MCP servers.

Every optional module can be switched off in Settings → Read Cite + Agents.

## Requirements

The core library and reader need nothing else. The optional modules need software you install yourself:

| Module | Needs |
|---|---|
| Full text and search | Python 3 with `docling` installed (`pip install docling`); set its Python path in the settings |
| AI | A ChatGPT plan that other apps may use (Plus or Pro), through Continue with ChatGPT in the settings (the default), or the [Claude Code](https://docs.anthropic.com/en/docs/claude-code) command-line tool, signed in with your own Anthropic account or subscription |
| Claude Desktop (MCP) | Claude Desktop, and Node.js 18 or later |
| Codex (MCP) | Codex, and Node.js 18 or later |
| Gemini or another app (MCP) | An app that runs local MCP servers, Node.js 18 or later, and the Codex option turned on (see below) |
| Word citations | Microsoft Word (desktop) on macOS or Windows |

## Disclosures

Read Cite + Agents does more than a typical plugin, so here is everything it does outside your vault or over the network:

- **Network.** Looking up a reference's metadata contacts `api.crossref.org`, `api.openalex.org`, `doi.org`, `openlibrary.org`, `www.googleapis.com` (Google Books) and `arxiv.org`. Adding from a PDF sends the DOIs and the title read from its first pages to these services, not the PDF. If you enter a contact email in the settings, it is sent to Crossref and OpenAlex, as they ask. The reference AI help can open a web page you give it, and when you turn on web search in an AI chat, Claude Code may search the web and open pages for that answer. With ChatGPT as the AI, the plugin contacts `auth.openai.com` to sign in and `api.openai.com` for answers. Nothing is sent anywhere else, and there is no telemetry.
- **AI and accounts.** The AI features use the AI you choose in the settings: your ChatGPT plan (the default) or Claude Code, a command-line tool on your computer. Your questions and the passages they need go to Anthropic (Claude Code) or to OpenAI's API at `api.openai.com` (ChatGPT), under your own account (when the AI fills in a reference for a PDF that couldn't be identified otherwise, that includes the text of the PDF's first two pages); the plugin has no account or payment of its own. With ChatGPT, you sign in at `auth.openai.com` in your browser; the sign-in is kept in Obsidian's keychain, encrypted by your system (or, in Obsidian versions without one, in a file only you can read in the folder named under Certificate), never in the vault or the plugin's settings. Sign out in the settings to revoke it; you can also disconnect the plugin in ChatGPT's settings, where you can limit its usage too.
- **External programs.** The plugin runs programs you installed: `claude` (AI, when you choose Claude Code), your Python with Docling (conversion; the plugin writes its converter script, `converter.bundled.py`, to its own folder), and `node` (the Codex MCP server).
- **Local server.** While the Word citations option is on, the plugin serves the Word add-in and a read-only API for your library on `https://localhost:23121`, reachable from this computer only.
- **Certificate.** Word loads add-ins only over HTTPS, so the plugin makes a certificate valid for `localhost` only, stored in `~/Library/Application Support/ReadCiteAgents` (macOS), `%APPDATA%\ReadCiteAgents` (Windows) or `~/.config/rca` (Linux). You can trust it from the settings; your system asks you to confirm, and you can remove the trust there again.
- **Files outside the vault.** Only when you click Connect for Codex, the plugin adds an `rca` entry to `~/.codex/config.toml` (keeping a copy as `config.toml.rca-backup`) and writes `mcp-server.cjs` to its own folder.
- **Your data.** References, PDFs, full texts and notes stay in your vault. AI conversations are kept in the plugin's folder (`history/`).

## Setting up the integrations

### Word citations

Turn on Word citations, trust the certificate in the settings, then sideload the add-in's manifest, which the plugin serves at `https://localhost:23121/manifest.xml`:

- macOS: save it to `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/` and restart Word.
- Windows: put it in a shared folder and add that folder as a trusted add-in catalog (File → Options → Trust Center → Trusted Add-in Catalogs).

The add-in appears under Home → Add-ins. Obsidian must be running while you cite.

### Reading the library from AI apps (MCP)

The library is available to AI apps on your computer through a read-only MCP server with five tools: `find_references`, `get_reference`, `search_fulltext`, `read_fulltext` and `check_citations`. It never changes your vault, calls no AI of its own (each app answers with its own model), and reads the vault's files directly, so Obsidian doesn't need to be open. Only apps that run local MCP servers can use it; web versions (claude.ai, chatgpt.com, the Gemini website) can't reach your computer.

**Claude** (Claude Desktop, including its Cowork and Code tabs). Download `rca.mcpb` from the [latest release](../../releases/latest), open it, and choose your vault folder when Claude Desktop asks. Claude then uses the library when you mention it ("my references", "RCA"). Claude Code in a terminal doesn't use Claude Desktop's extensions; add the server there as for other apps below.

**Codex** (the app, the command line and the IDE extension). Turn on the Codex option in the settings and click Connect, then restart Codex. Connect adds an `rca` server to `~/.codex/config.toml`, which all three share, and writes the server file, `mcp-server.cjs`, to the plugin's folder. In Codex, type `/mcp` to check that `rca` is listed.

**Gemini** (the Gemini desktop app) **and other apps.** These run the same `mcp-server.cjs`, so first turn on the Codex option and click Connect once, even if you don't use Codex: that writes the file, and while the option is on the plugin keeps it current after each update. Then add a local MCP server in the app. In Gemini, add a custom connected app:

- Name: `RCA`
- Description: what it is and when to use it, since the app decides from this when to call it, for example: *Read-only access to my reference library in Read Cite + Agents (Obsidian): papers, abstracts, full texts and my notes. Use it when I mention RCA, my references or my papers.*
- Command, with your own paths (`which node` in Terminal gives Node's):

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

## Licenses

Read Cite + Agents is under the MIT License (see `LICENSE`). `main.js` also bundles:

- [citeproc-js](https://github.com/Juris-M/citeproc-js) by Frank Bennett, under the CPAL 1.0 or the AGPL 3.0, used by the Word add-in.
- [CSL](https://citationstyles.org/) styles (APA, GB/T 7714-2015 author-date) and locales, under CC BY-SA 3.0. The APA style is modified (datasets are labelled "[Data set]").
- [fflate](https://github.com/101arrowz/fflate) (MIT, in the Word add-in), [pinyin-pro](https://github.com/zh-lx/pinyin-pro) (MIT) and [yaml](https://github.com/eemeli/yaml) (ISC).

The full notices are in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), which the build also appends to `main.js` and packs into `rca.mcpb`.
