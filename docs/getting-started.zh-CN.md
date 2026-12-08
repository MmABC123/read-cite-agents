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

打开某条文献的 PDF，就可以阅读、高亮、划线和写批注。你标记的所有内容都保存在这条文献的笔记里。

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
- **AI 搜索档案（AI search profiles）：** 根据全文为每篇论文生成一张简短的卡片，帮助 Agent 判断该读哪些论文。

**为什么要自己选一个 AI。** 插件本身没有 AI，也没有账号，不收任何费用。它使用你已经有的 AI，用的是你自己的账号：

| 选哪种 | 需要安装 | 怎么设置 |
|---|---|---|
| **ChatGPT 订阅**（默认，最简单） | 不需要 | 在设置里点 Continue with ChatGPT，在浏览器里登录。需要允许其他应用使用的订阅（Plus 或 Pro）。 |
| **API key**：OpenAI 或 OpenRouter | 不需要 | 在设置里粘贴 key：[OpenAI 的 key](https://platform.openai.com/api-keys)，或 [OpenRouter 的 key](https://openrouter.ai/settings/keys)。OpenRouter 一个 key 就能用很多家的模型（OpenAI、Anthropic、Google、DeepSeek、通义等）。按用量从你在那边的账户扣费，和任何订阅都是分开的；每个回答下方那一行会显示它用了多少 token。 |
| **命令行工具**：Claude Code 或 Codex | [Claude Code](https://docs.anthropic.com/en/docs/claude-code) 或 [Codex](https://developers.openai.com/codex/cli) | 在工具里用它自己的账号登录：Claude Code 用 Anthropic 账号，Codex 用 ChatGPT 账号。 |

在 Settings → AI → Connect with 里先选类别，再选具体的服务或工具。之后状态列表会显示你的 ChatGPT 账号、key 的最后四位，或者工具名和版本号。用命令行工具时，如果 Obsidian 找不到它，点 Detect 让它去找。用 API key 时，Main model 和 Fast model 两栏就在 key 的下方：直接输入模型 ID，例如 OpenRouter 上的 `deepseek/deepseek-v4.1-flash`，或者在输入时弹出的列表里选。用 OpenRouter 时，任何支持结构化输出（structured outputs）的模型都可以，列表里只显示这些模型。

**不装的话，** 文献库、阅读器、全文、Word 引用和浏览器扩展都照常可用。

**建议：** AI 的回答质量取决于它能读到什么，所以先把全文设置好。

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

**设置：** 在 Features 里开启 Word citations，点证书旁边的 Trust，然后按 README 的 [Word 引用](../README.zh-CN.md#word-引用)一节旁加载加载项。引用时 Obsidian 必须保持运行。

### 浏览器扩展

**它能做什么。** 在出版社网站的论文页面点一下扩展：它读取页面，向 DOI 登记机构确认这条文献，找到你有权限下载的 PDF，检查是同一篇论文，然后把两者一起存进文献库。开启了全文的话，PDF 也会一并转换。

**为什么要这几步设置。** 这个扩展不在 Chrome 应用商店里，所以要在开发者模式下加载。它只和你电脑上的插件通信，配对码确保只有你的扩展能连接插件，网页不行。

**设置：** 见 README 的[浏览器扩展](../README.zh-CN.md#浏览器扩展chromeedge)一节。

### AI 应用（MCP）

**它能做什么。** MCP 是 AI 应用调用工具的一种通用标准。有了它，Claude Desktop、Codex、Gemini 等电脑上的应用就能用它们自己的模型搜索、阅读你的文献库。你可以在 Claude 里问关于你论文的问题，或者让 Codex 对照被引论文，核查你写的一段话里的引用。访问是只读的，任何应用都改不了你的 vault。

**为什么需要 Node.js。** 文献库的 MCP 服务器是一个小程序，由 AI 应用在 Obsidian 之外自行启动，所以即使 Obsidian 关着也能用。运行它需要 Node.js。如果没有，从 [nodejs.org](https://nodejs.org/) 安装（18 或更新版本）；在终端输入 `node --version` 可以查看。

**设置：** 见 README 的[在 AI 应用里读取文献库](../README.zh-CN.md#在-ai-应用里读取文献库mcp)一节。Claude Desktop 打开一个文件就能装好；Codex 和其他应用，设置页会直接给出要粘贴的内容。
