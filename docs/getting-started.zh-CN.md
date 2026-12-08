# 快速上手

[English](getting-started.md) | 简体中文 · [返回 README](../README.zh-CN.md)

文献库、PDF 阅读器、高亮批注和从 PDF 添加，插件开启后马上就能用，不需要另装任何东西。只有两样东西来自插件之外，需要你自己准备：Docling，用来取得论文全文；以及你自己的 AI，用于 Agent 等 AI 功能。

插件界面是英文的，下文提到的按钮和菜单保留英文原名。

![需要你自己准备的两样东西：安装 Docling 取得全文，接入你自己的 AI（ChatGPT 订阅、API key 或命令行工具）](../assets/setup-zh.png)

第 [3](#3-全文docling) 节和第 [4](#4-ai) 节分别说明：为什么需要、装了能得到什么、不装还能用什么、怎么设置。插件自带的 Word、浏览器和其他 AI 应用的附加组件都是可选的，放在[最后](#可选的附加组件)。

Settings → Read Cite + Agents 最上方有一个状态列表：每个已开启的部分占一行，显示是否就绪，或者还缺什么。点一行就会跳到它的设置。用不到的部分可以在 Features 里关掉，它的按钮、命令和设置都会随之消失。

## 1. 安装并打开

- **从 Obsidian 安装**（插件上架之后）：Settings → Community plugins → Browse，搜索 Read Cite + Agents，安装并启用。
- **手动安装**：从[最新发布版](../../../releases/latest)下载 `main.js`、`manifest.json` 和 `styles.css`，放进 vault 里新建的 `.obsidian/plugins/rca` 文件夹，再在 Settings → Community plugins 里启用 Read Cite + Agents。

第一次运行时，插件会在 vault 里建一个 `ReadCiteAgents` 文件夹。每条文献是 `ReadCiteAgents/References/Items` 里的一篇笔记，PDF 放在 `ReadCiteAgents/References/PDFs`。它们都是普通文件，会和 vault 里的其他内容一起同步、备份。

**可选：填写用于查询的邮箱。** 在 Settings → Reference library 的 Email for metadata lookups 里填写。OpenAlex 和 Crossref 对带联系邮箱的请求提供更快、更稳定的服务。这个邮箱只发给它们。

## 2. 添加第一批文献

下面这些都不需要额外软件：

- **用 DOI 或 ISBN：** 文献库的 Add 按钮 → Add by DOI / ISBN，详细信息会自动查好。
- **从其他文献管理软件迁移：** 从 Zotero、EndNote 或 Mendeley 导出 RIS、BibTeX 或 CSL-JSON 文件，然后 Add → Import。
- **从 PDF 添加：** 把 PDF 拖进文献库。每篇按 DOI 或标题识别，并与 PDF 自身的文字核对后才加入；PDF 会复制进文献库并建立链接。

![拖入三篇 PDF，逐篇识别、核实，连同全文加入文献库](../assets/demo/howto-add-from-pdf.webp)

打开某条文献的 PDF，就可以阅读、高亮、划线和写批注。你标记的所有内容都保存在这条文献的笔记里。

![在 PDF 中高亮一段，另一段选颜色并写批注](../assets/demo/howto-highlight.webp)

![打开高亮笔，拖动即可标记文字，然后在 Annotations 标签页列出并筛选所有批注](../assets/demo/howto-annotations.webp)

## 3. 全文（Docling）

**它是什么。** [Docling](https://github.com/docling-project/docling) 是一个免费、开源的工具，能把 PDF 和 Word 文件转成干净、有结构的文本。它在你的电脑上运行，PDF 不会上传到任何地方。

**为什么需要它。** PDF 是为打印设计的，不是为了让程序读取。它里面的文字只是排在页面上的一个个字符：双栏排版、页眉页脚、脚注、表格和断行连字符，直接把文字复制出来就会乱成一团。Docling 像人一样读版面：分栏按顺序读，标题识别成标题，表格还原成表格，扫描版的页面用 OCR 识别。插件把结果存成 Markdown 放在文献旁边，并在每页开头标上页码。

**装了之后能得到什么。**
- **在论文正文里搜索**，不只是标题和摘要。
- **AI 根据论文原文回答。** AI 会读完整篇论文，引用原句并标出页码；点引用，PDF 就打开到那句话。插件会核对每条引文确实出自这篇论文，对不上的直接丢掉。
- **Agent 按论文内容找文献**，不管问题怎么措辞，而不只是看标题。
- **引用关系：** 记录每篇论文引用了文献库里的哪些论文，写在它的笔记里。
- **在 Claude、Codex 或 Gemini 里核查引用时**，拿你的句子和论文正文对照，而不只是对照摘要。

**不装的话，** 其他功能照常可用，但 AI 只能看到标题和摘要。Ask this paper 会显示 "Abstract only"，回答也无法带页码引用原文。

**代价。** Docling 安装体积大，因为它带有机器学习库，预计要占几个 GB。第一次运行时它会下载一次模型。转换一篇论文需要几秒到一分钟左右；有公式的论文另加约 15 秒（可以在 Advanced 里关掉 Recognize formulas）。

**设置步骤。**

1. 确认你有 Python 3。macOS 上在终端输入 `python3 --version` 就能看到；没有的话从 [python.org](https://www.python.org/downloads/) 安装。Docling 支持哪些版本，见它的[安装页面](https://docling-project.github.io/docling/installation/)。
2. 把 Docling 装在一个单独的文件夹里（"虚拟环境"），和电脑上其他 Python 软件分开：

   ```bash
   python3 -m venv ~/docling-env
   ~/docling-env/bin/pip install docling
   ```

   Windows 上：`py -m venv %USERPROFILE%\docling-env`，然后 `%USERPROFILE%\docling-env\Scripts\pip install docling`。
3. 获取这个 Python 的完整路径（插件需要完整路径，`~` 不行）：

   ```bash
   ~/docling-env/bin/python -c "import sys; print(sys.executable)"
   ```

4. 把路径粘贴到 Settings → Full text (Docling) → Docling's Python，点 Test。显示 "✓ Docling … is ready" 就说明可以用了。

**之后。** 此后添加的 PDF，无论是拖进来的还是用浏览器扩展保存的，都会自动转换。已有的文献，在文献库里选中它们，右键选 Convert to Markdown。转换完成后，参考面板里这条文献的状态会从 "PDF only" 变成 "full text"。

## 4. AI

**它能做什么。**
- **Agent：** 回答涉及整个文献库的问题（比如"这些研究对学习前睡眠怎么说？"），依据论文原文并标出页码。也能回答关于文献库本身的问题，比如某个分组里有什么。
- **Ask this paper：** 针对正在读的论文提问，或者针对选中的某一段提问。
- **添加文献时的 AI help：** 给它一条零散的引用信息或一个链接，它会找到这篇文献并填好表单。
- **AI 搜索档案（AI search profiles）：** 根据全文为每篇论文生成一张检索卡片，帮助 Agent 找全与问题相关的论文。见[下文](#ai-搜索档案ai-search-profiles)。

![AI help 把一条零散的引用信息变成填好的文献表单，然后创建](../assets/demo/howto-ai-reference.webp)

**为什么要自己选一个 AI。** 插件本身没有 AI，也没有账号，不收任何费用。它使用你已经有的 AI，用的是你自己的账号：

| 选哪种 | 需要安装 | 怎么设置 |
|---|---|---|
| **ChatGPT 订阅**（默认，最简单） | 不需要 | 在设置里点 Continue with ChatGPT，在浏览器里登录。需要允许其他应用使用的订阅（Plus 或 Pro）。 |
| **API key**：OpenAI 或 OpenRouter | 不需要 | 在设置里粘贴 key：[OpenAI 的 key](https://platform.openai.com/api-keys)，或 [OpenRouter 的 key](https://openrouter.ai/settings/keys)。OpenRouter 一个 key 就能用很多家的模型（OpenAI、Anthropic、Google、DeepSeek、通义等）。按用量从你在那边的账户扣费，和任何订阅都是分开的；每个回答下方那一行会显示它用了多少 token。 |
| **命令行工具**：Claude Code 或 Codex | [Claude Code](https://docs.anthropic.com/en/docs/claude-code) 或 [Codex](https://developers.openai.com/codex/cli) | 在工具里用它自己的账号登录：Claude Code 用 Anthropic 账号，Codex 用 ChatGPT 账号。 |

在 Settings → AI → Connect with 里先选类别，再选具体的服务或工具。之后状态列表会显示你的 ChatGPT 账号、key 的最后四位，或者工具名和版本号。用命令行工具时，如果 Obsidian 找不到它，点 Detect 让它去找。用 API key 时，Main model 和 Fast model 两栏就在 key 的下方：直接输入模型 ID，例如 OpenRouter 上的 `deepseek/deepseek-v4.1-flash`，或者在输入时弹出的列表里选。用 OpenRouter 时，任何支持结构化输出（structured outputs）的模型都可以，列表里只显示这些模型。

**不装的话，** 文献库、阅读器、全文、Word 引用和浏览器扩展都照常可用。

**建议：** AI 的回答质量取决于它能读到什么，所以先把全文设置好。

### AI 搜索档案（AI search profiles）

**它是什么。** AI 根据一篇论文的全文为它写的一张检索卡片，不论论文是什么语言，卡片都用英文写。它保存在这条文献的笔记里，"AI search profile"标题下；文献库表格里，这篇论文会多一个"AI"标记。

**为什么值得做。** 回答问题时，Agent 先浏览整个文献库，挑出要读的论文；没被挑中的论文就不会被读到。没有档案时，它只能根据标题和摘要来挑，而摘要漏掉了论文讨论的大部分内容：文献综述里涉及的问题、附带的分析、顺带引用的某个发现。档案列出了 Agent 认出这篇论文所需要的信息，无论你的问题用什么措辞：
- 这篇论文能提供证据的 5 到 10 个问题，从不同角度提出；
- 它检验的关系（X → Y，以及调节变量和中介变量）和主要发现，附页码；
- 各章节的内容概览，以及只是顺带提到的话题；
- 核心概念的其他叫法、常用的中文译名，以及所属的更大的领域。

**还能得到什么。**
- **按研究方法筛选。** 论文类型、研究设计、样本、国家、测量工具、理论、调节和中介变量会写进文献笔记的属性（`profile-…`），可以用 Obsidian 的 Base 列出，比如文献库里所有的纵向研究。
- **更整洁的全文。** 生成档案时，AI 会一并修正 PDF 转换丢掉或弄乱的东西：标题的层级、行末断开的连字符，以及混在正文里的页码和页眉。

**不做的话，** Agent 照样能回答，但只能根据标题和摘要挑论文，那些没有在开头写明、却和问题相关的论文就容易漏掉。

**成本。** 每篇论文调用一次快速模型，读入全文（很长的论文截到约 6 万 token），消耗你的 ChatGPT 订阅额度或 API 余额。

**怎么生成。** 档案需要论文的全文，所以先把全文设置好。然后：
- **整个文献库：** 在命令面板里运行 "Make AI search profiles for references without one"。它会为每篇有全文、但还没有档案（或档案格式较旧）的论文生成档案，每次同时处理几篇。
- **部分论文：** 在文献库里选中它们，右键选 Full text → Make AI search profile。
- **单篇论文：** 在参考面板里点 Make AI search profile。

之后新加的论文不会自动生成档案，隔一段时间再运行一次这个命令即可。Agent 标题下方那一行会显示有多少篇论文已经有档案。

## 可选的附加组件

这些都随插件附带，不需要注册任何账号。想用哪个，再到 Features 里开启。

| 附加组件 | 能给你什么 | 需要什么 |
|---|---|---|
| Word 引用 | 在 Word 里插入引用和参考文献，APA、GB/T 7714 或其他格式 | macOS 或 Windows 上的 Word |
| 浏览器扩展 | 一键保存正在看的论文，连同 PDF | Chrome 或 Edge |
| AI 应用（MCP） | 在 Claude、Codex 或 Gemini 里查询文献库，核查稿子里的引用 | Node.js |

### Word 引用

**它能做什么。** 在 Word 里边写边引用：从侧边栏搜索文献库，插入引用，生成参考文献列表，随时切换格式。内置 APA 7 和 GB/T 7714，也可以添加其他 CSL 格式。

**为什么要这几步设置。** Word 只通过安全连接（HTTPS）加载加载项，即使加载项就在你自己的电脑上，所以插件会生成一个只对 `localhost` 有效的证书，并由系统请你确认信任它。这个加载项不在微软的应用商店里，所以要"旁加载"：把它的一个小清单文件放到 Word 查找加载项的位置。

**设置。** 在 Features 里开启 Word citations，点证书旁边的 Trust。然后旁加载（sideload）插件提供的加载项清单，地址是 `https://localhost:23121/manifest.xml`：

- macOS：把它保存到 `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/`，然后重启 Word。
- Windows：把它放进一个共享文件夹，再把这个文件夹添加为受信任的加载项目录（文件 → 选项 → 信任中心 → 受信任的加载项目录）。

加载项会出现在"开始 → 加载项"里。引用时 Obsidian 必须保持运行。

**其他引用格式。** 内置 APA 第 7 版和 GB/T 7714-2015（著者-出版年制）。其他格式在 Obsidian 里管理：从 [CSL 格式库](https://www.zotero.org/styles) 下载格式的 `.csl` 文件，在 Settings → Word citations → Citation styles 里添加（文件会放进 vault 的 `ReadCiteAgents/Styles`）。这里也会列出每个格式缺什么，并可以删除格式。Word 加载项只在这些格式之间选择（Style → Change…），并用你的文献做预览。期刊格式往往只指向一个父格式（比如 APA），父格式也必须是内置的或已添加的。英文和中文以外语言的格式，需要用同样的方法添加该语言的 `locales-xx-XX.xml`（来自 [CSL 语言文件库](https://github.com/citation-style-language/locales)），否则会退回英文。不支持脚注格式。每个文档都保存一份自己的格式副本，所以格式被删除后、或者换到没有这个格式的 vault，文档仍能正常排版。

![把文档的引用格式切换成 GB/T 7714，带预览，所有引用和参考文献列表随之更新](../assets/demo/howto-word-style.webp)

### 浏览器扩展

**它能做什么。** 在出版社网站的论文页面点一下扩展：它读取页面，向 DOI 登记机构确认这条文献，找到你有权限下载的 PDF，检查是同一篇论文，然后把两者一起存进文献库。开启了全文的话，PDF 也会一并转换。

**为什么要这几步设置。** 这个扩展不在 Chrome 应用商店里，所以要在开发者模式下加载。它只和你电脑上的插件通信，配对码确保只有你的扩展能连接插件，网页不行。

**设置。**

1. 在设置的 Features 里开启 Browser extension，重新加载插件，然后点 Make a pairing code。
2. 从[最新发布版](../../../releases/latest)下载 `rca-browser.zip`，解压到一个会长期保留的文件夹（扩展就从这里运行）。
3. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启"开发者模式"，点"加载已解压的扩展程序"，选择 `rca-browser` 文件夹。
4. 打开扩展的选项页（从扩展菜单，或弹窗里的 Options），粘贴配对码，点 Save and test。

**使用。** 在论文页面点扩展按钮：它会显示这条文献（类型、作者、年份、发表处、DOI、摘要）、登记记录是否确认了它，以及登记记录缺少、改由页面或 OpenAlex 补上的字段。它还会找 PDF（页面上的链接，或开放获取版本）并检查是不是这篇论文；你可以选择连同文献一起保存，也可以不要。没有 PDF 时可以先保存，以后再补：打开出版社页面再点一次，或者把 PDF 拖到这条文献上。登记机构确认不了的文献，会在 Obsidian 的文献编辑器里打开，让你检查。在浏览器里打开的是 PDF 时，点扩展会在 Obsidian 里打开"从 PDF 添加"。使用时 Obsidian 必须保持运行。更新时，下载新的 zip，替换文件夹里的内容，再在 `chrome://extensions` 里点刷新箭头。

![浏览器扩展向登记机构确认一篇 PLoS ONE 论文，检查 PDF 后保存，该文献随即在 Obsidian 中打开](../assets/demo/howto-save-from-browser.webp)

### AI 应用（MCP）

**它能做什么。** MCP 是 AI 应用调用工具的一种通用标准。有了它，Claude Desktop、Codex、Gemini 等电脑上的应用就能用它们自己的模型搜索、阅读你的文献库。你可以在 Claude 里问关于你论文的问题，或者让 Codex 对照被引论文，核查你写的一段话里的引用。访问是只读的，任何应用都改不了你的 vault。

**为什么需要 Node.js。** 文献库的 MCP 服务器是一个小程序，由 AI 应用在 Obsidian 之外自行启动，所以即使 Obsidian 关着也能用。运行它需要 Node.js。如果没有，从 [nodejs.org](https://nodejs.org/) 安装（18 或更新版本）；在终端输入 `node --version` 可以查看。

**它提供什么。** 电脑上的 AI 应用可以通过一个只读的 MCP 服务器使用文献库。它有五个工具：`find_references`、`get_reference`、`search_fulltext`、`read_fulltext` 和 `check_citations`。它从不修改你的 vault，自己不调用任何 AI（每个应用用自己的模型回答），而且直接读取 vault 里的文件，所以不需要打开 Obsidian。只有能运行本地 MCP 服务器的应用才能用它；网页版（claude.ai、chatgpt.com、Gemini 网站）访问不到你的电脑。Claude Desktop 打开一个文件就能装好；Codex 和其他应用，设置页会直接给出要粘贴的内容。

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
