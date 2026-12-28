import { Notice, Setting } from "obsidian";
import * as os from "os";
import { checkDoclingPython, isDoclingInVenv, isVenvPython, keepFoundDocling, needsDocling, venvDoclingVersion } from "../../pdf/docling.js";
import { DOCLING_GUIDE_URL, DOCLING_VERSION, MODEL_MIRROR, doclingAiInstructions, doclingInstallCommand, isNewerDocling, venvPython } from "../../pdf/doclingHelp.js";
import { testDoclingPython } from "../../pdf/conversion.js";
import { CITES_KEY, citationLinksSummary, updateCitationLinks } from "../../literature/citationLinks.js";
import { fulltextSourceOf, mayHaveMergedNumbers } from "../../literature/fulltext.js";
import { busyButton, showBusy } from "../busy.js";
import { addToggleSetting } from "./helpers.js";

// The Full text card: until Docling is there, what it is for and how to install it; then, with a
// Docling newer than the checked version, how to change it, and the PDFs still to convert. Under either, the Python that has Docling, with Test. The options are folded
// (renderFulltextOptions).
export function renderFulltextSettings(containerEl, { plugin, refresh }) {
  if (needsDocling(plugin)) renderDoclingSetup(containerEl, plugin, refresh);
  else {
    void renderDoclingVersion(containerEl.createDiv(), plugin, refresh);
    renderUnconverted(containerEl, plugin, refresh);
  }
  renderDoclingPython(containerEl, plugin, refresh);
}

const BENEFITS = [
  ["Answers from the whole paper.", "The AI quotes the exact sentence and its page, and a click opens the PDF there. Without full text it sees only titles and abstracts."],
  ["Search inside your papers.", "The library's search box finds words in the text, not only in titles."],
  ["Your library in other AI apps.", "Claude, Codex and Gemini can read your papers and check your citations against them."]
];

const terminal = () => (process.platform === "win32" ? "PowerShell" : "Terminal");

function copyButton(button, label, text, done) {
  return button.setButtonText(label).onClick(async () => {
    try {
      await navigator.clipboard.writeText(text);
      new Notice(done, 10000);
    } catch (error) {
      new Notice(`Could not copy: ${error.message}`);
    }
  });
}

const copyCommand = (button, command) => copyButton(button.setCta(), "Copy command", command, `Copied. Paste it into ${terminal()} and press Enter. This takes several minutes.`);

// Why Docling, and the two ways to install it: a command to run, or instructions for the user's
// coding AI. The plugin never installs it itself (Obsidian's policies don't allow that), but
// notices when it is there.
function renderDoclingSetup(containerEl, plugin, refresh) {
  const { settings } = plugin;
  const setup = containerEl.createDiv({ cls: "rca-docling" });
  setup.createEl("p", {
    text: "A PDF is laid out for printing, so its text comes out jumbled: columns, footers and tables run together. Docling, a free open-source tool, reads the layout and turns each paper into clean text the AI can use. It runs on this computer, and your PDFs aren't uploaded."
  });
  const list = setup.createEl("ul");
  for (const [what, why] of BENEFITS) {
    const item = list.createEl("li");
    item.createEl("strong", { text: what });
    item.createSpan({ text: ` ${why}` });
  }
  setup.createEl("p", { cls: "rca-docling-cost", text: "You install it once. It takes a few gigabytes; converting a paper then takes from a few seconds to about a minute." });

  // Choosing the mirrors sets where the models come from, too, unless an address was entered.
  const mirror = Boolean(plugin.doclingMirror);
  new Setting(setup)
    .setName("Download from")
    .setDesc(mirror
      ? "Tsinghua University's PyPI mirror, and hf-mirror.com for Docling's models. This way needs Python 3.10 to 3.12 on the computer (python.org)."
      : "The official sources. In mainland China, where they can be slow or blocked, choose the mirrors.")
    .addDropdown((dropdown) => dropdown
      .addOption("official", "Official sources")
      .addOption("mirror", "Mirrors in mainland China")
      .setValue(mirror ? "mirror" : "official")
      .onChange(async (value) => {
        plugin.doclingMirror = value === "mirror";
        if (plugin.doclingMirror && !settings.doclingModelEndpoint) settings.doclingModelEndpoint = MODEL_MIRROR;
        else if (!plugin.doclingMirror && settings.doclingModelEndpoint === MODEL_MIRROR) settings.doclingModelEndpoint = "";
        await plugin.saveSettings();
        refresh();
      }));
  const command = doclingInstallCommand({ mirror });
  new Setting(setup)
    .setName("Install it with one command")
    .setDesc(`Copy it, paste it into ${terminal()} and press Enter. It puts Docling in a folder of its own, docling-env in your home folder${mirror ? "" : ", with the Python it needs (through uv, a Python installer it adds to ~/.local/bin)"}.`)
    .addButton((button) => copyCommand(button, command));
  setup.createEl("code", { cls: "rca-docling-command", text: command });
  new Setting(setup)
    .setName("Or let your AI install it")
    .setDesc("Claude Code, Codex or another AI that can run commands on this computer does it for you, and sorts out what goes wrong.")
    .addButton((button) => copyButton(button, "Copy instructions", doclingAiInstructions({ mirror }), "Copied. Paste it into Claude Code, Codex or another coding AI."));
  const waiting = setup.createDiv({ cls: "rca-docling-waiting" });
  showBusy(waiting.createSpan(), "Waiting for Docling: this page notices when it's installed.");
  waiting.createEl("a", { text: "Step-by-step guide", href: DOCLING_GUIDE_URL });
  watchForDocling(plugin, setup, refresh);
}

