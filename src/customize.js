import * as path from "path";

// "Make it work your way": instructions to paste into Claude Code, Codex or another coding AI,
// so it changes the plugin's source and installs the result as the user's own copy, which
// updates never overwrite (docs/development.md). No Obsidian here, so the tests can load it.

export const REPOSITORY_URL = "https://github.com/MmABC123/read-cite-agents";
export const NEW_ISSUE_URL = `${REPOSITORY_URL}/issues/new`;
export const CUSTOMIZE_GUIDE_URL = `${REPOSITORY_URL}/blob/main/docs/development.md#customizing-and-updates`;
export const COPY_ID = "rca-custom";
export const COPY_NAME = "Read Cite + Agents (my copy)";

// → the instructions. id: the running plugin's ("rca" when it is the released one); pluginDir:
// its folder's full path; vaultPath: the vault's.
export function customizeInstructions({ version, id, pluginDir, vaultPath }) {
  const copy = id !== "rca";
  const copyDir = copy ? pluginDir : path.join(path.dirname(pluginDir), COPY_ID);
  const lines = [
    `I want to change the Obsidian plugin Read Cite + Agents, version ${version}, that I use. Please make the change I describe at the end${copy ? " in my own copy of it" : ", as my own copy of the plugin"}.`,
    "",
    "My setup",
    `- Vault: ${vaultPath}`,
    copy
      ? `- My copy of the plugin: ${pluginDir} (id "${id}"), built from the source. If you know the folder it was built from, work there.`
      : `- The plugin's folder: ${pluginDir} (id "rca", the released plugin).`,
    `- Source code: ${REPOSITORY_URL} (tag ${version} is this version).`,
    "",
    "How to do it",
    `1. ${copy ? "If you don't have the source folder, clone" : "Clone"} the repository into a folder outside the vault, such as ~/read-cite-agents-custom, and check out tag ${version}. Read README.md and docs/development.md first.`,
    "2. Make the change in src/ (and styles.css), never in a built main.js. Keep it small and in the code's own style, and add or update tests where the code has them.",
    "3. Run npm install, npm test and npm run build, and fix what fails.",
    copy
      ? `4. Copy the built main.js and styles.css into ${copyDir}. Keep its manifest.json id ("${id}") and its data.json.`
      : `4. Install it as a plugin of its own, so updates never overwrite it (docs/development.md, "Keep your own copy, without updates"): make the folder ${copyDir} with the built main.js and styles.css, and manifest.json with "id" changed to "${COPY_ID}" and "name" to "${COPY_NAME}". Copy data.json from ${pluginDir}, so my settings come along.`,
    `5. Change nothing else in the vault: not my notes, not the ReadCiteAgents folder, and not data.json or history/ in ${pluginDir}. Don't push or publish anything.`,
    copy
      ? "6. Tell me what you changed, and to reload the plugin in Obsidian (Settings → Community plugins: turn it off and on)."
      : `6. Tell me what you changed and what to do next: in Obsidian, Settings → Community plugins, turn off Read Cite + Agents, turn on ${COPY_NAME}, and reload. Only one of the two should be on. Remind me that AI apps I connected, such as Codex (Settings → AI apps), need their settings copied again from my copy.`,
    "",
    "The change I want:",
    ""
  ];
  return lines.join("\n");
}
