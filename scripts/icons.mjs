// Renders every app icon from the two logo SVGs in assets/, so the browser extension, the Word
// add-in and the Claude connector always show the same logo:
//   logo-16.svg    (on the pixel grid)     → 16 px
//   logo-small.svg (thicker, solid quotes) → 32 px
//   logo-color.svg                         → 48 px and up
// Any of them changed: change the others to match.
// Run it after changing either SVG: node scripts/icons.mjs. It needs Google Chrome (headless), or
// CHROME=/path/to/chrome. The PNGs it writes are committed; the build doesn't run it.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TINY = "assets/logo-16.svg";
const SMALL = "assets/logo-small.svg";
const LARGE = "assets/logo-color.svg";
const ICONS = [
  ["integrations/browser/extension/icons/icon16.png", 16, TINY],
  ["integrations/browser/extension/icons/icon32.png", 32, SMALL],
  ["integrations/browser/extension/icons/icon48.png", 48, LARGE],
  ["integrations/browser/extension/icons/icon128.png", 128, LARGE],
  ["integrations/word/icon-32.png", 32, SMALL],
  ["integrations/word/icon-80.png", 80, LARGE],
  ["integrations/claude/icon.png", 512, LARGE]
];

const chrome = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
].find((candidate) => candidate && existsSync(candidate));
if (!chrome) {
  console.error("Google Chrome not found. Set CHROME=/path/to/chrome.");
  process.exit(1);
}

const work = mkdtempSync(path.join(tmpdir(), "rca-icons-"));
try {
  for (const [target, size, source] of ICONS) {
    // The SVG fills a page exactly its size, on a transparent background.
    const svg = readFileSync(path.join(root, source), "utf8");
    const page = path.join(work, `${size}.html`);
    writeFileSync(page, `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    execFileSync(chrome, [
      "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
      "--default-background-color=00000000", `--window-size=${size},${size}`,
      `--screenshot=${path.join(root, target)}`, `file://${page}`
    ], { stdio: "ignore", timeout: 30000 });
    console.log(`${target} (${size} px, from ${path.basename(source)})`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
