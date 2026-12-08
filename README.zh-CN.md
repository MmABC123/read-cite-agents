<p align="center">
  <img src="assets/cover-zh.png" alt="Read Cite + Agents。Read：读论文时，随时问 AI。Cite：管理文献，在 Word 里引用。Agents：根据文献回答，标出页码供核对。">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Obsidian-plugin-7C3AED?logo=obsidian&logoColor=white" alt="Obsidian 插件">
  <img src="https://img.shields.io/badge/desktop-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-185FA5" alt="桌面端：macOS、Windows、Linux">
  <img src="https://img.shields.io/badge/license-MIT-2E7D32" alt="MIT 许可证">
</p>

<p align="center">
  <a href="docs/getting-started.zh-CN.md"><b>快速上手</b></a> ·
  <a href="#为什么选它">为什么选它</a> ·
  <a href="#看看它怎么用">看看它怎么用</a> ·
  <a href="#功能">功能</a> ·
  <a href="#披露说明">披露说明</a> ·
  <a href="README.md">English</a>
</p>

**Read Cite + Agents** 是 Obsidian 里的文献库和研究助手，分三部分：

- **Read（读）**：阅读并批注论文 PDF，读到哪一段，就可以随时让 AI 解释哪一段。
- **Cite（引）**：把论文收进经过核实的文献库，在 Word 里引用，按你需要的格式生成参考文献。
- **Agents（答）**：把文献库变成 AI 资料库。提一个研究问题，Agent 会检索并阅读论文原文，每个论断都标出页码，方便你核查。

你的文献、PDF 和笔记都是 vault 里的普通文件。插件界面为英文，文中提到的按钮和菜单保留英文原名。

## 为什么选它

<table>
<tr>
<td width="33%" valign="top">
<img src="assets/icons/cite.svg" width="44" alt=""><br>
<b>每句回答都能核对</b><br>
每个论断都标出论文、页码和原文。点一下，PDF 就打开到那句话。
</td>
<td width="33%" valign="top">
<img src="assets/icons/find.svg" width="44" alt=""><br>
<b>找全相关的论文</b><br>
Agent 检索整个文献库；AI 搜索档案帮它找到用不同说法讲同一件事的论文。
</td>
<td width="33%" valign="top">
<img src="assets/icons/word.svg" width="44" alt=""><br>
<b>在 Word 里边写边引</b><br>
从文献库插入引用和参考文献列表。内置 APA 7 和 GB/T 7714，也可以添加任意 CSL 格式。
</td>
</tr>
<tr>
<td width="33%" valign="top">
<img src="assets/icons/verify.svg" width="44" alt=""><br>
<b>文献经过核实</b><br>
拖入 PDF 或从浏览器保存：每条文献都向 DOI 登记机构确认，PDF 也会检查确实是这篇论文。
</td>
<td width="33%" valign="top">
<img src="assets/icons/ai.svg" width="44" alt=""><br>
<b>用你自己的 AI，不用注册</b><br>
ChatGPT 订阅、OpenAI 或 OpenRouter 的 key、Claude Code 或 Codex 都行。插件本身没有账号、不收费，也没有遥测。
</td>
<td width="33%" valign="top">
<img src="assets/icons/apps.svg" width="44" alt=""><br>
<b>在别的 AI 应用里也能用</b><br>
Claude、Codex 和 Gemini 可以通过 MCP 只读访问文献库，核查你稿子里的引用。
</td>
</tr>
</table>

## 看看它怎么用

### 向你的论文提问

**向 Agent 提一个研究问题。** 它检索并阅读你的论文，每个论断都标出出处论文和页码。点一下引用，PDF 就打开到被引的那句话。

![Agent 根据文献库回答一个关于睡眠与记忆的问题，点开引用后 PDF 定位到被引的句子](assets/demo/agent-question.gif)

**边读边问某一段。** 在 PDF 里选中一段，点 Ask，得到一个通俗的解释，带页码引用，也会指出这篇论文没能证明什么。

![在 PDF 中选中一段，在论文的 Ask 标签页提问，点页码引用打开出处](assets/demo/ask-about-passage.gif)

**在别的 AI 应用里核查一段话的引用。** 这里 Codex 通过 MCP 服务器读取被引的论文，对每条引用给出判断，附上页码、原文和修改建议。

![Codex 对照文献库里的论文，核查一段话中的三条引用](assets/demo/check-citations.gif)

