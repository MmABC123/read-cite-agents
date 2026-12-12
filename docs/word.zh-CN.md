# Word 引用

[English](word.md) | 简体中文 · [返回 README](../README.zh-CN.md)

![在 Word 中从文献库插入引用，其中一处同时引两篇，然后生成参考文献列表](../assets/demo/word-citations.webp)

**需要：** macOS 或 Windows 上的 Microsoft Word 桌面版。

**它能做什么。** 在 Word 里边写边引用：从侧边栏搜索文献库，插入引用，生成参考文献列表，随时切换格式。内置 APA 7 和 GB/T 7714，也可以添加其他 CSL 格式。

**设置。**

1. 在设置的 Features 里开启 Word citations。
2. 点证书旁边的 Trust，系统询问时确认。
3. 旁加载（sideload）插件提供的加载项清单，地址是 `https://localhost:23121/manifest.xml`：
   - macOS：把它保存到 `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/`，然后重启 Word。
   - Windows：把它放进一个共享文件夹，再把这个文件夹添加为受信任的加载项目录（文件 → 选项 → 信任中心 → 受信任的加载项目录）。
4. 在 Word 里，从"开始 → 加载项"打开它。

引用时 Obsidian 必须保持运行。

**为什么要这几步设置。** Word 只通过安全连接（HTTPS）加载加载项，即使加载项就在你自己的电脑上，所以插件会生成一个只对 `localhost` 有效的证书，并由系统请你确认信任它。这个加载项不在微软的应用商店里，所以要"旁加载"：把它的一个小清单文件放到 Word 查找加载项的位置。

**其他引用格式。** 内置 APA 第 7 版和 GB/T 7714-2015（著者-出版年制）。其他格式都在 Obsidian 的 Settings → Word citations → Citation styles 里添加和管理；Word 加载项只在这些格式之间选择（Style → Change…），并用你的文献做预览。

- **用 AI 添加**（需要开启 AI 模块）：点 **New style with AI…**，告诉 AI 你要投稿的期刊，或者描述你要的格式（比如“APA 7，但中文文献排在前面、按拼音排序”）。打开 Web（这里默认打开）时，它会先查期刊的参考文献要求和 CSL 格式库。已有格式接近时，它在其基础上修改，否则从头写一个。保存之前，插件会先检查：必须是 Word 加载项能用的有效 CSL，并且能用虚构的示例文献生成引文和参考文献列表；检查结果和 AI 对改动的说明一起显示。可以在同一个对话框里继续要求修改，然后点 **Save style**。AI 只收到你的描述和你已有的格式，不会收到文献库里的任何内容。
- **从文件添加**：从 [CSL 格式库](https://www.zotero.org/styles) 下载格式的 `.csl` 文件，点 **Add .csl file…**。

![用 AI 新建引用格式：说出期刊名，AI 查阅期刊的参考文献要求、写出格式，用示例文献检查通过后，保存到列表里](../assets/demo/howto-ai-style.webp)

格式文件放在 vault 的 `ReadCiteAgents/Styles` 里；设置页会列出每个格式缺什么，并可以删除格式。期刊格式往往只指向一个父格式（比如 APA），父格式也必须是内置的或已添加的。英文和中文以外语言的格式，需要用同样的方法添加该语言的 `locales-xx-XX.xml`（来自 [CSL 语言文件库](https://github.com/citation-style-language/locales)），否则会退回英文。不支持脚注格式。每个文档都保存一份自己的格式副本，所以格式被删除后、或者换到没有这个格式的 vault，文档仍能正常排版。

![把文档的引用格式切换成 GB/T 7714，带预览，所有引用和参考文献列表随之更新](../assets/demo/howto-word-style.webp)

---

**下一步：** [浏览器扩展](browser.zh-CN.md) · [AI 应用（MCP）](ai-apps.zh-CN.md) · [快速上手](getting-started.zh-CN.md)
