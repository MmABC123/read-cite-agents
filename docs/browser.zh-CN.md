# 浏览器扩展

[English](browser.md) | 简体中文 · [返回 README](../README.zh-CN.md)

![浏览器扩展向登记机构确认一篇 PLoS ONE 论文，检查 PDF 后保存，该文献随即出现在文献库里，并转换全文](../assets/demo/howto-save-from-browser.webp)

**需要：** 同一台电脑上的 Google Chrome 或 Microsoft Edge。

**它能做什么。** 在出版社网站的论文页面点一下扩展：它读取页面，向 DOI 登记机构确认这条文献，找到你有权限下载的 PDF，检查是同一篇论文，然后把两者一起存进文献库。开启了全文的话，PDF 也会一并转换。

## 设置

只需安装一次，以后由插件保持更新。

1. 在设置里打开 Browser extension，重新加载插件，然后点 **Make a pairing code**。
2. 点 **Show the extension folder**。插件会把扩展存为一个名为 `rca-browser` 的文件夹，并在 Finder（Windows 上是文件资源管理器）里显示它。
3. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启"开发者模式"，把 `rca-browser` 文件夹拖到这个页面上。也可以点"加载已解压的扩展程序"再选择这个文件夹：在 macOS 上，把它从 Finder 拖进打开的对话框即可。
4. 打开扩展的选项页（从扩展菜单，或弹窗里的 Options），粘贴配对码，点 Save and test。

不要移动这个文件夹，也不要关掉开发者模式：浏览器从这个文件夹运行扩展，关掉开发者模式会停用它。插件更新后，你下次点扩展时它会自己更新，并提示你再点一次。

**如果以前是用 `rca-browser.zip` 安装的，** 先在 `chrome://extensions` 里移除旧的，再做一次第 2 到 4 步。

**如果浏览器打不开这个文件夹**（有些 Linux 安装包不允许浏览器读取隐藏文件夹），从[最新发布版](../../../releases/latest)下载 `rca-browser.zip`，解压到你选的文件夹，再加载它。更新时，用新 zip 的内容替换文件夹里的内容。

**使用。** 在论文页面点扩展按钮：它会显示这条文献（类型、作者、年份、发表处、DOI、摘要）、登记记录是否确认了它，以及登记记录缺少、改由页面或 OpenAlex 补上的字段。它还会找 PDF（页面上的链接，或开放获取版本）并检查是不是这篇论文；你可以选择连同文献一起保存，也可以不要。没有 PDF 时可以先保存，以后再补：打开出版社页面再点一次，或者把 PDF 拖到这条文献上。登记机构确认不了的文献，会在 Obsidian 的文献编辑器里打开，让你检查。在浏览器里打开的是 PDF 时，点扩展会在 Obsidian 里打开"从 PDF 添加"。使用时 Obsidian 必须保持运行。

**为什么要这几步设置。** 这个扩展不在 Chrome 应用商店里，所以要在开发者模式下加载。它只和你电脑上的插件通信，配对码确保只有你的扩展能连接插件，网页不行。

---

**下一步：** [Word 引用](word.zh-CN.md) · [AI 应用（MCP）](ai-apps.zh-CN.md) · [快速上手](getting-started.zh-CN.md)
