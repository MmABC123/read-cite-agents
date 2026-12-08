# Getting started

English | [简体中文](getting-started.zh-CN.md) · [Back to the README](../README.md)

The reference library, the PDF reader, highlights and Add from PDF work as soon as the plugin is on, with nothing else installed. Only two things come from outside the plugin, and you set them up yourself: Docling, for the full text of your papers, and an AI of your own, for the Agent and the other AI features.

![Two things to set up yourself: install Docling for full text, and connect your own AI (a ChatGPT plan, an API key, or a command-line tool)](../assets/setup-en.png)

Sections [3](#3-full-text-docling) and [4](#4-ai) explain each: why it's needed, what you get, what still works without it, and how to set it up. The plugin's own add-ons for Word, the browser and other AI apps are optional, and come [at the end](#optional-add-ons).

Settings → Read Cite + Agents starts with a status list: one line per part that is on, saying whether it is ready or what it still needs. Click a line to go to its settings. A part you won't use can be switched off under Features, and its buttons, commands and settings go away.

## 1. Install and open

- **From Obsidian** (once the plugin is listed): Settings → Community plugins → Browse, search for Read Cite + Agents, install and enable it.
- **By hand:** download `main.js`, `manifest.json` and `styles.css` from the [latest release](../../../releases/latest) into a new folder `.obsidian/plugins/rca` in your vault, then enable Read Cite + Agents under Settings → Community plugins.

The first time it runs, the plugin makes a `ReadCiteAgents` folder in your vault. Each reference is a note in `ReadCiteAgents/References/Items`, and its PDF goes in `ReadCiteAgents/References/PDFs`. These are ordinary files, so they sync and back up with the rest of your vault.

**Optional: your email for lookups.** In Settings → Reference library, Email for metadata lookups. OpenAlex and Crossref give requests that carry a contact email a faster, more reliable service. The email goes only to them.

## 2. Add your first references

None of this needs extra software:

- **By DOI or ISBN:** the library's Add button → Add by DOI / ISBN. The details are looked up for you.
- **From another reference manager:** export from Zotero, EndNote or Mendeley as RIS, BibTeX or CSL-JSON, then Add → Import.
- **From PDFs:** drop PDF files on the library. Each is identified by its DOI or title and checked against its own text before it is added, and the PDF is copied in and linked.

![Three PDFs dropped on the library are identified, verified and added with their full text](../assets/demo/howto-add-from-pdf.webp)

Open a reference's PDF to read it, highlight, underline and comment. Everything you mark is saved in the reference's note.

![A passage in a PDF is highlighted, another gets a comment in a chosen colour](../assets/demo/howto-highlight.webp)

![The highlighter is switched on and text is marked by dragging, then the Annotations tab lists and filters every annotation](../assets/demo/howto-annotations.webp)

## 3. Full text (Docling)

**What it is.** [Docling](https://github.com/docling-project/docling) is a free, open-source tool that turns PDFs and Word files into clean, structured text. It runs on your computer; your PDFs are not uploaded anywhere.

**Why it's needed.** A PDF is made for printing, not for reading by a program. Its text is letters placed on a page: two-column layouts, running heads, footnotes, tables and hyphenated line breaks come out jumbled when the text is simply copied out. Docling reads the layout the way a person does: columns in order, headings as headings, tables as tables, and scanned pages with OCR. The plugin saves the result as Markdown next to the reference, with a marker at the start of each page.

**What you get.**
- **Search inside your papers**, not just their titles and abstracts.
- **AI answers from the papers themselves.** The AI reads whole papers and quotes the exact sentence with its page; clicking a citation opens the PDF on that sentence. The plugin checks that every quote really is in the paper and drops any that isn't.
- **The Agent finds papers by what they say**, however a question is worded, not only by their titles.
- **Citation links:** which papers in your library each paper cites, recorded in its note.
- **Checking your citations** from Claude, Codex or Gemini compares your sentence with the paper's text, not just its abstract.

**Without it,** everything else still works, but the AI has only titles and abstracts. Ask this paper then shows "Abstract only", and answers can't quote pages.

**What it costs.** Docling is a large install, because it brings machine-learning libraries: expect a few gigabytes. It downloads its models once, the first time it runs. Converting a paper takes from several seconds to a minute or so, plus about 15 seconds for a paper with formulas (Recognize formulas, under Advanced, can turn that off).

**Set it up.**

1. Make sure you have Python 3. On macOS, `python3 --version` in Terminal tells you; otherwise install it from [python.org](https://www.python.org/downloads/). Docling's [installation page](https://docling-project.github.io/docling/installation/) says which versions it supports.
2. Install Docling in a folder of its own (a "virtual environment"), so it stays apart from other Python software:

   ```bash
   python3 -m venv ~/docling-env
   ~/docling-env/bin/pip install docling
   ```

   On Windows: `py -m venv %USERPROFILE%\docling-env`, then `%USERPROFILE%\docling-env\Scripts\pip install docling`.
3. Get the full path of that Python (the plugin needs the whole path; `~` won't do):

   ```bash
   ~/docling-env/bin/python -c "import sys; print(sys.executable)"
   ```

4. Paste the path into Settings → Full text (Docling) → Docling's Python, and click Test. "✓ Docling … is ready" means it works.

**Then.** PDFs you add from now on, by dropping them or with the browser extension, are converted by themselves. For references you already have, select them in the library, right-click and choose Convert to Markdown. A reference's status in the reference panel changes from "PDF only" to "full text".

## 4. AI

**What it's for.**
- **The Agent:** questions about your whole library ("What do these studies say about sleep before learning?"), answered from the papers with page citations. It also answers questions about the library itself, such as what a collection holds.
- **Ask this paper:** questions about the paper you're reading, or about a passage you select.
- **AI help when adding a reference:** give it a loose citation or a link, and it finds the work and fills in the form.
- **AI search profiles:** a search card per paper, made from its full text, which helps the Agent find every paper that bears on a question. See [below](#ai-search-profiles).

![The AI help turns a loose citation into a filled reference form, which is then created](../assets/demo/howto-ai-reference.webp)

**Why you choose an AI.** The plugin has no AI and no account of its own, and charges nothing. It uses an AI you already have, under your own account:

| Choose | Install | Set up |
|---|---|---|
| **ChatGPT plan** (the default, easiest) | Nothing | Click Continue with ChatGPT in the settings and sign in in your browser. Needs a plan that lets other apps use it (Plus or Pro). |
| **API key**: OpenAI or OpenRouter | Nothing | Paste a key in the settings: an [OpenAI key](https://platform.openai.com/api-keys), or an [OpenRouter key](https://openrouter.ai/settings/keys), which reaches many companies' models (OpenAI, Anthropic, Google, DeepSeek, Qwen and more). Paid per use on your account there, separate from any subscription; the line under each answer shows the tokens it used. |
| **Command-line tool**: Claude Code or Codex | [Claude Code](https://docs.anthropic.com/en/docs/claude-code) or [Codex](https://developers.openai.com/codex/cli) | Sign in to the tool with its own account: Anthropic for Claude Code, ChatGPT for Codex. |

Choose under Settings → AI → Connect with, then the service or tool. The status list then shows your ChatGPT account, the key's last four characters, or the tool and its version. With a command-line tool, Detect finds it if Obsidian doesn't. With an API key, the Main model and Fast model fields come right below the key: type a model ID, such as `deepseek/deepseek-v4.1-flash` on OpenRouter, or pick from the list that appears as you type. With OpenRouter, any model that supports structured outputs works; the list shows only those.

**Without it,** the library, the reader, full text, Word citations and the browser extension all work as before.

**Tip:** the AI is only as good as what it can read, so set up full text first.

### AI search profiles

**What it is.** A search card the AI writes for one paper from its full text, in English whatever the paper's language. It is saved in the reference's note, under "AI search profile", and the library marks the paper "AI".

**Why it's worth making.** To answer a question, the Agent first looks over your whole library to pick the papers to read, and a paper it doesn't pick is never read. Without a profile, all it has to go on is the title and abstract, and an abstract leaves out most of what a paper discusses: the questions in its literature review, a side analysis, a finding it cites on the way. The profile lists what the Agent needs to recognise the paper, whatever words your question uses:
- the 5 to 10 questions the paper gives evidence on, asked from different angles;
- the relations it tests (X → Y, with moderators and mediators) and its main findings, with pages;
- a map of its sections, and the topics it touches only in passing;
- other names for its concepts, their usual Chinese translations, and the broader fields they belong to.

**What else you get.**
- **Filter by method.** The kind of paper, its design, sample, countries, measures, theories, moderators and mediators become properties of the reference's note (`profile-…`), so an Obsidian Base can list, say, every longitudinal study in your library.
- **A tidier full text.** While making the profile, the AI also sorts out what the PDF conversion lost: the levels of the headings, hyphens split at line ends, and page numbers and running heads left in the text.

**Without it,** the Agent still answers, but it chooses papers by their titles and abstracts only, so it can miss papers that bear on a question without saying so up front.

**What it costs.** One call to the fast model per paper, which reads the full text (long papers are cut at about 60,000 tokens), on your ChatGPT plan or your API credit.

**Make them.** A profile needs the paper's full text, so set up full text first. Then:
- **For the whole library:** run the command "Make AI search profiles for references without one" from the command palette. It makes them for every paper with a full text that has no profile, or one in an older format, a few at a time.
- **For some papers:** select them in the library, right-click and choose Full text → Make AI search profile.
- **For one paper:** in the reference panel, click Make AI search profile.

Papers you add later don't get one by themselves: run the command again now and then. The line under the Agent's header says how many of your papers have one.

## Optional add-ons

These come with the plugin, so there is nothing to sign up for. Turn one on under Features only if you want it.

| Add-on | What it gives you | What it needs |
|---|---|---|
| Word citations | Citations and a bibliography in Word, in APA, GB/T 7714 or another style | Word on macOS or Windows |
| Browser extension | Save the paper you're reading, with its PDF, in one click | Chrome or Edge |
| AI apps (MCP) | Ask Claude, Codex or Gemini about your library, and check your drafts' citations there | Node.js |

### Word citations

**What it's for.** Cite while you write in Word: search your library from a side panel, insert citations, add the bibliography, and switch styles at any time. APA 7 and GB/T 7714 are built in, and you can add other CSL styles.

**Why the setup steps.** Word only loads add-ins over a secure (HTTPS) connection, even from your own computer, so the plugin makes a certificate that is valid for `localhost` only, and your system asks you to trust it. The add-in isn't in Microsoft's store, so you install it by "sideloading": putting its small manifest file where Word looks for add-ins.

**Set it up.** Turn on Word citations under Features and click Trust next to the certificate. Then sideload the add-in's manifest, which the plugin serves at `https://localhost:23121/manifest.xml`:

- macOS: save it to `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/` and restart Word.
- Windows: put it in a shared folder and add that folder as a trusted add-in catalog (File → Options → Trust Center → Trusted Add-in Catalogs).

The add-in appears under Home → Add-ins. Obsidian must be running while you cite.

**Other citation styles.** APA 7th edition and GB/T 7714-2015 (author-date) are built in. Other styles are managed in Obsidian: download a style's `.csl` file from the [CSL style repository](https://www.zotero.org/styles) and add it under Settings → Word citations → Citation styles (it goes in `ReadCiteAgents/Styles` in your vault), which also lists what any style lacks and removes styles. The add-in only picks among them, under Style → Change…, with a preview from your references. A journal's style there often only names a parent style (such as APA); the parent must be built in or added too. A style in another language than English or Chinese needs that language's `locales-xx-XX.xml` from the [CSL locales repository](https://github.com/citation-style-language/locales), added the same way, or it falls back to English. Footnote styles aren't supported. A document keeps a copy of its style, so it still formats after the style is removed, or in a vault that doesn't have it.

![The document's citation style is switched to GB/T 7714 with a preview, and every citation and the reference list follow](../assets/demo/howto-word-style.webp)

### Browser extension

**What it's for.** On a paper's page at a publisher, click the extension: it reads the page, confirms the reference with the DOI registry, finds the PDF you have access to, checks it is the same paper, and saves both to your library. With full text on, the PDF is converted too.

**Why the setup steps.** The extension isn't in the Chrome Web Store, so you load it in developer mode. It talks only to the plugin on your computer, and the pairing code makes sure only your extension can: web pages can't.

**Set it up.**

1. In the settings, turn on Browser extension under Features, reload the plugin, and click Make a pairing code.
2. Download `rca-browser.zip` from the [latest release](../../../releases/latest) and unzip it to a folder you'll keep (the extension runs from it).
3. Open `chrome://extensions` (Edge: `edge://extensions`), turn on Developer mode, click Load unpacked and choose the `rca-browser` folder.
4. Open the extension's options (its menu, or Options in its popup), paste the pairing code and click Save and test.

**Using it.** On a paper's page, click the extension's button: it shows the reference (type, authors, year, where it was published, DOI, abstract), whether the registry record confirms it, and any fields the record lacked that came from the page or OpenAlex. It also looks for the PDF (the page's link, or an open-access copy) and checks it is this paper; you can save it with the reference or leave it out. Without a PDF, save now and add it later: open the publisher's page and click again, or drag the PDF onto the reference. A reference the registries don't confirm opens in Obsidian's reference editor for you to check. On a PDF open in the browser, it opens Add from PDF in Obsidian. Obsidian must be running. To update, download the new zip, replace the folder's contents and click the reload arrow on `chrome://extensions`.

![The browser extension confirms a PLoS ONE paper with the registry, checks its PDF and saves it, and the reference opens in Obsidian](../assets/demo/howto-save-from-browser.webp)

### AI apps (MCP)

**What it's for.** MCP is a standard way for AI apps to use tools. With it, Claude Desktop, Codex, Gemini and other apps on your computer can search and read your library, with their own models. You can ask Claude about your papers, or have Codex check the citations in a paragraph you wrote against the papers it cites. The access is read-only: no app can change your vault.

**Why Node.js.** The library's MCP server is a small program that the AI app starts on its own, outside Obsidian, so it works even when Obsidian is closed. Node.js is what runs it. Install it from [nodejs.org](https://nodejs.org/) (version 18 or later) if you don't have it; `node --version` in Terminal tells you.

**What it offers.** A read-only MCP server with five tools: `find_references`, `get_reference`, `search_fulltext`, `read_fulltext` and `check_citations`. It never changes your vault, calls no AI of its own (each app answers with its own model), and reads the vault's files directly, so Obsidian doesn't need to be open. Only apps that run local MCP servers can use it; web versions (claude.ai, chatgpt.com, the Gemini website) can't reach your computer. Claude Desktop installs from one file, and for Codex and other apps the settings give you exactly what to paste.

**Claude** (Claude Desktop, including its Cowork and Code tabs). Download `rca.mcpb` from the [latest release](../../../releases/latest), open it, and choose your vault folder when Claude Desktop asks. Claude then uses the library when you mention it ("my references", "RCA"). Claude Code in a terminal doesn't use Claude Desktop's extensions; add the server there as for other apps below.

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
