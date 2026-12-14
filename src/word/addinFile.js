// Helping the user install the Word add-in by hand ("sideloading" its manifest, which main.js also
// serves at https://localhost:23121/manifest.xml). Installing it for them doesn't work everywhere:
// recent macOS keeps other apps out of Word's folder, Finder scripting included. So the plugin saves
// the manifest as a file and shows it in Finder or File Explorer, next to where it goes, and the
// Word guide (docs/word.md) takes the user through the rest:
//
//   macOS    drag the file into ~/Library/Containers/com.microsoft.Word/Data/Documents/wef, which
//            Finder opens too (or its parent, when Word hasn't made "wef" yet).
//   Windows  put it in a shared folder that Word trusts as an add-in catalog.

import { execFile } from "child_process";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { certificateDirectory } from "./certificate.js";

export const ADDIN_FILE_NAME = "read-cite-agents.xml";

export const canShowAddinFile = (platform = process.platform) => platform === "darwin" || platform === "win32";

export function macAddinFolder(home = os.homedir()) {
  return path.join(home, "Library", "Containers", "com.microsoft.Word", "Data", "Documents", "wef");
}

// Where the manifest is saved for the user: next to the certificate (certificate.js).
export function addinFilePath(platform = process.platform, home = os.homedir(), env = process.env) {
  return path.join(certificateDirectory(platform, home, env), "word-addin", ADDIN_FILE_NAME);
}

function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true }, (error, stdout, stderr) => {
      resolve({ ok: !error, output: `${stdout || ""}${stderr || ""}`.trim() });
    });
  });
}

// Saves the manifest and shows it: → { file, needsFolder } (needsFolder: Word's "wef" isn't there yet).
export async function showAddinFile(manifestXml, { platform = process.platform, home = os.homedir(), env = process.env, files = fs, exec = run } = {}) {
  if (!canShowAddinFile(platform)) throw new Error("The Word add-in works on macOS and Windows.");
  const file = addinFilePath(platform, home, env);
  await files.mkdir(path.dirname(file), { recursive: true });
  await files.writeFile(file, manifestXml, "utf8");
  if (platform === "win32") {
    // explorer.exe exits with 1 even when it worked.
    await exec("explorer.exe", [`/select,${file}`]);
    return { file, needsFolder: false };
  }
  const folder = macAddinFolder(home);
  const shown = await exec("open", [folder]);
  if (!shown.ok) await exec("open", [path.dirname(folder)]);
  await exec("open", ["-R", file]);
  return { file, needsFolder: !shown.ok };
}
