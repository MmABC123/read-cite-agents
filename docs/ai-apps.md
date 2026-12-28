# AI apps (MCP)

English | [简体中文](ai-apps.zh-CN.md) · [Back to the README](../README.md)

![Codex checks three citations in a paragraph against the papers in the library](../assets/demo/check-citations.webp)

**Needs:** Claude Desktop, Codex, Gemini or another app that runs local MCP servers, and Node.js 18 or later. Obsidian doesn't need to be open.

**What it's for.** MCP is a standard way for AI apps to use tools. With it, Claude Desktop, Codex, Gemini and other apps on your computer can search and read your library, with their own models. You can ask Claude about your papers, or have Codex check the citations in a paragraph you wrote against the papers it cites. The access is read-only: no app can change your vault.

**Claude** (Claude Desktop, including its Cowork and Code tabs). Download `rca.mcpb` from the [latest release](../../../releases/latest), open it, and choose your vault folder when Claude Desktop asks. Claude then uses the library when you mention it ("my references", "RCA"). Claude Code in a terminal doesn't use Claude Desktop's extensions; add the server there as for other apps below.

**Codex** (the app, the command line and the IDE extension). Switch on AI apps (MCP) in the settings, reload the plugin, and click Copy settings next to Codex. That writes the server file, `mcp-server.cjs`, to the plugin's folder and copies an `[mcp_servers.rca]` table with your paths. Paste it at the end of `~/.codex/config.toml`, which all three share (create the file if there is none), and restart Codex. In Codex, type `/mcp` to check that `rca` is listed; the settings say Set up once it points at this vault. To remove it, delete that table.

**Gemini** (the Gemini desktop app) **and other apps.** These run the same `mcp-server.cjs`. Turn on AI apps (MCP) and click Copy command next to Gemini and other apps: that writes the file, which the plugin then keeps current after each update, and copies the command with your paths. Then add a local MCP server in the app. In Gemini, add a custom connected app:

- Name: `RCA`
- Description: what it is and when to use it, since the app decides from this when to call it, for example: *Read-only access to my reference library in Read Cite + Agents (Obsidian): papers, abstracts, full texts and my notes. Use it when I mention RCA, my references or my papers.*
- Command: paste the one you copied. It looks like this:

  ```
  /opt/homebrew/bin/node /path/to/vault/.obsidian/plugins/rca/mcp-server.cjs --vault /path/to/vault
  ```

- File access: the server only reads the vault, so full file access isn't needed; allow the vault folder if asked.

Apps that ask for the command and its arguments separately take `node` (its full path) as the command, and `/path/to/vault/.obsidian/plugins/rca/mcp-server.cjs --vault /path/to/vault` as the arguments. After an update that changes the tools, remove the server from the app and add it again if the app keeps an old list of tools.

**Why Node.js.** The library's MCP server is a small program that the AI app starts on its own, outside Obsidian, so it works even when Obsidian is closed. Node.js is what runs it. Install it from [nodejs.org](https://nodejs.org/) (version 18 or later) if you don't have it; `node --version` in Terminal tells you.

**What it offers.** A read-only MCP server with five tools: `find_references`, `get_reference`, `search_fulltext`, `read_fulltext` and `check_citations`. It never changes your vault, calls no AI of its own (each app answers with its own model), and reads the vault's files directly, so Obsidian doesn't need to be open. Only apps that run local MCP servers can use it; web versions (claude.ai, chatgpt.com, the Gemini website) can't reach your computer. Claude Desktop installs from one file, and for Codex and other apps the settings give you exactly what to paste.

---

**Next:** [Word citations](word.md) · [Browser extension](browser.md) · [Getting started](getting-started.md)
