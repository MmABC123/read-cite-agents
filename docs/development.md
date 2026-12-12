# Customizing, updates and development

English | [简体中文](development.zh-CN.md) · [Back to the README](../README.md)

## Customizing and updates

An update from Obsidian replaces `main.js`, `manifest.json` and `styles.css` in the plugin's folder, and nothing else. So:

| What you changed | After an update |
|---|---|
| Settings | Kept |
| Your references, PDFs, full texts, notes and AI conversations | Kept |
| A [CSS snippet](https://help.obsidian.md/snippets) in `.obsidian/snippets/` | Kept: the way to change how the plugin looks |
| `main.js` or `styles.css` in the plugin's folder | **Replaced, and your edits are lost** |
| Your own build from a fork, still with the id `rca` | **Replaced** by the release once its version is higher |

To change the code, fork this repository and keep your changes as commits on top of it. When a new version comes out, pull it into your fork, resolve any conflicts and build again. If you give your build a different `id` in `manifest.json`, Obsidian treats it as a separate plugin: updates from here never touch it, and it doesn't get them either. If your change would help others too, open an issue or a pull request, so it can go into the plugin itself and you don't have to carry it.

Each version reads the notes and settings written by earlier versions. When a release changes what it writes (a new frontmatter format, a renamed setting), its release notes say so.

## Development

```bash
npm install
npm run dev     # rebuild main.js on every change
npm test
npm run build   # lint, main.js and integrations/claude/rca.mcpb
```

### Releases, and the privacy check for developing in the vault you use

Edit `src/` and `integrations/`, never `main.js`. The Word add-in's files and the MCP server are bundled into `main.js`, so a release needs only `main.js`, `manifest.json` and `styles.css`.

Releases are built from version tags (`npm run release -- x.y.z`), so whatever is committed goes into the next release. In a vault where you develop the plugin, build with `npm run build` rather than using Obsidian's Update, which would replace your `main.js` with the last release.

If you develop in the vault you use, `npm run hooks` turns on a check that refuses commits and pushes carrying your settings (`data.json`), AI conversations (`history/`), secrets, or your own words: the names and terms in a config you keep outside the repository (`~/.config/rca/privacy.json`), and the citekeys, titles, DOIs and co-authors of the references in your vault that you wrote. `npm run privacy` checks the files git would commit now, and `npm run release` checks every commit first. The format is at the top of `scripts/privacy-check.mjs`.

