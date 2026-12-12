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

要改代码，请 fork 这个仓库，把你的修改作为提交放在它之上。新版本发布后，把它合并进你的 fork，解决冲突后重新构建。如果你在 `manifest.json` 里给自己的构建换一个 `id`，Obsidian 会把它当作另一个插件：这里的更新永远不会覆盖它，它也收不到这些更新。如果你的修改对别人也有用，欢迎提 issue 或 pull request，这样它可以进入插件本身，你也就不用一直自己维护。

每个版本都能读取早期版本写下的笔记和设置。如果某个版本改变了写入的内容（新的 frontmatter 格式、改名的设置），它的发布说明会写明。

## 开发

```bash
npm install
npm run dev     # 每次改动后重新构建 main.js
npm test
npm run build   # lint、main.js 和 integrations/claude/rca.mcpb
```

### 发布，以及在日常使用的 vault 里开发时的隐私检查

请修改 `src/` 和 `integrations/`，不要直接改 `main.js`。Word 加载项的文件和 MCP 服务器都打包进了 `main.js`，所以发布版只需要 `main.js`、`manifest.json` 和 `styles.css`。

发布版由版本标签构建（`npm run release -- x.y.z`），所以已提交的内容都会进入下一个发布版。在你开发插件的 vault 里，请用 `npm run build` 构建，不要用 Obsidian 的更新功能，否则你的 `main.js` 会被替换成上一个发布版。

如果你在自己日常使用的 vault 里开发，`npm run hooks` 会开启一项检查，拒绝包含以下内容的提交和推送：你的设置（`data.json`）、AI 对话（`history/`）、密钥，以及你自己的信息，即你在仓库之外保存的配置（`~/.config/rca/privacy.json`）里的姓名和词语，还有你 vault 里由你撰写的文献的 citekey、标题、DOI 和合作者。`npm run privacy` 检查当前 git 将要提交的文件，`npm run release` 会先检查所有提交。配置格式写在 `scripts/privacy-check.mjs` 开头。

