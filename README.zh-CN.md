<p align="center">
  <img src="assets/cover-zh.png" alt="Read Cite + Agents。Read：读论文时，随时问 AI。Cite：管理文献，在 Word 里引用。Agents：根据文献回答，标出页码供核对。">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Obsidian-plugin-7C3AED?logo=obsidian&logoColor=white" alt="Obsidian 插件">
  <img src="https://img.shields.io/badge/desktop-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-185FA5" alt="桌面端：macOS、Windows、Linux">
  <img src="https://img.shields.io/badge/license-MIT-2E7D32" alt="MIT 许可证">
  <a href="https://afdian.com/a/mmstudio"><img src="https://img.shields.io/badge/%E7%88%B1%E5%8F%91%E7%94%B5-support-946CE6?logo=afdian&logoColor=white" alt="爱发电赞助"></a>
  <a href="https://buymeacoffee.com/maxmininal"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00?logo=buymeacoffee&logoColor=black" alt="Buy Me a Coffee 赞助"></a>
</p>

<p align="center">
  <a href="docs/getting-started.zh-CN.md"><b>快速上手</b></a> ·
  <a href="#看看它怎么用">看看它怎么用</a> ·
  <a href="#附加组件">附加组件</a> ·
  <a href="docs/features.zh-CN.md">全部功能</a> ·
  <a href="#披露说明">披露说明</a> ·
  <a href="README.md">English</a>
</p>

**Read Cite + Agents** 是 Obsidian 里的文献库和研究助手，分三部分：

- **Read（读）**：阅读并批注论文 PDF，读到哪一段，就可以随时让 AI 解释哪一段。
- **Cite（引）**：把论文收进经过核实的文献库，在 Word 里引用，按你需要的格式生成参考文献。
- **Agents（答）**：提一个研究问题，Agent 会阅读你的论文，每个论断都标出页码，方便你核查。

你的文献、PDF 和笔记都是 vault 里的普通文件。插件界面为英文，文中提到的按钮和菜单保留英文原名。

## 看看它怎么用

