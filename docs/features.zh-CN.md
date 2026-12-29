# 功能与运行需要

[English](features.md) | 简体中文 · [返回 README](../README.zh-CN.md)

<p align="center">
  <img src="../assets/why-zh.png" alt="本质是一个参考文献软件，但每一步都有 AI。核心：收集文献（拖入 PDF，导入 DOI、BibTeX、RIS，或从浏览器保存），把文献、PDF、高亮和笔记作为普通文件存在仓库里，并在 Word 里用 APA 7、GB/T 7714 或任意 CSL 格式引用。不同之处：1. AI 陪你读一篇论文：选中一段让 AI 解释。2. 向整个文献库提问：Agent 检索并阅读所有论文，每个论断都标出页码和原文。3. 让每条文献信息准确：给一条不完整的引用或链接，AI 上网找到文献、填好信息，并向 DOI 登记机构确认。4. 在 AI 应用里核查引用：Claude、Codex 和 Gemini 可以只读访问文献库，核查稿子里的引用。用你自己的 AI，不用注册，不收费，无遥测，数据都是普通文件。">
</p>

## 功能

- **文献库**：每条文献是 vault 里的一篇笔记（`ReadCiteAgents/References`），支持分组（collections）、文献表格，可以从 DOI、ISBN、arXiv、BibTeX、RIS 等格式导入。元数据会在线查询。
- **从 PDF 添加**：把 PDF 拖进文献库，每篇按 DOI 或标题识别。只有 PDF 自身的文字与登记记录一致，才算已核实。PDF 会复制进文献库并建立链接。
- **从浏览器保存**：Chrome 或 Edge 扩展保存你正在看的论文；你有权限时连同 PDF 一起保存。做法和"从 PDF 添加"相同：只有登记记录与页面一致，才算已核实。
- **PDF 阅读器**：用四种颜色高亮或划线并写批注，保存在该文献的笔记里。
- **全文与搜索**（可选）：用 [Docling](https://github.com/docling-project/docling) 把 PDF 和 Word 文件转成 Markdown，你和 AI 都能逐页搜索、阅读。
- **AI**（可选）：Agent 回答涉及整个文献库的研究问题（也能回答关于文献库本身的问题，比如某个分组里有什么），也能把你贴上的一段文字里的引用和被引论文逐句核对；"Ask this paper" 针对单篇论文提问；添加文献和新建引用格式时也可以用 AI。回答以 `[citekey, p. N, "原文"]` 的形式引用论文。AI 搜索档案（AI search profiles）根据全文为每篇论文生成一张检索卡片，帮助 Agent 找全与问题相关的论文（[为什么做、怎么做](getting-started.zh-CN.md#ai-搜索档案ai-search-profiles)）。
- **外部集成**（可选）：Word 加载项，用于插入引用和生成参考文献（内置 APA 7 和 GB/T 7714，也可以添加任意 CSL 格式）；还可以通过 MCP 让 Claude、Codex、Gemini 等能运行本地 MCP 服务器的应用只读访问文献库。

所有可选功能在 Settings → Read Cite + Agents 里各有一张带开关的卡片。卡片上写明是否就绪，还没设置好的会自动展开。

## 运行需要什么

仅支持桌面端（macOS、Windows、Linux）。文献库和阅读器本身不需要别的软件；可选部分需要你自己安装以下软件：

| 部分 | 需要 |
|---|---|
| 全文与搜索 | [Docling](getting-started.zh-CN.md#3-全文docling) 2.69.1（`pip install docling==2.69.1`），设置里有一条命令可以直接安装。Apple 芯片的 Mac 需要 macOS 14 或更新版本 |
| AI | 三选一：允许其他应用使用的 **ChatGPT 订阅**（Plus 或 Pro），在设置里点 Continue with ChatGPT（默认方式）；按用量付费的 **API key**，来自 [OpenAI](https://platform.openai.com/api-keys) 或 [OpenRouter](https://openrouter.ai/settings/keys)；或者**命令行工具**：[Claude Code](https://docs.anthropic.com/en/docs/claude-code)，用你自己的 Anthropic 账号或订阅登录；[Codex](https://developers.openai.com/codex/cli)，用你的 ChatGPT 账号登录 |
| Word 引用 | macOS 或 Windows 上的 Microsoft Word 桌面版 |
| 浏览器扩展 | 同一台电脑上的 Google Chrome 或 Microsoft Edge |
| AI 应用（MCP） | Claude Desktop、Codex、Gemini 或其他能运行本地 MCP 服务器的应用，以及 Node.js 18 或更新版本 |

各自的逐步设置方法：[Word 引用](word.zh-CN.md)、[浏览器扩展](browser.zh-CN.md)和 [AI 应用（MCP）](ai-apps.zh-CN.md)。
