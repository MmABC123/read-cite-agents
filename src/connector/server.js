import { Notice } from "obsidian";
import { randomBytes, timingSafeEqual } from "crypto";
import * as http from "http";
import { CONNECTOR_PORT } from "../constants.js";
import { BrowserConnector } from "./connector.js";

// The server the browser extension talks to: plain HTTP on 127.0.0.1 only (a loopback address,
// which browsers let extensions reach without a certificate). Every request but /connector/ping
// must carry the pairing token the settings show (X-RCA-Token), so no other web page or program on
// this computer can read or add to the library. Browsers also send a page's origin: only extension
// origins get CORS headers, and a host name other than 127.0.0.1/localhost (DNS rebinding) is
// refused. It runs while the Browser extension option is on and a token has been made.

const MAX_BODY = 120 * 1024 * 1024;
const EXTENSION_ORIGIN = /^(chrome|moz|safari-web)-extension:\/\/[a-z0-9-]+$/i;

export function newConnectorToken() {
  return randomBytes(24).toString("base64url");
}

export function tokenMatches(given, expected) {
  const a = Buffer.from(String(given || ""));
  const b = Buffer.from(String(expected || ""));
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Request too large"), { status: 413 }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

export class ConnectorServer {
  constructor(plugin) {
    this.plugin = plugin;
    this.connector = new BrowserConnector(plugin);
    this.server = null;
    this.portInUse = false;
  }

  get running() {
    return Boolean(this.server?.listening);
  }

  start() {
    if (this.server || !this.plugin.settings.connectorToken) return;
    this.portInUse = false;
    this.server = http.createServer((request, response) => {
      this.handle(request, response).catch((error) => this.send(request, response, error.status || 500, { error: error.message || String(error) }));
    });
    this.server.on("error", (error) => {
      this.server = null;
      // Usually the plugin in another open vault: only one vault at a time can serve the extension.
      this.portInUse = error.code === "EADDRINUSE";
      if (this.portInUse) {
        new Notice(`Read Cite + Agents: the browser extension is off in this vault. Port ${CONNECTOR_PORT} is in use, most likely by the plugin in another open vault; close that vault and reload the plugin to save to this one.`, 8000);
        return;
      }
      console.warn("[Read Cite + Agents] browser extension server failed", error);
      new Notice(`Read Cite + Agents: the browser extension's server could not start: ${error.message}`, 8000);
    });
    this.server.listen(CONNECTOR_PORT, "127.0.0.1");
  }

  stop() {
    this.server?.close();
    this.server = null;
  }

  restart() {
    this.stop();
    this.start();
  }

  send(request, response, status, payload) {
    const origin = String(request.headers.origin || "");
    const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
    if (EXTENSION_ORIGIN.test(origin)) Object.assign(headers, {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Content-Type, X-RCA-Token",
      "Access-Control-Allow-Methods": "GET, POST",
      Vary: "Origin"
    });
    response.writeHead(status, headers);
    response.end(payload === null ? "" : JSON.stringify(payload));
  }

  async handle(request, response) {
    const host = String(request.headers.host || "").toLowerCase();
    if (host !== `127.0.0.1:${CONNECTOR_PORT}` && host !== `localhost:${CONNECTOR_PORT}`) return this.send(request, response, 421, { error: "Unknown host" });
    const origin = String(request.headers.origin || "");
    // Web pages may not use it at all; only the extension (and tools without an origin, like curl).
    if (origin && !EXTENSION_ORIGIN.test(origin)) return this.send(request, response, 403, { error: "Not allowed from a web page" });
    if (request.method === "OPTIONS") return this.send(request, response, 204, null);
    const url = new URL(request.url, `http://127.0.0.1:${CONNECTOR_PORT}`);
    const paired = tokenMatches(request.headers["x-rca-token"], this.plugin.settings.connectorToken);
    if (url.pathname === "/connector/ping" && request.method === "GET") {
      return this.send(request, response, 200, { ok: true, app: "Read Cite + Agents", version: this.plugin.manifest.version, paired });
    }
    if (!paired) return this.send(request, response, 401, { error: "Not paired. Copy the pairing code from Settings → Read Cite + Agents → Browser extension into the extension's options." });
    if (url.pathname === "/connector/collections" && request.method === "GET") {
      await this.plugin.collectionsReady;
      return this.send(request, response, 200, { collections: this.connector.collections() });
    }
    if (request.method !== "POST") return this.send(request, response, 405, { error: "Method not allowed" });
    if (!/^application\/json\b/i.test(String(request.headers["content-type"] || ""))) return this.send(request, response, 415, { error: "Send JSON" });
    let body;
    try {
      body = JSON.parse(await readBody(request));
    } catch (error) {
      return this.send(request, response, error.status || 400, { error: error.status ? error.message : "Invalid JSON" });
    }
    const page = body?.page;
    if (!page || typeof page.url !== "string") return this.send(request, response, 400, { error: "No page" });
    if (url.pathname === "/connector/identify") return this.send(request, response, 200, await this.connector.describe(page));
    if (url.pathname === "/connector/pdf") return this.send(request, response, 200, await this.connector.findPdf(page, body.pdf || null));
    if (url.pathname === "/connector/save") {
      await this.plugin.collectionsReady;
      return this.send(request, response, 200, await this.connector.save({ page, collection: body.collection || null, pdf: body.pdf || null }));
    }
    return this.send(request, response, 404, { error: "Not found" });
  }
}
