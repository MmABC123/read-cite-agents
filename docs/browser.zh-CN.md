# 浏览器扩展

[English](browser.md) | 简体中文 · [返回 README](../README.zh-CN.md)

![浏览器扩展向登记机构确认一篇 PLoS ONE 论文，检查 PDF 后保存，该文献随即在 Obsidian 中打开](../assets/demo/howto-save-from-browser.webp)

**需要：** 同一台电脑上的 Google Chrome 或 Microsoft Edge。

**它能做什么。** 在出版社网站的论文页面点一下扩展：它读取页面，向 DOI 登记机构确认这条文献，找到你有权限下载的 PDF，检查是同一篇论文，然后把两者一起存进文献库。开启了全文的话，PDF 也会一并转换。

**设置。**

1. 在设置的 Features 里开启 Browser extension，重新加载插件，然后点 Make a pairing code。
2. 从[最新发布版](../../../releases/latest)下载 `rca-browser.zip`，解压到一个会长期保留的文件夹（扩展就从这里运行）。
3. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启"开发者模式"，点"加载已解压的扩展程序"，选择 `rca-browser` 文件夹。
4. 打开扩展的选项页（从扩展菜单，或弹窗里的 Options），粘贴配对码，点 Save and test。

**使用。** 在论文页面点扩展按钮：它会显示这条文献（类型、作者、年份、发表处、DOI、摘要）、登记记录是否确认了它，以及登记记录缺少、改由页面或 OpenAlex 补上的字段。它还会找 PDF（页面上的链接，或开放获取版本）并检查是不是这篇论文；你可以选择连同文献一起保存，也可以不要。没有 PDF 时可以先保存，以后再补：打开出版社页面再点一次，或者把 PDF 拖到这条文献上。登记机构确认不了的文献，会在 Obsidian 的文献编辑器里打开，让你检查。在浏览器里打开的是 PDF 时，点扩展会在 Obsidian 里打开"从 PDF 添加"。使用时 Obsidian 必须保持运行。更新时，下载新的 zip，替换文件夹里的内容，再在 `chrome://extensions` 里点刷新箭头。

**为什么要这几步设置。** 这个扩展不在 Chrome 应用商店里，所以要在开发者模式下加载。它只和你电脑上的插件通信，配对码确保只有你的扩展能连接插件，网页不行。

---

**下一步：** [Word 引用](word.zh-CN.md) · [AI 应用（MCP）](ai-apps.zh-CN.md) · [快速上手](getting-started.zh-CN.md)
