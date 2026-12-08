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

Open a reference's PDF to read it, highlight, underline and comment. Everything you mark is saved in the reference's note.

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

**Set it up:** turn on Word citations under Features, click Trust next to the certificate, then follow [Word citations](../README.md#word-citations) in the README to sideload the add-in. Obsidian must be running while you cite.

### Browser extension

**What it's for.** On a paper's page at a publisher, click the extension: it reads the page, confirms the reference with the DOI registry, finds the PDF you have access to, checks it is the same paper, and saves both to your library. With full text on, the PDF is converted too.

**Why the setup steps.** The extension isn't in the Chrome Web Store, so you load it in developer mode. It talks only to the plugin on your computer, and the pairing code makes sure only your extension can: web pages can't.

**Set it up:** see [Browser extension](../README.md#browser-extension-chrome-edge) in the README.

### AI apps (MCP)

**What it's for.** MCP is a standard way for AI apps to use tools. With it, Claude Desktop, Codex, Gemini and other apps on your computer can search and read your library, with their own models. You can ask Claude about your papers, or have Codex check the citations in a paragraph you wrote against the papers it cites. The access is read-only: no app can change your vault.

**Why Node.js.** The library's MCP server is a small program that the AI app starts on its own, outside Obsidian, so it works even when Obsidian is closed. Node.js is what runs it. Install it from [nodejs.org](https://nodejs.org/) (version 18 or later) if you don't have it; `node --version` in Terminal tells you.

**Set it up:** see [Reading the library from AI apps](../README.md#reading-the-library-from-ai-apps-mcp) in the README. Claude Desktop installs from one file, and for Codex and other apps the settings give you exactly what to paste.
