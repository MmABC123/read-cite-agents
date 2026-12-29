# Getting started

English | [简体中文](getting-started.zh-CN.md) · [Back to the README](../README.md)

The reference library, the PDF reader, highlights and Add from PDF work as soon as the plugin is on, with nothing else installed. Only two things come from outside the plugin, and you set them up yourself: Docling, for the full text of your papers, and an AI of your own, for the Agent and the other AI features.

![Two things to set up yourself: install Docling for full text, and connect your own AI (a ChatGPT plan, an API key, or a command-line tool)](../assets/setup-en.png)

Sections [3](#3-full-text-docling) and [4](#4-ai) explain each: why it's needed, what you get, what still works without it, and how to set it up. The plugin's own add-ons for Word, the browser and other AI apps are optional, and each have [a page of their own](#optional-add-ons).

Settings → Read Cite + Agents has one card per feature, with its switch and a line saying whether it is ready. What still needs setting up is open; the rest is folded, and opens with a click. Full text and AI are on from the start; Word citations, the browser extension and AI apps are off until you want them. Switching a feature off takes its buttons, commands and settings away.

## 1. Install and open

- **From Obsidian** (once the plugin is listed): Settings → Community plugins → Browse, search for Read Cite + Agents, install and enable it.
- **By hand:** download `main.js`, `manifest.json` and `styles.css` from the [latest release](../../../releases/latest) into a new folder `.obsidian/plugins/rca` in your vault, then enable Read Cite + Agents under Settings → Community plugins.

The first time it runs, the plugin makes a `ReadCiteAgents` folder in your vault. Each reference is a note in `ReadCiteAgents/References/Items`, and its PDF goes in `ReadCiteAgents/References/PDFs`. These are ordinary files, so they sync and back up with the rest of your vault.

**Optional: your email for lookups.** In Settings → Reading and library, Email for metadata lookups. OpenAlex and Crossref give requests that carry a contact email a faster, more reliable service. The email goes only to them.

## 2. Add your first references

None of this needs extra software:

- **By DOI or ISBN:** the library's Add button → Add by DOI / ISBN. The details are looked up for you.
- **From another reference manager:** export from Zotero, EndNote or Mendeley as RIS, BibTeX or CSL-JSON, then Add → Import. Journal articles with a DOI are then checked in the background: an empty volume, issue or pages is filled in, and an online-first year becomes the issue's year. Anything else stays as it was in the file.
- **From PDFs:** drop PDF files on the library. Each is identified by its DOI or title and checked against its own text before it is added, and the PDF is copied in and linked.

![Three PDFs dropped on the library are identified, verified and added with their full text](../assets/demo/howto-add-from-pdf.webp)

Open a reference's PDF to read it, highlight, underline and comment. Everything you mark is saved in the reference's note.

![A passage in a PDF is highlighted, another gets a comment in a chosen colour](../assets/demo/howto-highlight.webp)

![The highlighter is switched on and text is marked by dragging, then the Annotations tab lists and filters every annotation](../assets/demo/howto-annotations.webp)

## 3. Full text (Docling)

**What it is.** [Docling](https://github.com/docling-project/docling) is a free, open-source tool that turns PDFs and Word files into clean, structured text. It runs on your computer; your PDFs are not uploaded anywhere.

**Why it's needed.** A PDF is made for printing, not for reading by a program. Its text is letters placed on a page: two-column layouts, running heads, footnotes, tables and hyphenated line breaks come out jumbled when the text is simply copied out. Docling reads the layout the way a person does: columns in order, headings as headings, tables as tables, and scanned pages with OCR. The plugin saves the result as Markdown next to the reference, with a marker at the start of each page.

**What you get.**
- **Search inside your papers** from the library's search box, not just their titles and abstracts. Each paper found by its text shows the passage and its page; click the page to open the PDF there. To find an author, a journal or a year without the papers that cite them, switch the search from **All** to **Citation info**.
- **AI answers from the papers themselves.** The AI reads whole papers and quotes the exact sentence with its page; clicking a citation opens the PDF on that sentence. The plugin checks that every quote really is in the paper and drops any that isn't.
- **The Agent finds papers by what they say**, however a question is worded, not only by their titles.
- **Citation links:** which papers in your library each paper cites, recorded in its note.
- **Checking your citations** from Claude, Codex or Gemini compares your sentence with the paper's text, not just its abstract.

**Without it,** everything else still works, but the AI has only titles and abstracts. Ask this paper then shows "Abstract only", and answers can't quote pages.

**What it costs.** Docling is a large install, because it brings machine-learning libraries: expect a few gigabytes. It downloads its models once, the first time it runs. Converting a paper takes from several seconds to a minute or so, plus about 15 seconds for a paper with formulas (Recognize formulas, in the Full text card under More options, can turn that off).

**Set it up.** Settings → Read Cite + Agents → Full text gives you two ways. A plugin may not install other software itself, so you start it:

- **One command.** Click **Copy command**, paste it into Terminal (on Windows, PowerShell) and press Enter. It installs [uv](https://docs.astral.sh/uv/), a Python installer, in `~/.local/bin`, and then Docling, with the Python it needs, in a folder of its own, `docling-env` in your home folder. You don't need Python beforehand. It takes several minutes. A Mac with Apple silicon needs macOS 14 or later.
- **Your AI.** Click **Copy instructions** and paste them into Claude Code, Codex or another AI that can run commands on your computer. It installs Docling and deals with what goes wrong.

![The install command is copied from the Full text settings, the settings find Docling once it is installed, and a paper is converted and its text searched](../assets/demo/howto-docling.webp)

Leave the settings open: they notice when Docling is installed, and then offer to convert the papers you already have. To remove Docling later, delete the `docling-env` folder.

**Why version 2.69.1.** The plugin was checked with this version. In our tests the newest one, 2.159.2, ran some numbers in tables together, so the AI could read the wrong numbers. If you have a newer version, the Full text card says so and gives you the command that puts this one in `docling-env`; a Docling installed elsewhere stays as it is. Afterwards the card offers to convert again the papers the newer version may have affected.

### Or install it by hand

1. **Python 3.** Docling needs Python 3.9 or later; 3.10 to 3.12 are the safest choices ([Docling's installation page](https://docling-project.github.io/docling/installation/) has the details). See what you have in Terminal with `python3 --version` (on Windows, in Command Prompt: `py --version`). If there is none, or it is older, install one from [python.org](https://www.python.org/downloads/). On a Mac, the first `python3` may offer to install Apple's command line developer tools: accept, or install Python from python.org instead.
2. **Install Docling** in a folder of its own (a "virtual environment"), so it stays apart from other Python software. In Terminal:

   ```bash
   python3 -m venv ~/docling-env
   ```

   ```bash
   ~/docling-env/bin/python -m pip install --upgrade pip
   ```

   ```bash
   ~/docling-env/bin/python -m pip install docling==2.69.1
   ```

   On Windows, in Command Prompt: `py -m venv %USERPROFILE%\docling-env`, then `%USERPROFILE%\docling-env\Scripts\python -m pip install --upgrade pip`, then `%USERPROFILE%\docling-env\Scripts\python -m pip install docling==2.69.1`. This downloads a few gigabytes and can take several minutes. In mainland China, see **In mainland China** below.
3. **Connect it.** In Settings → Full text, leave the path empty and click **Test**. The plugin looks in `~/docling-env` (and the usual Python installs), fills in the path, and says it's ready. If you installed Docling somewhere else, enter that Python's full path and click Test; this command prints it:

   ```bash
   ~/docling-env/bin/python -c "import sys; print(sys.executable)"
   ```

   (On Windows: `%USERPROFILE%\docling-env\Scripts\python -c "import sys; print(sys.executable)"`.)

### Afterwards

The first conversion takes longer: Docling downloads its models then (about a gigabyte, once).

**In mainland China.** Two downloads can be slow or fail there: the install, from PyPI, and Docling's models, from Hugging Face (`huggingface.co`).
- **With the command from the settings:** under Download from, choose Mirrors in mainland China before you copy it. That sets both, and needs Python 3.10 to 3.12 on the computer.
- **By hand:** install from a PyPI mirror, such as Tsinghua University's: `~/docling-env/bin/python -m pip install docling==2.69.1 -i https://pypi.tuna.tsinghua.edu.cn/simple`.
- For the models, enter a Hugging Face mirror in Settings → Full text → More options → Model download address, such as `https://hf-mirror.com`, before the first conversion. Docling then downloads its models from there; once they are downloaded, the address is no longer needed.

**If it doesn't work.** Test, and a conversion that fails, say what went wrong and what to do:

| The message says | What to do |
|---|---|
| There is no Python at … | The path is wrong. Empty the field and click Test, or copy the path with the command above. |
| Docling isn't installed in this Python | The path is a different Python from the one you installed Docling in. Run the command the message shows, or set the path to `~/docling-env/bin/python`. |
| Docling's install is incomplete | An install was interrupted. Run the command the message shows. |
| Docling couldn't download its models | Check the internet connection, or set a Model download address (above). |
| This Python may be too old for Docling | Use the command from the settings, which brings its own Python, or install Python 3.10 to 3.12 and do step 2 again with it. |

If `pip install` itself fails, update pip (the second command in step 2) and try again; "No matching distribution" usually means a Python that is too old or too new for Docling.

**Then.** PDFs you add from now on, by dropping them or with the browser extension, are converted by themselves. For references you already have, the Full text card offers to convert them all at once; or select some in the library, right-click and choose Convert to Markdown. A reference's status in the reference panel changes from "PDF only" to "full text".

## 4. AI

**What it's for.**
- **The Agent:** questions about your whole library ("What do these studies say about sleep before learning?"), answered from the papers with page citations. It also answers questions about the library itself, such as what a collection holds. Paste a passage with its citations and ask whether they are accurate, and it goes straight to the papers cited, reads those and nothing else, and gives each sentence a verdict with the page.
- **Ask this paper:** questions about the paper you're reading, or about a passage you select.
- **Add a reference with AI:** give it a loose citation, a title or a link, and it finds the work and fills in the form. A message that is only a DOI or ISBN is looked up without the AI.
- **New citation styles:** for a style the official style repository lacks, or a change to one, tell it your journal or the style you want, and it writes a citation style for Word, checked on sample references before you save it. See [Word citations](word.md).
- **AI search profiles:** a search card per paper, made from its full text, which helps the Agent find every paper that bears on a question. See [below](#ai-search-profiles).

![Add a reference with AI: a loose citation becomes a filled reference form, which is then created](../assets/demo/howto-ai-reference.webp)

**Why you choose an AI.** The plugin has no AI and no account of its own, and charges nothing. It uses an AI you already have, under your own account:

| Choose | Install | Set up |
|---|---|---|
| **ChatGPT plan** (the default, easiest) | Nothing | Click Continue with ChatGPT in the settings and sign in in your browser. Needs a plan that lets other apps use it (Plus or Pro). |
| **API key**: OpenAI or OpenRouter | Nothing | Paste a key in the settings: an [OpenAI key](https://platform.openai.com/api-keys), or an [OpenRouter key](https://openrouter.ai/settings/keys), which reaches many companies' models (OpenAI, Anthropic, Google, DeepSeek, Qwen and more). Paid per use on your account there, separate from any subscription; the line under each answer shows the tokens it used. |
| **Command-line tool**: Claude Code or Codex | [Claude Code](https://docs.anthropic.com/en/docs/claude-code) or [Codex](https://developers.openai.com/codex/cli) | Sign in to the tool with its own account: Anthropic for Claude Code, ChatGPT for Codex. |

Choose under Settings → AI → Connect with, then the service or tool. The AI card then shows your ChatGPT account, the key's last four characters, or the tool and its version. With a command-line tool, Detect finds it if Obsidian doesn't. With an API key, the Main model and Fast model fields come right below the key: type a model ID, such as `deepseek/deepseek-v4.1-flash` on OpenRouter, or pick from the list that appears as you type. With OpenRouter, any model that supports structured outputs works; the list shows only those.

**Another model for one chat.** The button next to Web, under the input of the Agent and of Ask this paper, shows the model that answers. Click it to choose another model or effort for that chat, among the models of the AI chosen under Connect with; "Default" goes back to the Main model in the settings. You can change it in the middle of a conversation, and the line under each answer names the model that wrote it. The Agent reads each paper with the Fast model in the settings. It sends your whole library's titles and abstracts at once, so it needs a model with a large context.

![The model of one chat is changed from the button under its input, then its effort, and Default goes back to the model in the settings](../assets/demo/howto-choose-model.webp)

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

These come with the plugin, so there is nothing to sign up for. Each is off until you switch it on in the settings. Each has its own page:

| Add-on | What it gives you | What it needs |
|---|---|---|
| [Word citations](word.md) | Citations and a bibliography in Word, in APA, GB/T 7714 or another style | Word on macOS or Windows |
| [Browser extension](browser.md) | Save the paper you're reading, with its PDF, in one click | Chrome or Edge |
| [AI apps (MCP)](ai-apps.md) | Ask Claude, Codex or Gemini about your library, and check your drafts' citations there | Node.js |