### 在 Word 里引用

在 Word 里搜索文献库，插入引用，生成参考文献列表，切换引用格式。

![在 Word 中从文献库插入引用和参考文献列表，再改成 GB/T 7714 格式](assets/demo/word-citations.gif)

### 收集与阅读

<table>
<tr>
<td width="50%" valign="top">
<img src="assets/demo/add-from-pdf.gif" alt="拖入三篇 PDF，逐篇识别、核实，连同全文加入文献库"><br>
<b>从 PDF 添加论文。</b> 每篇按 DOI 或标题识别，并与 PDF 自身的文字核对后才加入，全文也会转换出来，供搜索和 AI 阅读。
</td>
<td width="50%" valign="top">
<img src="assets/demo/save-from-browser.gif" alt="浏览器扩展向登记机构确认一篇 PLoS ONE 论文，检查 PDF 后保存，该文献随即在 Obsidian 中打开"><br>
<b>在浏览器里保存正在看的论文。</b> 扩展向 DOI 登记机构确认这条文献，检查 PDF 确实是这篇论文，然后把两者一起存进文献库。
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/demo/ai-reference.gif" alt="AI help 把&quot;Walker and Stickgold 2004，Neuron 那篇综述&quot;变成填好的文献表单，然后创建"><br>
<b>凭零散的引用信息添加文献。</b> AI help 检索 Crossref 和 OpenAlex，核对 DOI，查重你的文献库，然后填好表单。点 Create 之前什么都不会保存。
</td>
<td width="50%" valign="top">
<img src="assets/demo/pdf-annotations.gif" alt="在 PDF 中高亮几段，其中一段加了批注，然后在 Annotations 标签页列出并筛选"><br>
<b>边读边高亮、写批注。</b> 用四种颜色高亮或划线，加批注，所有批注都能在该文献的 Annotations 标签页找到。
</td>
</tr>
</table>

## 开始使用

装好插件，大部分功能马上就能用，只有两样需要你自己准备：**Docling**，用来取得论文全文；以及**你自己的 AI**。[快速上手](docs/getting-started.zh-CN.md)说明为什么需要它们、装了能得到什么，以及怎么设置。

[![需要你自己准备的两样东西：安装 Docling 取得全文，接入你自己的 AI（ChatGPT 订阅、API key 或命令行工具）](assets/setup-zh.png)](docs/getting-started.zh-CN.md)

## 功能

