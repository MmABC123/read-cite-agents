# Word 引用

[English](word.md) | 简体中文 · [返回 README](../README.zh-CN.md)

![在 Word 中从文献库插入引用，其中一处同时引两篇，然后生成参考文献列表](../assets/demo/word-citations.webp)

**需要：** macOS 或 Windows 上的 Microsoft Word 桌面版。

**它能做什么。** 在 Word 里边写边引用：从侧边栏搜索文献库，插入引用，生成参考文献列表，随时切换格式。内置 APA 7 和 GB/T 7714，也可以添加其他 CSL 格式。

## 安装加载项

只需安装一次。引用时 Obsidian 必须保持运行。

1. 在设置里打开 Word citations，重新加载插件。
2. 点证书旁边的 **Trust**，系统询问时确认。
3. 点 Add-in in Word 旁边的 **Show the add-in file**。插件会把加载项存为 `read-cite-agents.xml`，并在 Finder（Windows 上是文件资源管理器）里显示它。

   ![设置里的 Word citations：Setup guide 打开本页，Show the add-in file 显示加载项文件](../assets/setup/word-settings.png)

4. **macOS：** Finder 还会打开 Word 的加载项文件夹 `wef`，把 `read-cite-agents.xml` 拖进去。如果 Finder 打开的是一个 `Documents` 文件夹，说明 Word 还没建 `wef`：在那里新建一个名为 `wef` 的文件夹，再把文件拖进去。如果 `wef` 里已经有你以前从本插件保存的 `manifest.xml`，把它删掉，否则加载项会出现两次。

   ![Finder：把 read-cite-agents.xml 从它所在的文件夹拖进 Word 的 wef 文件夹](../assets/setup/word-finder.png)

   **Windows：** 新建一个放加载项的文件夹（比如 `C:\Word add-ins`），把它共享出来（右键 → 属性 → 共享 → 共享），把 `read-cite-agents.xml` 放进去。在 Word 里打开 文件 → 选项 → 信任中心 → 信任中心设置 → 受信任的加载项目录，添加这个文件夹的网络路径（比如 `\\你的电脑名\Word add-ins`），勾选"显示在菜单中"，点确定。

5. 重启 Word。打开一个文档，点"开始 → **加载项**"，选择 Read Cite + Agents（Windows 上在"共享文件夹"下）。

   ![Word 的"开始"选项卡和"加载项"按钮](../assets/setup/word-addins.png)

**为什么要这几步。** Word 只通过安全连接（HTTPS）加载加载项，即使加载项就在你自己的电脑上，所以插件会生成一个只对 `localhost` 有效的证书，并由系统请你确认信任它。这个加载项不在微软的应用商店里，所以要"旁加载"：把它的一个小清单文件放到 Word 查找加载项的位置。较新的 macOS 不允许其他 App 写入 Word 的文件夹，所以这一步由你自己来做。要移除加载项，删掉这个文件并重启 Word。插件也在 `https://localhost:23121/manifest.xml` 提供这个清单。

**其他引用格式。** 内置 APA 第 7 版和 GB/T 7714-2015（著者-出版年制）。其他格式都在 Obsidian 的 Settings → Word citations → Citation styles 里添加和管理；Word 加载项只在这些格式之间选择（Style → Change…），并用你的文献做预览。

- **查找格式**：点 **Find a style…**，输入一种格式（Chicago author-date、Harvard、Vancouver、国标 顺序编码）或期刊名。插件在官方 [CSL 格式库](https://www.zotero.org/styles)（一万多种格式）里搜索，列出匹配的格式，常用格式排在前面。选中一个，插件会下载它，并用虚构的示例文献显示效果，看过再决定是否添加。点 **Add style** 会连同它需要的东西一起添加：期刊格式所依据的通用格式，以及非英文、非中文格式的语言文件。
- **用 AI 添加**（需要开启 AI 模块）：用于格式库里没有的格式（比如很多中文期刊的格式），或者在某个格式上做修改。点 **New style with AI…**，或在 Find a style 里点 **Ask AI…**，告诉 AI 你要投稿的期刊，或者描述你要的格式（比如“APA 7，但中文文献排在前面、按拼音排序”）。打开 Web（这里默认打开）时，它会先查期刊的参考文献要求和 CSL 格式库；如果格式库里正好有你要的格式，它会让你直接添加原版文件，方法同上。已有格式接近时，它在其基础上修改，否则从头写一个。保存之前，插件会先检查：必须是 Word 加载项能用的有效 CSL，并且能用虚构的示例文献生成引文和参考文献列表；检查结果和 AI 对改动的说明一起显示。可以在同一个对话框里继续要求修改，然后点 **Save style**。AI 只收到你的描述和你已有的格式，不会收到文献库里的任何内容。
- **从文件添加**：手里已有 `.csl` 文件时，点 **Add .csl file…**。

![查找格式：在官方格式库里搜到 Chicago 作者-出版年制，用示例文献预览后添加；再添加一个期刊格式，它所依据的通用格式也一起加进来](../assets/demo/howto-find-style.webp)

![官方格式库里没有《心理学报》，Find a style 转给 AI：AI 查阅期刊的参考文献要求、写出格式，用中英文示例文献检查通过后，保存到列表里](../assets/demo/howto-ai-style.webp)

格式文件放在 vault 的 `ReadCiteAgents/Styles` 里；设置页会列出每个格式缺什么，并可以删除格式。期刊格式往往只指向一个父格式（比如 APA），父格式也必须是内置的或已添加的（Find a style 会自动一起添加）。英文和中文以外语言的格式，需要该语言的 `locales-xx-XX.xml`（来自 [CSL 语言文件库](https://github.com/citation-style-language/locales)，Find a style 也会自动添加），否则会退回英文。不支持脚注格式。每个文档都保存一份自己的格式副本，所以格式被删除后、或者换到没有这个格式的 vault，文档仍能正常排版。

**在英文论文里引用中文文献。** 英文期刊要求中文文献也用英文引用：正文写 (Chen & Liu, 2022)，参考文献里作者写拼音，标题用英文并在后面加 "(in Chinese)"，期刊用英文名。所以中文文献在 Obsidian 的文献编辑器里有一栏 **English version**：英文标题、英文刊名和英文出版社（大多数中文期刊在英文摘要上方都印着），以及英文作者名；作者名不填时，自动用中文名的拼音（曾 读作 Zeng，欧阳 读作 Ouyang）。用 DOI 查询时，如果登记记录是英文的（Crossref 上的中文论文常常如此），会填进 English version，中文信息保持不变；AI 也会按论文上印的英文来填。之后所有英文格式（APA，以及你添加的格式）都用英文引用这篇文献；中文格式（GB/T 7714），或者中文文献按拼音排在前面的格式，仍然用中文。没有英文标题的文献会保留中文标题，刷新引用时会列出这些文献。

每个文档也可以自己决定，在 Style → Change… → References in Chinese 里选：跟随格式的语言（默认）、一律用中文（比如用 APA 写中文论文），或一律用英文。

![把文档的引用格式切换成 GB/T 7714，再换成 Chicago，切换前都能预览，所有引用和参考文献列表随之更新](../assets/demo/howto-word-style.webp)

---

**下一步：** [浏览器扩展](browser.zh-CN.md) · [AI 应用（MCP）](ai-apps.zh-CN.md) · [快速上手](getting-started.zh-CN.md)
