# 快速上手

[English](getting-started.md) | 简体中文 · [返回 README](../README.zh-CN.md)

文献库、PDF 阅读器、高亮批注和从 PDF 添加，插件开启后马上就能用，不需要另装任何东西。只有两样东西来自插件之外，需要你自己准备：Docling，用来取得论文全文；以及你自己的 AI，用于 Agent 等 AI 功能。

插件界面是英文的，下文提到的按钮和菜单保留英文原名。

![需要你自己准备的两样东西：安装 Docling 取得全文，接入你自己的 AI（ChatGPT 订阅、API key 或命令行工具）](../assets/setup-zh.png)

第 [3](#3-全文docling) 节和第 [4](#4-ai) 节分别说明：为什么需要、装了能得到什么、不装还能用什么、怎么设置。插件自带的 Word、浏览器和其他 AI 应用的附加组件都是可选的，各有[单独的页面](#可选的附加组件)。

Settings → Read Cite + Agents 里每个功能一张卡片，上面有开关，还有一行字说明是否就绪。还没设置好的会展开，其余的收起，点一下就能打开。全文和 AI 一开始就是开启的；Word 引用、浏览器扩展和 AI 应用默认关闭，想用时再打开。关掉一个功能，它的按钮、命令和设置都会随之消失。

## 1. 安装并打开

- **从 Obsidian 安装**（插件上架之后）：Settings → Community plugins → Browse，搜索 Read Cite + Agents，安装并启用。
- **手动安装**：从[最新发布版](../../../releases/latest)下载 `main.js`、`manifest.json` 和 `styles.css`，放进 vault 里新建的 `.obsidian/plugins/rca` 文件夹，再在 Settings → Community plugins 里启用 Read Cite + Agents。

第一次运行时，插件会在 vault 里建一个 `ReadCiteAgents` 文件夹。每条文献是 `ReadCiteAgents/References/Items` 里的一篇笔记，PDF 放在 `ReadCiteAgents/References/PDFs`。它们都是普通文件，会和 vault 里的其他内容一起同步、备份。

**可选：填写用于查询的邮箱。** 在 Settings → Reading and library 的 Email for metadata lookups 里填写。OpenAlex 和 Crossref 对带联系邮箱的请求提供更快、更稳定的服务。这个邮箱只发给它们。

## 2. 添加第一批文献

下面这些都不需要额外软件：

- **用 DOI 或 ISBN：** 文献库的 Add 按钮 → Add by DOI / ISBN，详细信息会自动查好。
- **从其他文献管理软件迁移：** 从 Zotero、EndNote 或 Mendeley 导出 RIS、BibTeX 或 CSL-JSON 文件，然后 Add → Import。有 DOI 的期刊论文随后会在后台核实：补上空着的卷、期、页码，并把网络首发年改为刊期的年份。其他内容保持文件里的原样。
- **从 PDF 添加：** 把 PDF 拖进文献库。每篇按 DOI 或标题识别，并与 PDF 自身的文字核对后才加入；PDF 会复制进文献库并建立链接。

![拖入三篇 PDF，逐篇识别、核实，连同全文加入文献库](../assets/demo/howto-add-from-pdf.webp)

打开某条文献的 PDF，就可以阅读、高亮、划线和写批注。你标记的所有内容都保存在这条文献的笔记里。

![在 PDF 中高亮一段，另一段选颜色并写批注](../assets/demo/howto-highlight.webp)

![打开高亮笔，拖动即可标记文字，然后在 Annotations 标签页列出并筛选所有批注](../assets/demo/howto-annotations.webp)

## 3. 全文（Docling）

**它是什么。** [Docling](https://github.com/docling-project/docling) 是一个免费、开源的工具，能把 PDF 和 Word 文件转成干净、有结构的文本。它在你的电脑上运行，PDF 不会上传到任何地方。

**为什么需要它。** PDF 是为打印设计的，不是为了让程序读取。它里面的文字只是排在页面上的一个个字符：双栏排版、页眉页脚、脚注、表格和断行连字符，直接把文字复制出来就会乱成一团。Docling 像人一样读版面：分栏按顺序读，标题识别成标题，表格还原成表格，扫描版的页面用 OCR 识别。插件把结果存成 Markdown 放在文献旁边，并在每页开头标上页码。

**装了之后能得到什么。**
- **在论文正文里搜索**：文献库的搜索框不只搜标题和摘要。靠正文找到的论文会显示命中的那段话和页码，点页码就在那一页打开 PDF。如果只想按作者、期刊或年份找，不想带出引用了它们的论文，把搜索框旁的 **All** 切换成 **Citation info**。
- **AI 根据论文原文回答。** AI 会读完整篇论文，引用原句并标出页码；点引用，PDF 就打开到那句话。插件会核对每条引文确实出自这篇论文，对不上的直接丢掉。
- **Agent 按论文内容找文献**，不管问题怎么措辞，而不只是看标题。
- **引用关系：** 记录每篇论文引用了文献库里的哪些论文，写在它的笔记里。
- **在 Claude、Codex 或 Gemini 里核查引用时**，拿你的句子和论文正文对照，而不只是对照摘要。

**不装的话，** 其他功能照常可用，但 AI 只能看到标题和摘要。Ask this paper 会显示 "Abstract only"，回答也无法带页码引用原文。

**代价。** Docling 安装体积大，因为它带有机器学习库，预计要占几个 GB。第一次运行时它会下载一次模型。转换一篇论文需要几秒到一分钟左右；有公式的论文另加约 15 秒（可以在 Full text 卡片的 More options 里关掉 Recognize formulas）。

**怎么安装。** Settings → Read Cite + Agents → Full text 里有两种办法。插件不能替你安装其他软件，所以要由你来启动：

- **一条命令。** 点 **Copy command**，粘贴到终端（Windows 上是 PowerShell），按回车。它会先把 Python 安装工具 [uv](https://docs.astral.sh/uv/) 装到 `~/.local/bin`，再把 Docling 和它需要的 Python 装进单独的文件夹：你的用户文件夹里的 `docling-env`。电脑上不需要事先有 Python。整个过程要几分钟。Apple 芯片的 Mac 需要 macOS 14 或更新版本。
- **让你的 AI 来装。** 点 **Copy instructions**，粘贴给 Claude Code、Codex 或其他能在你电脑上运行命令的 AI。它会装好 Docling，出了问题也会处理。

![从 Full text 设置里复制安装命令，装好后设置页找到 Docling，然后转换一篇论文并搜索它的正文](../assets/demo/howto-docling.webp)

设置页保持打开：Docling 装好后它会自动发现，并提示你转换已有的论文。以后不想要了，删掉 `docling-env` 文件夹即可。

**为什么是 2.69.1。** 插件是用这个版本检查过的。在我们的测试里，最新的 2.159.2 会把表格里的一些数字粘在一起，AI 就可能读到错误的数字。如果你装的是更新的版本，Full text 卡片会提醒你，并给出把这个版本装进 `docling-env` 的命令；装在别处的 Docling 不会被改动。换好以后，卡片会提示你重新转换可能受影响的论文。

### 或者手动安装

1. **Python 3。** Docling 需要 Python 3.9 或更新的版本，3.10 到 3.12 最稳妥（详见 [Docling 的安装页面](https://docling-project.github.io/docling/installation/)）。在终端输入 `python3 --version` 可以看到你的版本（Windows 上在命令提示符里输入 `py --version`）。如果没有 Python，或者版本太旧，从 [python.org](https://www.python.org/downloads/) 安装。在 Mac 上，第一次运行 `python3` 时系统可能提示安装 Apple 的命令行开发者工具：点安装即可，也可以改为从 python.org 安装 Python。
2. **安装 Docling**，装在一个单独的文件夹里（"虚拟环境"），和电脑上其他 Python 软件分开。在终端里依次运行：

   ```bash
   python3 -m venv ~/docling-env
   ```

   ```bash
   ~/docling-env/bin/python -m pip install --upgrade pip
   ```

   ```bash
   ~/docling-env/bin/python -m pip install docling==2.69.1
   ```

   Windows 上，在命令提示符里依次运行：`py -m venv %USERPROFILE%\docling-env`，然后 `%USERPROFILE%\docling-env\Scripts\python -m pip install --upgrade pip`，然后 `%USERPROFILE%\docling-env\Scripts\python -m pip install docling==2.69.1`。这一步要下载几个 GB，可能需要几分钟。在中国大陆，请看下面的 **在中国大陆**。
3. **连接到插件。** 在 Settings → Full text 里，路径留空，点 **Test**。插件会在 `~/docling-env`（以及常见的 Python 安装位置）里找，自动填好路径，并提示已就绪。如果你把 Docling 装在了别处，就填那个 Python 的完整路径再点 Test；下面这条命令会打印出路径：

   ```bash
   ~/docling-env/bin/python -c "import sys; print(sys.executable)"
   ```

   （Windows 上：`%USERPROFILE%\docling-env\Scripts\python -c "import sys; print(sys.executable)"`。）

### 装好之后

第一次转换会慢一些：Docling 这时下载它的模型（约 1 GB，只下载一次）。

**在中国大陆。** 有两处下载可能很慢或失败：安装时从 PyPI 下载，以及 Docling 从 Hugging Face（`huggingface.co`）下载模型。
- **用设置里的命令：** 复制之前，在 Download from 里选 Mirrors in mainland China，两处就都换成镜像了。这种方式需要电脑上已有 Python 3.10 到 3.12。
- **手动安装：** 改用 PyPI 镜像，例如清华大学的：`~/docling-env/bin/python -m pip install docling==2.69.1 -i https://pypi.tuna.tsinghua.edu.cn/simple`。
- 模型方面，在第一次转换之前，到 Settings → Full text → More options → Model download address 填一个 Hugging Face 镜像，例如 `https://hf-mirror.com`。Docling 就会从那里下载模型；下载完之后，这个地址就用不到了。

**如果用不了。** 点 Test 或者转换失败时，插件会说明出了什么问题、该怎么办：

| 提示里说 | 怎么办 |
|---|---|
| There is no Python at … | 路径不对。清空这一栏再点 Test，或者用上面的命令复制路径。 |
| Docling isn't installed in this Python | 填的 Python 不是你装 Docling 的那个。运行提示里给出的命令，或者把路径改成 `~/docling-env/bin/python`。 |
| Docling's install is incomplete | 之前的安装被中断了。运行提示里给出的命令。 |
| Docling couldn't download its models | 检查网络，或者设置 Model download address（见上）。 |
| This Python may be too old for Docling | 用设置里的命令安装（它自带 Python），或者安装 Python 3.10 到 3.12，用它重新做第 2 步。 |

如果 `pip install` 本身就失败了，先更新 pip（第 2 步的第二条命令）再试；如果提示 "No matching distribution"，通常是 Python 版本太旧或太新，Docling 不支持。

**之后。** 此后添加的 PDF，无论是拖进来的还是用浏览器扩展保存的，都会自动转换。已有的文献，Full text 卡片里可以一次全部转换；也可以在文献库里选中几篇，右键选 Convert to Markdown。转换完成后，参考面板里这条文献的状态会从 "PDF only" 变成 "full text"。

## 4. AI

**它能做什么。**
- **Agent：** 回答涉及整个文献库的问题（比如"这些研究对学习前睡眠怎么说？"），依据论文原文并标出页码。也能回答关于文献库本身的问题，比如某个分组里有什么。贴上一段带引用的文字，问引用是否准确，它会直接找到被引用的论文，只读这几篇，逐句给出判断并标出页码。
- **Ask this paper：** 针对正在读的论文提问，或者针对选中的某一段提问。
- **用 AI 添加文献（Add a reference with AI）：** 给它一条零散的引用信息、一个标题或一个链接，它会找到这篇文献并填好表单。只有 DOI 或 ISBN 时直接去登记机构查，不调用 AI。
- **新建引用格式（New style with AI）：** 官方格式库里没有的格式（或者想在某个格式上改动），告诉它你的投稿期刊或想要的格式，它会为 Word 写一个引用格式，先用示例文献检查通过，你再保存。见 [Word 引用](word.zh-CN.md)。
- **AI 搜索档案（AI search profiles）：** 根据全文为每篇论文生成一张检索卡片，帮助 Agent 找全与问题相关的论文。见[下文](#ai-搜索档案ai-search-profiles)。

![用 AI 添加文献：一条零散的引用信息变成填好的文献表单，然后创建](../assets/demo/howto-ai-reference.webp)

**为什么要自己选一个 AI。** 插件本身没有 AI，也没有账号，不收任何费用。它使用你已经有的 AI，用的是你自己的账号：

| 选哪种 | 需要安装 | 怎么设置 |
|---|---|---|
| **ChatGPT 订阅**（默认，最简单） | 不需要 | 在设置里点 Continue with ChatGPT，在浏览器里登录。需要允许其他应用使用的订阅（Plus 或 Pro）。 |
| **API key**：OpenAI 或 OpenRouter | 不需要 | 在设置里粘贴 key：[OpenAI 的 key](https://platform.openai.com/api-keys)，或 [OpenRouter 的 key](https://openrouter.ai/settings/keys)。OpenRouter 一个 key 就能用很多家的模型（OpenAI、Anthropic、Google、DeepSeek、通义等）。按用量从你在那边的账户扣费，和任何订阅都是分开的；每个回答下方那一行会显示它用了多少 token。 |
| **命令行工具**：Claude Code 或 Codex | [Claude Code](https://docs.anthropic.com/en/docs/claude-code) 或 [Codex](https://developers.openai.com/codex/cli) | 在工具里用它自己的账号登录：Claude Code 用 Anthropic 账号，Codex 用 ChatGPT 账号。 |

在 Settings → AI → Connect with 里先选类别，再选具体的服务或工具。之后 AI 卡片上会显示你的 ChatGPT 账号、key 的最后四位，或者工具名和版本号。用命令行工具时，如果 Obsidian 找不到它，点 Detect 让它去找。用 API key 时，Main model 和 Fast model 两栏就在 key 的下方：直接输入模型 ID，例如 OpenRouter 上的 `deepseek/deepseek-v4.1-flash`，或者在输入时弹出的列表里选。用 OpenRouter 时，任何支持结构化输出（structured outputs）的模型都可以，列表里只显示这些模型。

**给某个对话换模型。** Agent 和 Ask this paper 的输入框下方，Web 旁边的按钮显示当前回答用的模型。点它可以为这个对话换一个模型或思考强度，可选的是 Connect with 里所选 AI 的模型；选 "Default" 就回到设置里的 Main model。对话中途也可以换，每个回答下方那一行会写明是哪个模型写的。Agent 逐篇读论文时，用的是设置里的 Fast model。它会一次发送整个文献库的标题和摘要，所以需要上下文较大的模型。

![用输入框下方的按钮为一个对话换模型，再换思考强度，选 Default 回到设置里的模型](../assets/demo/howto-choose-model.webp)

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

这些都随插件附带，不需要注册任何账号。默认都是关闭的，想用哪个再到设置里打开。每个都有单独的页面：

| 附加组件 | 能给你什么 | 需要什么 |
|---|---|---|
| [Word 引用](word.zh-CN.md) | 在 Word 里插入引用和参考文献，APA、GB/T 7714 或其他格式 | macOS 或 Windows 上的 Word |
| [浏览器扩展](browser.zh-CN.md) | 一键保存正在看的论文，连同 PDF | Chrome 或 Edge |
| [AI 应用（MCP）](ai-apps.zh-CN.md) | 在 Claude、Codex 或 Gemini 里查询文献库，核查稿子里的引用 | Node.js |