- **文献库**：每条文献是 vault 里的一篇笔记（`ReadCiteAgents/References`），支持分组（collections）、文献表格，可以从 DOI、ISBN、arXiv、BibTeX、RIS 等格式导入。元数据会在线查询。
- **从 PDF 添加**：把 PDF 拖进文献库，每篇按 DOI 或标题识别。只有 PDF 自身的文字与登记记录一致，才算已核实。PDF 会复制进文献库并建立链接。
- **从浏览器保存**：Chrome 或 Edge 扩展保存你正在看的论文；你有权限时连同 PDF 一起保存。做法和"从 PDF 添加"相同：只有登记记录与页面一致，才算已核实。
- **PDF 阅读器**：用四种颜色高亮或划线并写批注，保存在该文献的笔记里。
- **全文与搜索**（可选）：用 [Docling](https://github.com/docling-project/docling) 把 PDF 和 Word 文件转成 Markdown，你和 AI 都能逐页搜索、阅读。
- **AI**（可选）：Agent 回答涉及整个文献库的研究问题（也能回答关于文献库本身的问题，比如某个分组里有什么）；"Ask this paper" 针对单篇论文提问；填写文献时还有 AI help。回答以 `[citekey, p. N, "原文"]` 的形式引用论文。AI 搜索档案（AI search profiles）根据全文为每篇论文生成一张检索卡片，帮助 Agent 找全与问题相关的论文（[为什么做、怎么做](docs/getting-started.zh-CN.md#ai-搜索档案ai-search-profiles)）。
- **外部集成**（可选）：Word 加载项，用于插入引用和生成参考文献（内置 APA 7 和 GB/T 7714，也可以添加任意 CSL 格式）；还可以通过 MCP 让 Claude、Codex、Gemini 等能运行本地 MCP 服务器的应用只读访问文献库。

所有可选功能都可以在 Settings → Read Cite + Agents 的 Features 里关闭。设置页顶部会列出每个已开启的功能还缺什么。

## 运行需要什么

仅支持桌面端（macOS、Windows、Linux）。文献库和阅读器本身不需要别的软件；可选部分需要你自己安装以下软件：

| 部分 | 需要 |
|---|---|
| 全文与搜索 | 装有 `docling` 的 Python 3（`pip install docling`），并在设置里填写这个 Python 的路径 |
| AI | 三选一：允许其他应用使用的 **ChatGPT 订阅**（Plus 或 Pro），在设置里点 Continue with ChatGPT（默认方式）；按用量付费的 **API key**，来自 [OpenAI](https://platform.openai.com/api-keys) 或 [OpenRouter](https://openrouter.ai/settings/keys)；或者**命令行工具**：[Claude Code](https://docs.anthropic.com/en/docs/claude-code)，用你自己的 Anthropic 账号或订阅登录；[Codex](https://developers.openai.com/codex/cli)，用你的 ChatGPT 账号登录 |
| Word 引用 | macOS 或 Windows 上的 Microsoft Word 桌面版 |
| 浏览器扩展 | 同一台电脑上的 Google Chrome 或 Microsoft Edge |
| AI 应用（MCP） | Claude Desktop、Codex、Gemini 或其他能运行本地 MCP 服务器的应用，以及 Node.js 18 或更新版本 |

Word 引用、浏览器扩展和 AI 应用的逐步设置方法，见[快速上手 → 可选的附加组件](docs/getting-started.zh-CN.md#可选的附加组件)。

## 披露说明

Read Cite + Agents 做的事比一般插件多，下面列出它在 vault 之外或通过网络做的所有事情。简单说：没有遥测，插件本身没有账号也不收费，除了下面列出的服务，不向任何地方发送数据。

- **网络。** 查询文献元数据时会访问 `api.crossref.org`、`api.openalex.org`、`doi.org`、`openlibrary.org`、`www.googleapis.com`（Google Books）和 `arxiv.org`。从 PDF 添加时，发送给这些服务的是从前几页读出的 DOI 和标题，不是 PDF 本身。如果你在设置里填了联系邮箱，它会按 Crossref 和 OpenAlex 的要求发送给它们。填写文献的 AI help 可以打开你给它的网页；在 AI 对话里打开网页搜索后，Claude Code 或 Codex 可能会为这次回答搜索网络、打开网页。用 ChatGPT 作为 AI 时，插件访问 `auth.openai.com` 登录，访问 `api.openai.com` 获取回答；用 API key 时，只访问 `api.openai.com`（OpenAI）或 `openrouter.ai`（OpenRouter）。除此之外不向任何地方发送数据，也没有遥测。
- **AI 与账号。** AI 功能使用你在设置里选的 AI：你的 ChatGPT 订阅（默认）、你的 OpenAI 或 OpenRouter API key，或者电脑上的命令行工具 Claude Code 或 Codex。你的问题和回答所需的段落，会以你自己的账号发送给 Anthropic（Claude Code）、经 Codex 发送给 OpenAI、发送到 OpenAI 的 API `api.openai.com`（ChatGPT 或 OpenAI key），或发送到 OpenRouter 的 `openrouter.ai`，再由它转给你所选模型的公司。当某个 PDF 用其他方法识别不出、由 AI 来填写文献时，发送的内容包括这个 PDF 前两页的文字。插件本身没有账号，也不收费。用 ChatGPT 时，你在浏览器里登录 `auth.openai.com`；第一次登录会用你电脑上生成的随机 ID 向 OpenAI 登记这个安装。登录凭据保存在 Obsidian 的钥匙串里，由系统加密（在没有钥匙串的旧版 Obsidian 里，保存在"证书"一条所说的文件夹中一个只有你能读的文件里），绝不放在 vault 或插件设置里。在设置里退出登录即可撤销；你也可以在 ChatGPT 的设置里断开这个插件，并在那里限制它的用量。API key 也用同样的方式保存，在设置里点 Remove 即可删除；用量由 OpenAI 或 OpenRouter 计入你的账户。
- **外部程序。** 插件会运行你自己安装的程序：`claude`（选 Claude Code 作为 AI 时）；`codex`（选 Codex 作为 AI 时；它在一个空的临时文件夹里只读运行，工具全部关闭，不读取你的 Codex 设置，而且每个 Codex 版本都会先检查确认它读不了文件）；装有 Docling 的 Python（用于转换；插件会把转换脚本 `converter.bundled.py` 写到自己的文件夹）；以及 `node`（由 Codex 或其他应用运行的 MCP 服务器；为了给你 node 的完整路径，插件会问你的登录 shell `node` 在哪里）。
- **本地服务器。** 开启 Word citations 时，插件在 `https://localhost:23121` 上提供 Word 加载项和一个只读的文献库接口。开启 Browser extension 并生成配对码后，插件在 `http://127.0.0.1:23122` 上等待浏览器扩展连接，扩展必须带上这个配对码，网页的请求一律拒绝。两者都只能从本机访问。
- **浏览器扩展。** 只有你点它的按钮时，它才读取当前页面：页面地址、标题、元数据标签和正文开头，只发送给本机上的插件。弹窗打开期间它会找论文的 PDF：在那个标签页里用你对该网站的访问权限下载页面上的 PDF 链接；插件也可能尝试这个链接，以及 OpenAlex 列出的开放获取版本。只有 PDF 的文字表明它就是这篇论文，才会提供给你保存。扩展没有其他权限，也不向别处发送任何东西。
- **证书。** Word 只通过 HTTPS 加载加载项，所以插件会生成一个只对 `localhost` 有效的证书，保存在 `~/Library/Application Support/ReadCiteAgents`（macOS）、`%APPDATA%\ReadCiteAgents`（Windows）或 `~/.config/rca`（Linux）。你可以在设置里信任它，系统会请你确认；之后也可以在设置里取消信任。
- **vault 之外的文件。** 开启 AI apps (MCP) 时，设置页会读取 `~/.codex/config.toml`，用来显示 Codex 是否已设置好；插件从不修改这个文件。当你复制 Codex 的设置或其他应用的启动命令时，插件会把 MCP 服务器 `mcp-server.cjs` 写到它自己的文件夹。
- **你的数据。** 文献、PDF、全文和笔记都留在你的 vault 里。AI 对话保存在插件文件夹的 `history/` 里。

## 自定义与更新

<details>
<summary>更新会保留什么，以及怎样修改插件而不丢失你的改动</summary>

<br>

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

</details>

## 开发

```bash
npm install
npm run dev     # 每次改动后重新构建 main.js
npm test
npm run build   # lint、main.js 和 integrations/claude/rca.mcpb
```

<details>
<summary>发布，以及在日常使用的 vault 里开发时的隐私检查</summary>

<br>

请修改 `src/` 和 `integrations/`，不要直接改 `main.js`。Word 加载项的文件和 MCP 服务器都打包进了 `main.js`，所以发布版只需要 `main.js`、`manifest.json` 和 `styles.css`。

发布版由版本标签构建（`npm run release -- x.y.z`），所以已提交的内容都会进入下一个发布版。在你开发插件的 vault 里，请用 `npm run build` 构建，不要用 Obsidian 的更新功能，否则你的 `main.js` 会被替换成上一个发布版。

如果你在自己日常使用的 vault 里开发，`npm run hooks` 会开启一项检查，拒绝包含以下内容的提交和推送：你的设置（`data.json`）、AI 对话（`history/`）、密钥，以及你自己的信息，即你在仓库之外保存的配置（`~/.config/rca/privacy.json`）里的姓名和词语，还有你 vault 里由你撰写的文献的 citekey、标题、DOI 和合作者。`npm run privacy` 检查当前 git 将要提交的文件，`npm run release` 会先检查所有提交。配置格式写在 `scripts/privacy-check.mjs` 开头。

</details>

## 许可

Read Cite + Agents 采用 MIT 许可证（见 `LICENSE`）。`main.js` 还打包了：

- Frank Bennett 的 [citeproc-js](https://github.com/Juris-M/citeproc-js)，采用 CPAL 1.0 或 AGPL 3.0，用于 Word 加载项。
- [CSL](https://citationstyles.org/) 格式（APA、GB/T 7714-2015 著者-出版年制）和语言文件，采用 CC BY-SA 3.0。APA 格式有改动（数据集标注为"[Data set]"）。
- [fflate](https://github.com/101arrowz/fflate)（MIT，用于 Word 加载项）、[pinyin-pro](https://github.com/zh-lx/pinyin-pro)（MIT）和 [yaml](https://github.com/eemeli/yaml)（ISC）。

完整的许可声明见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)，构建时也会附加到 `main.js` 末尾并打包进 `rca.mcpb`。
