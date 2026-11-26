// An esbuild plugin that makes `import source from "rca:mcp-server"` give the MCP server
// (src/mcp/server.js, bundled for Node) as a string, so main.js carries it and can write it to the
// plugin folder for Codex (src/mcp/codex.js). Used by esbuild.config.mjs and tests/run.mjs.
import esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { noticesComment } from "./notices.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));

export function mcpServerPlugin() {
  return {
    name: "rca-mcp-server",
    setup(build) {
      build.onResolve({ filter: /^rca:mcp-server$/ }, () => ({ path: "mcp-server", namespace: "rca-mcp-server" }));
      build.onLoad({ filter: /.*/, namespace: "rca-mcp-server" }, async () => {
        const result = await esbuild.build({
          entryPoints: [path.join(root, "src/mcp/server.js")],
          bundle: true,
          platform: "node",
          format: "cjs",
          target: "node18",
          write: false,
          metafile: true,
          banner: { js: "// Read Cite + Agents MCP server, written by the plugin from its main.js — do not edit." },
          footer: { js: noticesComment() },
          logLevel: "warning"
        });
        return {
          contents: result.outputFiles[0].text,
          loader: "text",
          watchFiles: Object.keys(result.metafile.inputs).map((file) => path.resolve(root, file))
        };
      });
    }
  };
}