// While el is on screen, looks every few seconds whether something has arrived; arrived() says so.
const WATCH_EVERY_MS = 4000;
function watch(el, arrived) {
  const look = async () => {
    if (el.isConnected && !(await arrived())) window.setTimeout(() => void look(), WATCH_EVERY_MS);
  };
  window.setTimeout(() => void look(), WATCH_EVERY_MS);
}

// Docling arriving in ~/docling-env: tests it, and draws the page again.
function watchForDocling(plugin, el, refresh) {
  watch(el, async () => {
    if (!isDoclingInVenv()) return false;
    const result = await checkDoclingPython(plugin, { again: true });
    if (!result.version) return false;
    if (result.found) await keepFoundDocling(plugin, result);
    new Notice(`Docling ${result.version} is ready. Read Cite + Agents can now make full texts.`, 8000);
    if (el.isConnected) refresh();
    return true;
  });
}

// With a Docling newer than the checked version: what it can get wrong, and how to change it.
// After that, the papers whose full texts may come from it, to convert again.
async function renderDoclingVersion(area, plugin, refresh) {
  const { python, version } = await checkDoclingPython(plugin);
  if (!version) return;
  const affected = plugin.references.entries().filter((entry) => mayHaveMergedNumbers(entry, plugin.settings) && !plugin.fulltext.statusOf(entry.citekey));
  if (isNewerDocling(version)) renderNewerDocling(area, plugin, refresh, { python, version, affected: affected.length });
  else if (affected.length > 0) renderReconvert(area, plugin, refresh, affected);
}

const countPapers = (count) => `${count} paper${count > 1 ? "s" : ""}`;

function renderNewerDocling(area, plugin, refresh, { python, version, affected }) {
  const box = area.createDiv({ cls: "rca-docling" });
  box.createEl("p", {
    text: `You have Docling ${version}. Versions after ${DOCLING_VERSION} may run numbers in tables together: in our tests, 2.159.2 turned "12.95 6 1.05" into "12.9561.05", so the AI could read the wrong numbers. ${DOCLING_VERSION}, the version this plugin was checked with, kept them apart.`
  });
  if (affected > 0) box.createEl("p", { text: `Change the version first. Then this page offers to convert again the ${countPapers(affected)} it may have affected.` });

  // The checked version in ~/docling-env, tested, becomes the one the plugin uses.
  const change = async () => {
    const found = { python: venvPython(os.homedir()) };
    found.version = await testDoclingPython(found.python).catch(() => "");
    if (!found.version || isNewerDocling(found.version)) return false;
    await keepFoundDocling(plugin, found);
    new Notice(`Read Cite + Agents now uses Docling ${found.version}.`, 8000);
    if (box.isConnected) refresh();
    return true;
  };
  const isThere = () => {
    const there = venvDoclingVersion();
    return Boolean(there) && !isNewerDocling(there);
  };
  const inVenv = isVenvPython(python);
  if (!inVenv && isThere()) {
    new Setting(box)
      .setName(`Use Docling ${venvDoclingVersion()}`)
      .setDesc("It's already on this computer, in docling-env in your home folder. Your other Docling stays as it is.")
      .addButton((button) => button.setCta().setButtonText("Use it").onClick(async () => {
        const done = busyButton(button.buttonEl, "Testing…");
        const changed = await change();
        done();
        if (!changed) new Notice("The Docling in docling-env doesn't work. Install it again with the command in the guide.", 10000);
      }));
    return;
  }
  const command = doclingInstallCommand({ mirror: Boolean(plugin.doclingMirror) || plugin.settings.doclingModelEndpoint === MODEL_MIRROR });
  new Setting(box)
    .setName(`Change to Docling ${DOCLING_VERSION}`)
    .setDesc(`Copy this command, paste it into ${terminal()} and press Enter. ${inVenv
      ? "It replaces the version in docling-env in your home folder."
      : "It puts this version in a folder of its own, docling-env in your home folder, and the plugin then uses that one. Your other Docling stays as it is."}`)
    .addButton((button) => copyCommand(button, command));
  box.createEl("code", { cls: "rca-docling-command", text: command });
  const waiting = box.createDiv({ cls: "rca-docling-waiting" });
  showBusy(waiting.createSpan(), `Waiting for Docling ${DOCLING_VERSION}: this page notices when it's installed.`);
  waiting.createEl("a", { text: "Step-by-step guide", href: DOCLING_GUIDE_URL });
  watch(box, async () => isThere() && change());
}

