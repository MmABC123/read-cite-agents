// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import RcaPlugin from "../src/main.js";
import { ReferenceLibrary } from "../src/literature/library.js";
import { WordServer } from "../src/word/server.js";
import { FIXTURE_ITEMS, fixtureVault } from "./helpers.js";

function plugin() {
  const instance = Object.create(RcaPlugin.prototype);
  instance.app = fixtureVault(FIXTURE_ITEMS, "ReadCiteAgents/References/Items").app;
  instance.references = new ReferenceLibrary(instance.app);
  return instance;
}

async function request(method, url, { headers = { host: "localhost:23121" }, body = "", target = new WordServer(plugin()) } = {}) {
  const response = { status: 0, headers: {}, body: "" };
  const incoming = Object.assign(Readable.from(body ? [Buffer.from(body)] : []), { method, url, headers });
  await target.handleRequest(incoming, {
    writeHead: (status, headers) => Object.assign(response, { status, headers }),
    end: (body) => {
      response.body = String(body ?? "");
    }
  });
  return response;
}

test("the Word task pane can search and fetch CSL items", async () => {
  const named = plugin();
  named.app.vault.getName = () => "Sample Vault";
  assert.deepEqual(JSON.parse((await request("GET", "/api/ping", { target: new WordServer(named) })).body), { ok: true, vault: "Sample Vault", references: 3 });
  const search = JSON.parse((await request("GET", "/api/search?q=values")).body);
  assert.deepEqual(search.map((entry) => entry.citekey), ["sagiv2022", "schwartz2012"]);
  const items = JSON.parse((await request("GET", "/api/items?keys=lin2023,missing")).body);
  assert.deepEqual(items.map((item) => item.id), ["lin2023"]);
  const recent = JSON.parse((await request("GET", "/api/recent?limit=2")).body);
  assert.deepEqual(recent.map((entry) => entry.citekey), ["sagiv2022", "lin2023"], "newest date-added first");
  assert.deepEqual(Object.keys(recent[0]).sort(), ["authors", "citekey", "container", "evidence", "title", "year"]);
});

test("the task pane's files are served from main.js only", async () => {
  const page = await request("GET", "/taskpane.html");
  assert.equal(page.status, 200);
  assert.match(page.headers["Content-Type"], /text\/html/);
  assert.equal((await request("GET", "/..%2Fmain.js")).status, 404);
  assert.equal((await request("GET", "/nope.js")).status, 404);
  assert.equal((await request("POST", "/api/ping")).status, 405);
  assert.equal((await request("POST", "/api/items")).status, 405, "the API only reads");
  assert.equal((await request("OPTIONS", "/api/items")).status, 405);
});

test("every file of integrations/word is carried in main.js, byte for byte", async () => {
  const fs = await import("node:fs");
  for (const name of ["taskpane.html", "taskpane.js", "manifest.xml", "vendor/citeproc.js", "csl/apa.csl", "icon-80.png"]) {
    const response = { status: 0, headers: {}, body: null };
    const incoming = Object.assign(Readable.from([]), { method: "GET", url: `/${name}`, headers: { host: "localhost:23121" } });
    await new WordServer(plugin()).handleRequest(incoming, {
      writeHead: (status, headers) => Object.assign(response, { status, headers }),
      end: (body) => {
        response.body = body;
      }
    });
    assert.equal(response.status, 200, name);
    assert.ok(Buffer.compare(response.body, fs.readFileSync(`integrations/word/${name}`)) === 0, name);
  }
});

test("only requests addressed to localhost are answered", async () => {
  assert.equal((await request("GET", "/api/ping", { headers: { host: "127.0.0.1:23121" } })).status, 200);
  assert.equal((await request("GET", "/api/ping", { headers: { host: "LOCALHOST:23121" } })).status, 200);
  assert.equal((await request("GET", "/api/ping", { headers: { host: "evil.example:23121" } })).status, 421, "DNS rebinding");
  assert.equal((await request("GET", "/api/ping", { headers: {} })).status, 421);
});
