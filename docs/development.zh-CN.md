# 自定义、更新与开发

[English](development.md) | 简体中文 · [返回 README](../README.zh-CN.md)

## 自定义与更新

从 Obsidian 更新插件时，只会替换插件文件夹里的 `main.js`、`manifest.json` 和 `styles.css`，别的都不动。所以：

| 你改过的东西 | 更新之后 |
|---|---|
| 设置 | 保留 |
| 你的文献、PDF、全文、笔记和 AI 对话 | 保留 |
| `.obsidian/snippets/` 里的 [CSS 片段](https://help.obsidian.md/snippets) | 保留：这是修改插件外观的正确方式 |
| 插件文件夹里的 `main.js` 或 `styles.css` | **被替换，你的修改会丢失** |
| 你从 fork 自己构建、id 仍为 `rca` 的版本 | 发布版版本号更高时**被替换** |

**最快的办法：让 AI 来改。** 在 Settings → Make it work your way 里点 **Copy instructions for your AI**（也可以运行命令 "Change this plugin with AI: copy instructions"），把复制下来的指令粘贴到 Claude Code、Codex 或其他写代码的 AI 里，再补一句你想改什么。这段指令会让 AI 取你所装版本的源码，在 `src/` 里修改、测试并构建，然后装成你自己的副本（`rca-custom`，做法见下面的"保留自己的版本，不再更新"），不会动你的笔记、设置和对话。之后关掉原插件、打开你的副本即可。如果这个改动对别人也有用，点 **Suggest it to everyone** 会在这里新建一个 issue。

要改代码，请 fork 这个仓库，把你的修改作为提交放在它之上。新版本发布后，把它合并进你的 fork，解决冲突后重新构建。如果你在 `manifest.json` 里给自己的构建换一个 `id`，Obsidian 会把它当作另一个插件：这里的更新永远不会覆盖它，它也收不到这些更新。如果你的修改对别人也有用，欢迎提 issue 或 pull request，这样它可以进入插件本身，你也就不用一直自己维护。

每个版本都能读取早期版本写下的笔记和设置。如果某个版本改变了写入的内容（新的 frontmatter 格式、改名的设置），它的发布说明会写明。

### 保留自己的版本，不再更新

如果你改过插件的文件，想一直保留现在这样，可以把你的这份变成一个独立的插件。这样 Obsidian 就永远不会给它推送更新：

1. 退出 Obsidian，或者在 设置 → 第三方插件 里先关掉这个插件。
2. 把 vault 里的 `.obsidian/plugins/rca` 文件夹复制一份，放在旁边，比如叫 `.obsidian/plugins/rca-custom`。
3. 打开新文件夹里的 `manifest.json`，把 `"id": "rca"` 改成 `"id": "rca-custom"`（和文件夹同名），再换个名字，比如 `"name": "Read Cite + Agents (my copy)"`。
4. 在 设置 → 第三方插件 里，保持原来的 Read Cite + Agents 关闭，打开你的这份。之后可以卸载原来的。

你的设置在复制过来的 `data.json` 里，会一起带过去。文献、PDF、全文和笔记都在 vault 的 `ReadCiteAgents` 文件夹里，不在插件文件夹里，所以两份都能看到。

两份不要同时打开：它们会抢 Word 和浏览器扩展用的同一个端口，也会重复注册同样的界面。如果你连接过 Codex 等 AI 应用，请在 设置 → AI apps (MCP) 里重新复制一次配置，因为它们还指向原来的文件夹。

以后想回到发布版，关掉你的这份，打开原来的插件即可（如果已经卸载，从第三方插件市场重新安装）。

## 开发

```bash
npm install
npm run dev     # 每次改动后重新构建 main.js
npm test
npm run build   # lint、main.js 和 integrations/claude/rca.mcpb
```

### 发布，以及在日常使用的 vault 里开发时的隐私检查

请修改 `src/` 和 `integrations/`，不要直接改 `main.js`。Word 加载项和浏览器扩展的文件，以及 MCP 服务器，都打包进了 `main.js`，所以发布版只需要 `main.js`、`manifest.json` 和 `styles.css`。

发布版由版本标签构建（`npm run release -- x.y.z`），所以已提交的内容都会进入下一个发布版。在你开发插件的 vault 里，请用 `npm run build` 构建，不要用 Obsidian 的更新功能，否则你的 `main.js` 会被替换成上一个发布版。

如果你在自己日常使用的 vault 里开发，`npm run hooks` 会开启一项检查，拒绝包含以下内容的提交和推送：你的设置（`data.json`）、AI 对话（`history/`）、密钥，以及你自己的信息，即你在仓库之外保存的配置（`~/.config/rca/privacy.json`）里的姓名和词语，还有你 vault 里由你撰写的文献的 citekey、标题、DOI 和合作者。`npm run privacy` 检查当前 git 将要提交的文件，`npm run release` 会先检查所有提交。配置格式写在 `scripts/privacy-check.mjs` 开头。

