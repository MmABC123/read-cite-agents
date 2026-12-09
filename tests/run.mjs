// Bundles each tests/*.test.js with "obsidian" aliased to a stub, then runs them with node --test.
import esbuild from "esbuild";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mcpServerPlugin } from "../esbuild.mcp.mjs";
import { wordAddinPlugin } from "../esbuild.word.mjs";

const tests = readdirSync("tests").filter((file) => file.endsWith(".test.js")).map((file) => `tests/${file}`);
const outdir = mkdtempSync(path.join(tmpdir(), "rca-tests-"));
await esbuild.build({
  entryPoints: tests,
  bundle: true,
  platform: "node",
  format: "esm",
  outdir,
  outExtension: { ".js": ".mjs" },
  alias: { obsidian: "./tests/obsidian-stub.js" },
  external: ["electron"],
  plugins: [mcpServerPlugin(), wordAddinPlugin()],
  loader: { ".py": "text" },
  // Node has no window: the plugin's timers are window.setTimeout (Obsidian's popout windows), so
  // the tests get the global object in its place.
  banner: { js: "import { createRequire as rcaCreateRequire } from 'node:module'; const require = rcaCreateRequire(import.meta.url); globalThis.window ??= globalThis;" },
  logLevel: "warning"
});
const outputs = tests.map((file) => path.join(outdir, path.basename(file).replace(/\.js$/, ".mjs")));
const result = spawnSync(process.execPath, ["--test", ...outputs], { stdio: "inherit" });
rmSync(outdir, { recursive: true, force: true });
process.exit(result.status ?? 1);