▶ **75 秒介绍视频：**[B 站](https://www.bilibili.com/video/BV1vrCXzTEC9/) · [YouTube](https://youtu.be/wbcoir139xQ)

### Read：选中一段，直接问 AI

选中一段，点 Ask，AI 会结合整篇论文用平白的话回答。点一下页码就能看到原文。

![在 PDF 中选中一段，在论文的 Ask 标签页提问，点页码引用打开出处](assets/demo/ask-about-passage.webp)

### Cite：在 Word 里边写边引

在 Word 里搜索文献库、插入引用，点一下就生成参考文献列表。

![在 Word 中从文献库插入引用，其中一处同时引两篇，然后生成参考文献列表](assets/demo/word-citations.webp)

[设置 Word 引用 →](docs/word.zh-CN.md)

### Agents：问你的论文，每句回答都能核对

用平常的话提问。回答里的每个论断都标出论文和页码；点一下，PDF 就打开到那句话。

![Agent 根据文献库回答一个关于睡眠与记忆的问题，点开引用后 PDF 定位到被引的句子](assets/demo/agent-question.webp)

Claude、Codex 和 Gemini 也能读取你的文献库，核查你稿子里的引用：[设置 AI 应用 →](docs/ai-apps.zh-CN.md)

## 开始使用

1. **安装插件**：Settings → Community plugins → Browse，搜索 Read Cite + Agents（上架之后），或者[手动安装](docs/getting-started.zh-CN.md#1-安装并打开)。
2. **添加论文**：用 DOI 添加，从 Zotero、EndNote 或 Mendeley 导入，或者直接拖入 PDF。不需要另装任何东西。
3. **可选：全文和 AI。** 要用 AI 功能，安装 [Docling](docs/getting-started.zh-CN.md#3-全文docling)（设置里有一条命令，复制粘贴即可），并接入[你自己的 AI](docs/getting-started.zh-CN.md#4-ai)：ChatGPT 订阅、API key、Claude Code 或 Codex。

完整的逐步说明：[快速上手 →](docs/getting-started.zh-CN.md)

### 附加组件

可选，随插件附带：在设置里打开即可。

| 附加组件 | 能给你什么 | 需要什么 |
|---|---|---|
| [Word 引用](docs/word.zh-CN.md) | 在 Word 里插入引用和参考文献，APA、GB/T 7714 或其他格式 | macOS 或 Windows 上的 Word |
| [浏览器扩展](docs/browser.zh-CN.md) | 一键保存正在看的论文，连同 PDF | Chrome 或 Edge |
| [AI 应用（MCP）](docs/ai-apps.zh-CN.md) | 在 Claude、Codex 或 Gemini 里查询文献库，核查稿子里的引用 | Node.js |

## 披露说明

Read Cite + Agents 做的事比一般插件多，下面列出它在 vault 之外或通过网络做的所有事情。简单说：没有遥测，插件本身没有账号也不收费，除了下面列出的服务，不向任何地方发送数据。

- **网络。** 查询文献元数据时会访问 `api.crossref.org`、`api.openalex.org`、`doi.org`、`openlibrary.org`、`www.googleapis.com`（Google Books）和 `arxiv.org`。从 PDF 添加时，发送给这些服务的是从前几页读出的 DOI 和标题，不是 PDF 本身。如果你在设置里填了联系邮箱，它会按 Crossref 和 OpenAlex 的要求发送给它们。有两种查询会在后台自动进行：从文件导入的期刊论文会核实一次；还没有卷期号的论文，会在打开文献库时重新查询，每篇最多每月一次。它们只把 DOI 发送给 `doi.org`，用来补上空着的卷、期、页码，并在保存的年份是网络首发年时改为刊期的年份。"Add a reference with AI" 可以打开你给它的网页；在 AI 对话或 "New citation style with AI" 里打开网页搜索后，Claude Code 或 Codex 可能会为这次回答搜索网络、打开网页（生成引用格式时，查的是期刊的参考文献要求）。**Find a style**（Word 引用）会从 `www.zotero.org` 下载官方格式列表（每天最多一次），并从 `www.zotero.org` 下载你选中的格式及其父格式，从 `raw.githubusercontent.com`（CSL 语言文件库）下载它的语言文件；请求里只有格式的名称。Docling（全文转换）第一次转换文件时会下载一次模型，来源是 `huggingface.co`，或者你设置的 Model download address；不会发送你的 PDF。用 ChatGPT 作为 AI 时，插件访问 `auth.openai.com` 登录，访问 `api.openai.com` 获取回答；用 API key 时，只访问 `api.openai.com`（OpenAI）或 `openrouter.ai`（OpenRouter）。除此之外不向任何地方发送数据，也没有遥测。
- **AI 与账号。** AI 功能使用你在设置里选的 AI：你的 ChatGPT 订阅（默认）、你的 OpenAI 或 OpenRouter API key，或者电脑上的命令行工具 Claude Code 或 Codex。你的问题和回答所需的段落，会以你自己的账号发送给 Anthropic（Claude Code）、经 Codex 发送给 OpenAI、发送到 OpenAI 的 API `api.openai.com`（ChatGPT 或 OpenAI key），或发送到 OpenRouter 的 `openrouter.ai`，再由它转给你所选模型的公司。当某个 PDF 用其他方法识别不出、由 AI 来填写文献时，发送的内容包括这个 PDF 前两页的文字。插件本身没有账号，也不收费。用 ChatGPT 时，你在浏览器里登录 `auth.openai.com`；第一次登录会用你电脑上生成的随机 ID 向 OpenAI 登记这个安装。登录凭据保存在 Obsidian 的钥匙串里，由系统加密（在没有钥匙串的旧版 Obsidian 里，保存在"证书"一条所说的文件夹中一个只有你能读的文件里），绝不放在 vault 或插件设置里。在设置里退出登录即可撤销；你也可以在 ChatGPT 的设置里断开这个插件，并在那里限制它的用量。API key 也用同样的方式保存，在设置里点 Remove 即可删除；用量由 OpenAI 或 OpenRouter 计入你的账户。
- **外部程序。** 插件会运行你自己安装的程序：`claude`（选 Claude Code 作为 AI 时）；`codex`（选 Codex 作为 AI 时；它在一个空的临时文件夹里只读运行，工具全部关闭（打开网页搜索时，只保留网页搜索所需的代码运行器，它不能访问文件），不读取你的 Codex 设置，而且每个 Codex 版本都会先检查确认它读不了文件，网页搜索关和开两种情况都查）；装有 Docling 的 Python（用于转换；插件会把转换脚本 `converter.bundled.py` 写到自己的文件夹）；以及 `node`（由 Codex 或其他应用运行的 MCP 服务器；为了给你 node 的完整路径，插件会问你的登录 shell `node` 在哪里）。
- **本地服务器。** 开启 Word citations 时，插件在 `https://localhost:23121` 上提供 Word 加载项和一个只读的文献库接口。开启 Browser extension 并生成配对码后，插件在 `http://127.0.0.1:23122` 上等待浏览器扩展连接，扩展必须带上这个配对码，网页的请求一律拒绝。两者都只能从本机访问。
- **浏览器扩展。** 只有你点它的按钮时，它才读取当前页面：页面地址、标题、元数据标签和正文开头，只发送给本机上的插件。弹窗打开期间它会找论文的 PDF：在那个标签页里用你对该网站的访问权限下载页面上的 PDF 链接；插件也可能尝试这个链接，以及 OpenAlex 列出的开放获取版本。只有 PDF 的文字表明它就是这篇论文，才会提供给你保存。扩展没有其他权限，也不向别处发送任何东西。
- **证书。** Word 只通过 HTTPS 加载加载项，所以插件会生成一个只对 `localhost` 有效的证书，保存在 `~/Library/Application Support/ReadCiteAgents`（macOS）、`%APPDATA%\ReadCiteAgents`（Windows）或 `~/.config/rca`（Linux）。你可以在设置里信任它，系统会请你确认；之后也可以在设置里取消信任。
- **vault 之外的文件。** 点 Show the extension folder 时，插件会把自带的浏览器扩展存到"证书"一条所说文件夹里的 `browser-extension`，因为浏览器要从那里运行它；插件更新后会把这份扩展也更新到同一版本，不下载任何东西。Show the add-in file 会把 Word 加载项的清单存到同一文件夹里的 `word-addin`。开启 AI apps (MCP) 时，设置页会读取 `~/.codex/config.toml`，用来显示 Codex 是否已设置好；插件从不修改这个文件。当你复制 Codex 的设置或其他应用的启动命令时，插件会把 MCP 服务器 `mcp-server.cjs` 写到它自己的文件夹。
- **你的数据。** 文献、PDF、全文和笔记都留在你的 vault 里。AI 对话保存在插件文件夹的 `history/` 里。

## 支持这个项目

Read Cite + Agents 免费使用，没有自己的账号或付费。如果它对你的研究有帮助，欢迎在[爱发电](https://afdian.com/a/mmstudio)或 [Buy Me a Coffee](https://buymeacoffee.com/maxmininal) 支持它的开发。

## 许可

Read Cite + Agents 采用 MIT 许可证（见 [`LICENSE`](LICENSE)）。`main.js` 还打包了 citeproc-js（CPAL 1.0 或 AGPL 3.0）、CSL 格式和语言文件（CC BY-SA 3.0；APA 格式有改动）、fflate、pinyin-pro 和 yaml；完整的许可声明见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。

用你自己的写代码 AI 修改插件（Settings → Make it work your way）、更新会保留什么、保留自己的版本不再更新、从源码构建：见[自定义、更新与开发](docs/development.zh-CN.md)。