function renderReconvert(area, plugin, refresh, affected) {
  new Setting(area)
    .setName(`${countPapers(affected.length)} to convert again`)
    .setDesc(`A newer Docling${plugin.settings.doclingNewer ? ` (${plugin.settings.doclingNewer})` : ""} may have made their full texts, so numbers in their tables may be run together. It runs in the background, and you can stop it at any time.`)
    .addButton((button) => button.setButtonText(`Convert ${countPapers(affected.length)} again`).setCta().onClick(() => {
      plugin.fulltext.enqueue(affected);
      refresh();
    }));
}

// The papers added before Docling was there, converted in one go.
function renderUnconverted(containerEl, plugin, refresh) {
  const waiting = plugin.references.entries().filter((entry) => !entry.fulltext && fulltextSourceOf(entry) && !plugin.fulltext.statusOf(entry.citekey));
  if (waiting.length === 0) return;
  const papers = countPapers(waiting.length);
  new Setting(containerEl)
    .setName(`${papers} without full text`)
    .setDesc("Their files are here but haven't been converted. It runs in the background, and you can stop it at any time.")
    .addButton((button) => button.setButtonText(`Convert ${papers}`).setCta().onClick(() => {
      plugin.fulltext.enqueue(waiting);
      refresh();
    }));
}

// The Python that has Docling, with Test, which also looks for one when the field is empty.
function renderDoclingPython(containerEl, plugin, refresh) {
  let field = null;
  let setting = null;
  const missing = needsDocling(plugin);
  // The description, a link to how to install Docling, and Test's result under them.
  const describe = (result = "") => {
    setting.setDesc("The full path of a Python that has Docling. Empty: Test looks in ~/docling-env and the usual places. ");
    if (!missing) setting.descEl.createEl("a", { text: "How to install Docling", href: DOCLING_GUIDE_URL });
    if (result) setting.descEl.createDiv({ cls: "rca-setting-result", text: result });
  };
  setting = new Setting(containerEl)
    .setName(missing ? "Already have Docling?" : "Docling's Python")
    .addText((text) => {
      field = text;
      text
        .setPlaceholder("~/docling-env/bin/python")
        .setValue(plugin.settings.doclingPythonPath)
        .onChange(async (value) => {
          plugin.settings.doclingPythonPath = value.trim();
          await plugin.saveSettings();
        });
    })
    .addButton((button) => button.setButtonText("Test").onClick(async () => {
      const done = busyButton(button.buttonEl, "Testing…");
      try {
        const result = await checkDoclingPython(plugin, { again: true, everywhere: true });
        if (result.version && result.found) {
          await keepFoundDocling(plugin, result);
          field?.setValue(result.python);
          new Notice(`Found Docling ${result.version} at ${result.python}.`, 8000);
          refresh();
        } else if (isNewerDocling(result.version)) {
          // Says so above, where the page is drawn again.
          refresh();
        } else if (result.version) {
          describe(`✓ Docling ${result.version} is ready.`);
        } else if (!result.python) {
          describe("✗ No Python with Docling was found in ~/docling-env or the usual places. Install it, or enter its Python's path.");
        } else {
          describe(`✗ ${result.error}`);
        }
      } finally {
        done();
      }
    }));
  describe();
}

// Conversion options and citation links (folded in the Full text card).
export function renderFulltextOptions(containerEl, { plugin }) {
  new Setting(containerEl)
    .setName("Model download address")
    .setDesc("Docling downloads its models once, the first time it needs them, from Hugging Face. Where huggingface.co is slow or blocked, enter a mirror's address. Empty: Hugging Face.")
    .addText((text) => text
      .setPlaceholder("https://huggingface.co")
      .setValue(plugin.settings.doclingModelEndpoint || "")
      .onChange(async (value) => {
        plugin.settings.doclingModelEndpoint = value.trim();
        await plugin.saveSettings();
      }));
  addToggleSetting(containerEl, "Extract images", "Save figures as image files in the full text. Slower.", plugin, "pdfExtractImages");
  addToggleSetting(
    containerEl,
    "Recognize formulas",
    "Formulas become LaTeX, about 15 seconds more per paper that has them. Off: they're left out.",
    plugin,
    "recognizeFormulas"
  );
  new Setting(containerEl)
    .setName("Citation links")
    .setDesc(`Records which references in the library each paper cites, as "${CITES_KEY}" in its note. Runs by itself after conversions and edits.`)
    .addButton((button) => button.setButtonText("Update now").onClick(async () => {
      const done = busyButton(button.buttonEl, "Updating…");
      try {
        new Notice(citationLinksSummary(await updateCitationLinks(plugin)));
      } catch (error) {
        new Notice(`Updating citation links failed: ${error.message}`, 10000);
      } finally {
        done();
      }
    }));
}
