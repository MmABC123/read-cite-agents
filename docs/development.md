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

**The quick way: let an AI change it.** Under Settings → Make it work your way, click **Copy instructions for your AI** (or run the command "Change this plugin with AI: copy instructions"), paste them into Claude Code, Codex or another coding AI, and add what you want changed. The instructions tell it to take the source of the version you have, change `src/`, test and build it, and install the result as your own copy (`rca-custom`, as in "Keep your own copy, without updates" below), without touching your notes, settings or conversations. Then turn the original off and your copy on. If the change would help others too, **Suggest it to everyone** opens a new issue here.

To change the code, fork this repository and keep your changes as commits on top of it. When a new version comes out, pull it into your fork, resolve any conflicts and build again. If you give your build a different `id` in `manifest.json`, Obsidian treats it as a separate plugin: updates from here never touch it, and it doesn't get them either. If your change would help others too, open an issue or a pull request, so it can go into the plugin itself and you don't have to carry it.

Each version reads the notes and settings written by earlier versions. When a release changes what it writes (a new frontmatter format, a renamed setting), its release notes say so.

### Keep your own copy, without updates

If you changed the plugin's files and want to keep them as they are, turn your copy into a plugin of its own. Obsidian then never offers it an update:

1. Quit Obsidian, or turn the plugin off under Settings → Community plugins.
2. Copy the folder `.obsidian/plugins/rca` in your vault to a new folder next to it, for example `.obsidian/plugins/rca-custom`.
3. In the new folder's `manifest.json`, change `"id": "rca"` to `"id": "rca-custom"` (the folder's name) and give it a name of its own, for example `"name": "Read Cite + Agents (my copy)"`.
4. In Settings → Community plugins, leave Read Cite + Agents off and turn on your copy. You can then uninstall the original.

Your settings come along in the copied `data.json`. Your references, PDFs, full texts and notes live in your vault's `ReadCiteAgents` folder, not in the plugin's folder, so both copies see them.

Keep only one of the two on at a time: both would open the same port for Word and the browser extension, and register the same views. If you connected AI apps such as Codex, copy their settings again under Settings → AI apps (MCP), since they still point at the old folder.

To come back to the released version later, turn your copy off and the original (reinstalled from Community plugins if you removed it) on.

## Development

```bash
npm install
npm run dev     # rebuild main.js on every change
npm test
npm run build   # lint, main.js and integrations/claude/rca.mcpb
```

### Releases, and the privacy check for developing in the vault you use

Edit `src/` and `integrations/`, never `main.js`. The files of the Word add-in and the browser extension, and the MCP server, are bundled into `main.js`, so a release needs only `main.js`, `manifest.json` and `styles.css`.

Releases are built from version tags (`npm run release -- x.y.z`), so whatever is committed goes into the next release. In a vault where you develop the plugin, build with `npm run build` rather than using Obsidian's Update, which would replace your `main.js` with the last release.

If you develop in the vault you use, `npm run hooks` turns on a check that refuses commits and pushes carrying your settings (`data.json`), AI conversations (`history/`), secrets, or your own words: the names and terms in a config you keep outside the repository (`~/.config/rca/privacy.json`), and the citekeys, titles, DOIs and co-authors of the references in your vault that you wrote. `npm run privacy` checks the files git would commit now, and `npm run release` checks every commit first. The format is at the top of `scripts/privacy-check.mjs`.

