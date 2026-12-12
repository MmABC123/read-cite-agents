# AI 应用（MCP）

[English](ai-apps.md) | 简体中文 · [返回 README](../README.zh-CN.md)

![Codex 对照文献库里的论文，核查一段话中的三条引用](../assets/demo/check-citations.webp)

**需要：** Claude Desktop、Codex、Gemini 或其他能运行本地 MCP 服务器的应用，以及 Node.js 18 或更新版本。不需要打开 Obsidian。

**它能做什么。** MCP 是 AI 应用调用工具的一种通用标准。有了它，Claude Desktop、Codex、Gemini 等电脑上的应用就能用它们自己的模型搜索、阅读你的文献库。你可以在 Claude 里问关于你论文的问题，或者让 Codex 对照被引论文，核查你写的一段话里的引用。访问是只读的，任何应用都改不了你的 vault。

**Claude**（Claude Desktop，包括其中的 Cowork 和 Code 标签页）。从[最新发布版](../../../releases/latest)下载 `rca.mcpb`，打开它，在 Claude Desktop 询问时选择你的 vault 文件夹。之后你提到文献库时（"我的文献"、"RCA"），Claude 就会使用它。终端里的 Claude Code 不使用 Claude Desktop 的扩展，要像下面的其他应用那样添加服务器。

**Codex**（桌面应用、命令行和 IDE 扩展）。在设置的 Features 里开启 AI apps (MCP)，点 Codex 旁边的 Copy settings。这会把服务器文件 `mcp-server.cjs` 写到插件文件夹，并复制一段带你实际路径的 `[mcp_servers.rca]` 配置。把它粘贴到 `~/.codex/config.toml` 末尾（三种 Codex 共用这个文件；没有就新建一个），然后重启 Codex。在 Codex 里输入 `/mcp`，确认列表里有 `rca`；配置指向当前 vault 后，设置页会显示 Set up。要移除时，删掉这一段即可。

**Gemini**（Gemini 桌面应用）**和其他应用。** 它们运行同一个 `mcp-server.cjs`。开启 AI apps (MCP)，点 Gemini and other apps 旁边的 Copy command：这会写出服务器文件（之后每次更新插件都会保持它是最新的），并复制带你实际路径的启动命令。然后在应用里添加一个本地 MCP 服务器。在 Gemini 里，添加一个自定义连接应用：

- 名称：`RCA`
- 描述：说明它是什么、什么时候用，因为应用要根据这段描述决定何时调用它。例如：*Read-only access to my reference library in Read Cite + Agents (Obsidian): papers, abstracts, full texts and my notes. Use it when I mention RCA, my references or my papers.*
- 命令：粘贴刚才复制的那条，形如：

  ```
  /opt/homebrew/bin/node /path/to/vault/.obsidian/plugins/rca/mcp-server.cjs --vault /path/to/vault
  ```

- 文件访问：服务器只读取 vault，不需要完全的文件访问权限；如果被问到，允许访问 vault 文件夹即可。

如果应用要求把命令和参数分开填写，命令填 `node`（它的完整路径），参数填 `/path/to/vault/.obsidian/plugins/rca/mcp-server.cjs --vault /path/to/vault`。插件更新改变了工具之后，如果应用还记着旧的工具列表，就把服务器删掉再重新添加。

**为什么需要 Node.js。** 文献库的 MCP 服务器是一个小程序，由 AI 应用在 Obsidian 之外自行启动，所以即使 Obsidian 关着也能用。运行它需要 Node.js。如果没有，从 [nodejs.org](https://nodejs.org/) 安装（18 或更新版本）；在终端输入 `node --version` 可以查看。

**它提供什么。** 电脑上的 AI 应用可以通过一个只读的 MCP 服务器使用文献库。它有五个工具：`find_references`、`get_reference`、`search_fulltext`、`read_fulltext` 和 `check_citations`。它从不修改你的 vault，自己不调用任何 AI（每个应用用自己的模型回答），而且直接读取 vault 里的文件，所以不需要打开 Obsidian。只有能运行本地 MCP 服务器的应用才能用它；网页版（claude.ai、chatgpt.com、Gemini 网站）访问不到你的电脑。Claude Desktop 打开一个文件就能装好；Codex 和其他应用，设置页会直接给出要粘贴的内容。

---

**下一步：** [Word 引用](word.zh-CN.md) · [浏览器扩展](browser.zh-CN.md) · [快速上手](getting-started.zh-CN.md)
