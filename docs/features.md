# Features and requirements

English | [简体中文](features.zh-CN.md) · [Back to the README](../README.md)

<p align="center">
  <img src="../assets/why-en.png" alt="A reference manager at heart, with AI at every step. The core: collect references (drop in PDFs, import DOI, BibTeX or RIS, or save from the browser), store them with their PDFs, highlights and notes as plain files in your vault, and cite them in Word with APA 7, GB/T 7714 or any CSL style. What makes it different: 1. Read a paper with AI: select a passage and ask the AI to explain it. 2. Ask your whole library: an Agent searches and reads all your papers and cites a page and a quote for every claim. 3. Keep every reference accurate: give it a loose citation or a link, and the AI finds the work online and fills in the details, confirmed with the DOI registry. 4. Check citations from your AI app: Claude, Codex and Gemini can read your library, read-only, and check the citations in your drafts. Your own AI, no account, no fees, no telemetry, plain files you keep.">
</p>

## Features

- **Reference library**: references as notes in your vault (`ReadCiteAgents/References`), with collections, a library table, and import from DOI, ISBN, arXiv, BibTeX, RIS and other formats. Metadata is looked up online.
- **Add from PDF**: drop PDFs on the library and each is identified by its DOI or title. A reference counts as verified only when the PDF's own text agrees with the registry record. The PDF is copied into the library and linked.
- **Save from the browser**: a Chrome or Edge extension saves the paper you're reading, with its PDF when you have access, the way Add from PDF does: it counts as verified only when the registry record agrees with the page.
- **PDF reader**: highlight or underline passages in four colours and comment on them, saved in the reference's note.
- **Full text and search** (optional): converts PDFs and Word files to Markdown with [Docling](https://github.com/docling-project/docling), so you and the AI can search and read them page by page.
- **AI** (optional): an Agent for research questions over your whole library (and questions about the library itself, such as what a collection holds), which also checks the citations in a passage you paste against the papers cited, "Ask this paper" for one paper, AI help when adding a reference, and new citation styles written by the AI. Answers cite papers as `[citekey, p. N, "quote"]`. AI search profiles, a search card per paper made from its full text, help the Agent find every paper that bears on a question ([why and how](getting-started.md#ai-search-profiles)).
- **Integrations** (optional): a Word add-in for citations and bibliographies (APA 7 and GB/T 7714 built in, or any CSL style you add), and read-only access to the library over MCP from Claude, Codex, Gemini and other apps that run local MCP servers.

Every optional feature has a card with a switch in Settings → Read Cite + Agents. The card says whether the feature is ready, and opens when something still needs setting up.

## Requirements

Desktop only (macOS, Windows, Linux). The core library and reader need nothing else; the optional parts need software you install yourself:

| Part | Needs |
|---|---|
| Full text and search | [Docling](getting-started.md#3-full-text-docling) 2.69.1 (`pip install docling==2.69.1`); the settings give you one command that installs it. On a Mac with Apple silicon, macOS 14 or later |
| AI | One of three: a **ChatGPT plan** that other apps may use (Plus or Pro), through Continue with ChatGPT in the settings (the default); an **API key**, paid per use, from [OpenAI](https://platform.openai.com/api-keys) or [OpenRouter](https://openrouter.ai/settings/keys); or a **command-line tool**: [Claude Code](https://docs.anthropic.com/en/docs/claude-code), signed in with your own Anthropic account or subscription, or [Codex](https://developers.openai.com/codex/cli), signed in with your ChatGPT account |
| Word citations | Microsoft Word (desktop) on macOS or Windows |
| Browser extension | Google Chrome or Microsoft Edge on the same computer |
| AI apps (MCP) | Claude Desktop, Codex, Gemini or another app that runs local MCP servers, and Node.js 18 or later |

Step-by-step setup for each: [Word citations](word.md), [Browser extension](browser.md) and [AI apps (MCP)](ai-apps.md).
