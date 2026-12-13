import addinFiles from "rca:word-addin";
import { STYLES_FOLDER, builtInStyles, readStyleFiles } from "../word/styles.js";
import { builtInLocales, checkStyle, loadCiteHelpers, loadCiteproc } from "../word/styleCheck.js";

// What checking a new citation style needs, read once per use: the add-in's built-in styles, the
// Styles folder as it is now, and check(xml, { path, extra }), styleCheck.js checkStyle with the
// add-in's citeproc. `extra`: files that come with the style ([{ path, text }], such as the parent
// style or the locale it downloads with it), checked as if they were in the folder already.
export async function loadStyleContext(app) {
  const builtIns = builtInStyles(addinFiles);
  const files = await readStyleFiles(app.vault);
  const CSL = loadCiteproc(addinFiles);
  const cite = loadCiteHelpers(addinFiles);
  const locales = builtInLocales(addinFiles);
  const check = (xml, { path = `${STYLES_FOLDER}/new-style.csl`, extra = [] } = {}) =>
    checkStyle(xml, { CSL, cite, builtIns, locales, files: [...files.filter((file) => !extra.some((added) => added.path === file.path)), ...extra], path });
  return { builtIns, files, check };
}
