<img src="assets/logo-color.svg" alt="" width="88" align="right">

# Read Cite + Agents

[English](README.md) | 简体中文

Obsidian 里的文献库：收集论文，阅读并批注 PDF，在 Word 里引用，还可以向 AI Agent 提问。它的回答来自论文原文，并标出页码。

仅支持桌面端（macOS、Windows、Linux）。插件界面为英文，下文提到的按钮和菜单保留英文原名。

装好插件，大部分功能马上就能用，只有两样需要你自己准备：Docling，用来取得论文全文；以及你自己的 AI。[快速上手](docs/getting-started.zh-CN.md)说明为什么需要它们、装了能得到什么，以及怎么设置。

[![需要你自己准备的两样东西：安装 Docling 取得全文，接入你自己的 AI（ChatGPT 订阅、API key 或命令行工具）](assets/setup-zh.png)](docs/getting-started.zh-CN.md)

## 看看它怎么用

**向 Agent 提一个研究问题。** 它检索并阅读你的论文，每个论断都标出出处论文和页码。点一下引用，PDF 就打开到被引的那句话。

![Agent 根据文献库回答一个关于睡眠与记忆的问题，点开引用后 PDF 定位到被引的句子](assets/demo/agent-question.gif)

**边读边问某一段。** 在 PDF 里选中一段，点 Ask，得到一个通俗的解释，带页码引用，也会指出这篇论文没能证明什么。

![在 PDF 中选中一段，在论文的 Ask 标签页提问，点页码引用打开出处](assets/demo/ask-about-passage.gif)

**在别的 AI 应用里核查一段话的引用。** 这里 Codex 通过 MCP 服务器读取被引的论文，对每条引用给出判断，附上页码、原文和修改建议。

![Codex 对照文献库里的论文，核查一段话中的三条引用](assets/demo/check-citations.gif)

**在 Word 里引用。** 在 Word 里搜索文献库，插入引用，生成参考文献列表，切换引用格式。

![在 Word 中从文献库插入引用和参考文献列表，再改成 GB/T 7714 格式](assets/demo/word-citations.gif)

**从 PDF 添加论文。** 把 PDF 拖进文献库：每篇按 DOI 或标题识别，并与 PDF 自身的文字核对后才加入，全文也会转换出来，供搜索和 AI 阅读。

![拖入三篇 PDF，逐篇识别、核实，连同全文加入文献库](assets/demo/add-from-pdf.gif)

**在浏览器里保存正在看的论文。** 在论文页面点一下扩展：它向 DOI 登记机构确认这条文献，检查 PDF 确实是这篇论文，然后把两者一起存进文献库。

![浏览器扩展向登记机构确认一篇 PLoS ONE 论文，检查 PDF 后保存，该文献随即在 Obsidian 中打开](assets/demo/save-from-browser.gif)

**凭零散的引用信息添加文献。** 把你知道的告诉 AI help。它检索 Crossref 和 OpenAlex，核对 DOI，查重你的文献库，然后填好表单。点 Create 之前什么都不会保存。

![AI help 把"Walker and Stickgold 2004，Neuron 那篇综述"变成填好的文献表单，然后创建](assets/demo/ai-reference.gif)

**边读边高亮、写批注。** 用四种颜色高亮或划线，加批注，所有批注都能在该文献的 Annotations 标签页找到。

![在 PDF 中高亮几段，其中一段加了批注，然后在 Annotations 标签页列出并筛选](assets/demo/pdf-annotations.gif)

## 功能

- **文献库**：每条文献是 vault 里的一篇笔记（`ReadCiteAgents/References`），支持分组（collections）、文献表格，可以从 DOI、ISBN、arXiv、BibTeX、RIS 等格式导入。元数据会在线查询。
- **从浏览器保存**：Chrome 或 Edge 扩展保存你正在看的论文；你有权限时连同 PDF 一起保存。做法和"从 PDF 添加"相同：只有登记记录与页面一致，才算已核实。
- **从 PDF 添加**：把 PDF 拖进文献库，每篇按 DOI 或标题识别。只有 PDF 自身的文字与登记记录一致，才算已核实。PDF 会复制进文献库并建立链接。
- **PDF 阅读器**：用四种颜色高亮或划线并写批注，保存在该文献的笔记里。
- **全文与搜索**（可选）：用 [Docling](https://github.com/docling-project/docling) 把 PDF 和 Word 文件转成 Markdown，你和 AI 都能逐页搜索、阅读。
- **AI**（可选）：Agent 回答涉及整个文献库的研究问题（也能回答关于文献库本身的问题，比如某个分组里有什么）；"Ask this paper" 针对单篇论文提问；填写文献时还有 AI help。回答以 `[citekey, p. N, "原文"]` 的形式引用论文。AI 搜索档案（AI search profiles）根据全文为每篇论文生成一张检索卡片，帮助 Agent 找全与问题相关的论文（[为什么做、怎么做](docs/getting-started.zh-CN.md#ai-搜索档案ai-search-profiles)）。
- **外部集成**（可选）：Word 加载项，用于插入引用和生成参考文献（内置 APA 7 和 GB/T 7714，也可以添加任意 CSL 格式）；还可以通过 MCP 让 Claude、Codex、Gemini 等能运行本地 MCP 服务器的应用只读访问文献库。

所有可选功能都可以在 Settings → Read Cite + Agents 的 Features 里关闭。设置页顶部会列出每个已开启的功能还缺什么。

## 运行需要什么

文献库和阅读器本身不需要别的软件。可选模块需要你自己安装以下软件：

| 模块 | 需要 |
|---|---|
| 全文与搜索 | 装有 `docling` 的 Python 3（`pip install docling`），并在设置里填写这个 Python 的路径 |
| AI | 以下任选其一：允许其他应用使用的 ChatGPT 订阅（Plus 或 Pro），在设置里点 Continue with ChatGPT（默认方式）；按用量付费的 API key，来自 [OpenAI](https://platform.openai.com/api-keys) 或 [OpenRouter](https://openrouter.ai/settings/keys)；或者命令行工具：[Claude Code](https://docs.anthropic.com/en/docs/claude-code) 命令行工具，用你自己的 Anthropic 账号或订阅登录；[Codex](https://developers.openai.com/codex/cli) 命令行工具，用你的 ChatGPT 账号登录 |
| Claude Desktop（MCP） | Claude Desktop，以及 Node.js 18 或更新版本 |
| Codex（MCP） | Codex，以及 Node.js 18 或更新版本 |
| Gemini 或其他应用（MCP） | 能运行本地 MCP 服务器的应用、Node.js 18 或更新版本，并开启 AI apps (MCP) 功能（见下文） |
| Word 引用 | macOS 或 Windows 上的 Microsoft Word 桌面版 |
| 浏览器扩展 | 同一台电脑上的 Google Chrome 或 Microsoft Edge |

## 披露说明

Read Cite + Agents 做的事比一般插件多，下面列出它在 vault 之外或通过网络做的所有事情：

- **网络。** 查询文献元数据时会访问 `api.crossref.org`、`api.openalex.org`、`doi.org`、`openlibrary.org`、`www.googleapis.com`（Google Books）和 `arxiv.org`。从 PDF 添加时，发送给这些服务的是从前几页读出的 DOI 和标题，不是 PDF 本身。如果你在设置里填了联系邮箱，它会按 Crossref 和 OpenAlex 的要求发送给它们。填写文献的 AI help 可以打开你给它的网页；在 AI 对话里打开网页搜索后，Claude Code 或 Codex 可能会为这次回答搜索网络、打开网页。用 ChatGPT 作为 AI 时，插件访问 `auth.openai.com` 登录，访问 `api.openai.com` 获取回答；用 API key 时，只访问 `api.openai.com`（OpenAI）或 `openrouter.ai`（OpenRouter）。除此之外不向任何地方发送数据，也没有遥测。
- **AI 与账号。** AI 功能使用你在设置里选的 AI：你的 ChatGPT 订阅（默认）、你的 OpenAI 或 OpenRouter API key，或者电脑上的命令行工具 Claude Code 或 Codex。你的问题和回答所需的段落，会以你自己的账号发送给 Anthropic（Claude Code）、经 Codex 发送给 OpenAI、发送到 OpenAI 的 API `api.openai.com`（ChatGPT 或 OpenAI key），或发送到 OpenRouter 的 `openrouter.ai`，再由它转给你所选模型的公司。当某个 PDF 用其他方法识别不出、由 AI 来填写文献时，发送的内容包括这个 PDF 前两页的文字。插件本身没有账号，也不收费。用 ChatGPT 时，你在浏览器里登录 `auth.openai.com`；第一次登录会用你电脑上生成的随机 ID 向 OpenAI 登记这个安装。登录凭据保存在 Obsidian 的钥匙串里，由系统加密（在没有钥匙串的旧版 Obsidian 里，保存在"证书"一条所说的文件夹中一个只有你能读的文件里），绝不放在 vault 或插件设置里。在设置里退出登录即可撤销；你也可以在 ChatGPT 的设置里断开这个插件，并在那里限制它的用量。API key 也用同样的方式保存，在设置里点 Remove 即可删除；用量由 OpenAI 或 OpenRouter 计入你的账户。
- **外部程序。** 插件会运行你自己安装的程序：`claude`（选 Claude Code 作为 AI 时）；`codex`（选 Codex 作为 AI 时；它在一个空的临时文件夹里只读运行，工具全部关闭，不读取你的 Codex 设置，而且每个 Codex 版本都会先检查确认它读不了文件）；装有 Docling 的 Python（用于转换；插件会把转换脚本 `converter.bundled.py` 写到自己的文件夹）；以及 `node`（由 Codex 或其他应用运行的 MCP 服务器；为了给你 node 的完整路径，插件会问你的登录 shell `node` 在哪里）。
- **本地服务器。** 开启 Word citations 时，插件在 `https://localhost:23121` 上提供 Word 加载项和一个只读的文献库接口。开启 Browser extension 并生成配对码后，插件在 `http://127.0.0.1:23122` 上等待浏览器扩展连接，扩展必须带上这个配对码，网页的请求一律拒绝。两者都只能从本机访问。
- **浏览器扩展。** 只有你点它的按钮时，它才读取当前页面：页面地址、标题、元数据标签和正文开头，只发送给本机上的插件。弹窗打开期间它会找论文的 PDF：在那个标签页里用你对该网站的访问权限下载页面上的 PDF 链接；插件也可能尝试这个链接，以及 OpenAlex 列出的开放获取版本。只有 PDF 的文字表明它就是这篇论文，才会提供给你保存。扩展没有其他权限，也不向别处发送任何东西。
- **证书。** Word 只通过 HTTPS 加载加载项，所以插件会生成一个只对 `localhost` 有效的证书，保存在 `~/Library/Application Support/ReadCiteAgents`（macOS）、`%APPDATA%\ReadCiteAgents`（Windows）或 `~/.config/rca`（Linux）。你可以在设置里信任它，系统会请你确认；之后也可以在设置里取消信任。
- **vault 之外的文件。** 开启 AI apps (MCP) 时，设置页会读取 `~/.codex/config.toml`，用来显示 Codex 是否已设置好；插件从不修改这个文件。当你复制 Codex 的设置或其他应用的启动命令时，插件会把 MCP 服务器 `mcp-server.cjs` 写到它自己的文件夹。
- **你的数据。** 文献、PDF、全文和笔记都留在你的 vault 里。AI 对话保存在插件文件夹的 `history/` 里。

## 设置外部集成

每项集成是做什么的、为什么要这些步骤，见[快速上手](docs/getting-started.zh-CN.md)。具体步骤如下：

### Word 引用

开启 Word citations，在设置里信任证书，然后旁加载（sideload）插件提供的加载项清单，地址是 `https://localhost:23121/manifest.xml`：

- macOS：把它保存到 `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/`，然后重启 Word。
- Windows：把它放进一个共享文件夹，再把这个文件夹添加为受信任的加载项目录（文件 → 选项 → 信任中心 → 受信任的加载项目录）。

加载项会出现在"开始 → 加载项"里。引用时 Obsidian 必须保持运行。

内置 APA 第 7 版和 GB/T 7714-2015（著者-出版年制）。其他格式在 Obsidian 里管理：从 [CSL 格式库](https://www.zotero.org/styles) 下载格式的 `.csl` 文件，在 Settings → Word citations → Citation styles 里添加（文件会放进 vault 的 `ReadCiteAgents/Styles`）。这里也会列出每个格式缺什么，并可以删除格式。Word 加载项只在这些格式之间选择（Style → Change…），并用你的文献做预览。期刊格式往往只指向一个父格式（比如 APA），父格式也必须是内置的或已添加的。英文和中文以外语言的格式，需要用同样的方法添加该语言的 `locales-xx-XX.xml`（来自 [CSL 语言文件库](https://github.com/citation-style-language/locales)），否则会退回英文。不支持脚注格式。每个文档都保存一份自己的格式副本，所以格式被删除后、或者换到没有这个格式的 vault，文档仍能正常排版。

### 浏览器扩展（Chrome、Edge）

1. 在设置的 Features 里开启 Browser extension，重新加载插件，然后点 Make a pairing code。
2. 从[最新发布版](../../releases/latest)下载 `rca-browser.zip`，解压到一个会长期保留的文件夹（扩展就从这里运行）。
3. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启"开发者模式"，点"加载已解压的扩展程序"，选择 `rca-browser` 文件夹。
4. 打开扩展的选项页（从扩展菜单，或弹窗里的 Options），粘贴配对码，点 Save and test。

在论文页面点扩展按钮：它会显示这条文献（类型、作者、年份、发表处、DOI、摘要）、登记记录是否确认了它，以及登记记录缺少、改由页面或 OpenAlex 补上的字段。它还会找 PDF（页面上的链接，或开放获取版本）并检查是不是这篇论文；你可以选择连同文献一起保存，也可以不要。没有 PDF 时可以先保存，以后再补：打开出版社页面再点一次，或者把 PDF 拖到这条文献上。登记机构确认不了的文献，会在 Obsidian 的文献编辑器里打开，让你检查。在浏览器里打开的是 PDF 时，点扩展会在 Obsidian 里打开"从 PDF 添加"。使用时 Obsidian 必须保持运行。更新时，下载新的 zip，替换文件夹里的内容，再在 `chrome://extensions` 里点刷新箭头。

### 在 AI 应用里读取文献库（MCP）

电脑上的 AI 应用可以通过一个只读的 MCP 服务器使用文献库。它有五个工具：`find_references`、`get_reference`、`search_fulltext`、`read_fulltext` 和 `check_citations`。它从不修改你的 vault，自己不调用任何 AI（每个应用用自己的模型回答），而且直接读取 vault 里的文件，所以不需要打开 Obsidian。只有能运行本地 MCP 服务器的应用才能用它；网页版（claude.ai、chatgpt.com、Gemini 网站）访问不到你的电脑。

**Claude**（Claude Desktop，包括其中的 Cowork 和 Code 标签页）。从[最新发布版](../../releases/latest)下载 `rca.mcpb`，打开它，在 Claude Desktop 询问时选择你的 vault 文件夹。之后你提到文献库时（"我的文献"、"RCA"），Claude 就会使用它。终端里的 Claude Code 不使用 Claude Desktop 的扩展，要像下面的其他应用那样添加服务器。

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

## 自定义与更新

从 Obsidian 更新插件时，只会替换插件文件夹里的 `main.js`、`manifest.json` 和 `styles.css`，别的都不动。所以：

| 你改过的东西 | 更新之后 |
|---|---|
| 设置 | 保留 |
| 你的文献、PDF、全文、笔记和 AI 对话 | 保留 |
| `.obsidian/snippets/` 里的 [CSS 片段](https://help.obsidian.md/snippets) | 保留：这是修改插件外观的正确方式 |
| 插件文件夹里的 `main.js` 或 `styles.css` | **被替换，你的修改会丢失** |
| 你从 fork 自己构建、id 仍为 `rca` 的版本 | 发布版版本号更高时**被替换** |

要改代码，请 fork 这个仓库，把你的修改作为提交放在它之上。新版本发布后，把它合并进你的 fork，解决冲突后重新构建。如果你在 `manifest.json` 里给自己的构建换一个 `id`，Obsidian 会把它当作另一个插件：这里的更新永远不会覆盖它，它也收不到这些更新。如果你的修改对别人也有用，欢迎提 issue 或 pull request，这样它可以进入插件本身，你也就不用一直自己维护。

每个版本都能读取早期版本写下的笔记和设置。如果某个版本改变了写入的内容（新的 frontmatter 格式、改名的设置），它的发布说明会写明。

## 开发

```bash
npm install
npm run dev     # 每次改动后重新构建 main.js
npm test
npm run build   # lint、main.js 和 integrations/claude/rca.mcpb
```

请修改 `src/` 和 `integrations/`，不要直接改 `main.js`。Word 加载项的文件和 MCP 服务器都打包进了 `main.js`，所以发布版只需要 `main.js`、`manifest.json` 和 `styles.css`。

发布版由版本标签构建（`npm run release -- x.y.z`），所以已提交的内容都会进入下一个发布版。在你开发插件的 vault 里，请用 `npm run build` 构建，不要用 Obsidian 的更新功能，否则你的 `main.js` 会被替换成上一个发布版。

如果你在自己日常使用的 vault 里开发，`npm run hooks` 会开启一项检查，拒绝包含以下内容的提交和推送：你的设置（`data.json`）、AI 对话（`history/`）、密钥，以及你自己的信息，即你在仓库之外保存的配置（`~/.config/rca/privacy.json`）里的姓名和词语，还有你 vault 里由你撰写的文献的 citekey、标题、DOI 和合作者。`npm run privacy` 检查当前 git 将要提交的文件，`npm run release` 会先检查所有提交。配置格式写在 `scripts/privacy-check.mjs` 开头。

## 许可

Read Cite + Agents 采用 MIT 许可证（见 `LICENSE`）。`main.js` 还打包了：

- Frank Bennett 的 [citeproc-js](https://github.com/Juris-M/citeproc-js)，采用 CPAL 1.0 或 AGPL 3.0，用于 Word 加载项。
- [CSL](https://citationstyles.org/) 格式（APA、GB/T 7714-2015 著者-出版年制）和语言文件，采用 CC BY-SA 3.0。APA 格式有改动（数据集标注为"[Data set]"）。
- [fflate](https://github.com/101arrowz/fflate)（MIT，用于 Word 加载项）、[pinyin-pro](https://github.com/zh-lx/pinyin-pro)（MIT）和 [yaml](https://github.com/eemeli/yaml)（ISC）。

完整的许可声明见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)，构建时也会附加到 `main.js` 末尾并打包进 `rca.mcpb`。
