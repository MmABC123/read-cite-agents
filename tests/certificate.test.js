import { test } from "node:test";
import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import * as fs from "node:fs/promises";
import * as https from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { createLocalhostCertificate, ensureCertificate, isCertificateTrusted, trustCertificate } from "../src/word/certificate.js";

const DAY = 24 * 60 * 60 * 1000;

test("the certificate is valid only for localhost and can't sign others", () => {
  const { cert } = createLocalhostCertificate(new Date("2026-10-05T00:00:00Z"));
  const x509 = new X509Certificate(cert);
  assert.equal(x509.ca, false);
  assert.equal(x509.checkHost("localhost"), "localhost");
  assert.equal(x509.checkIP("127.0.0.1"), "127.0.0.1");
  assert.equal(x509.checkHost("example.com"), undefined);
  assert.equal(x509.subjectAltName, "DNS:localhost, IP Address:127.0.0.1");
  assert.deepEqual(x509.keyUsage, ["1.3.6.1.5.5.7.3.1"], "server authentication only");
  assert.ok(x509.verify(x509.publicKey), "self-signed");
  const days = (new Date(x509.validTo) - new Date(x509.validFrom)) / DAY;
  assert.ok(days <= 825, "macOS rejects TLS certificates valid for longer");
});

test("the certificate is kept, renewed on request and replaced once expired", async () => {
  const directory = await fs.mkdtemp(path.join(tmpdir(), "rca-cert-"));
  const now = new Date();
  const first = await ensureCertificate({ directory, now });
  assert.equal(first.created, true);
  assert.equal((await fs.stat(path.join(directory, "localhost.key"))).mode & 0o777, 0o600, "only the user can read the key");
  const again = await ensureCertificate({ directory, now });
  assert.equal(again.created, false);
  assert.equal(again.fingerprint, first.fingerprint);
  const renewed = await ensureCertificate({ directory, now, renew: true });
  assert.notEqual(renewed.fingerprint, first.fingerprint);
  const expired = await ensureCertificate({ directory, now: new Date(now.getTime() + 900 * DAY) });
  assert.equal(expired.created, true);
  assert.notEqual(expired.fingerprint, renewed.fingerprint);
  await fs.rm(directory, { recursive: true, force: true });
});

test("a TLS client that trusts the certificate connects to https://localhost", async () => {
  const { key, cert } = createLocalhostCertificate();
  const server = https.createServer({ key, cert }, (request, response) => response.end("ok"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const body = await new Promise((resolve, reject) => {
    https.get({ host: "127.0.0.1", servername: "localhost", port, ca: cert, path: "/" }, (response) => {
      let text = "";
      response.on("data", (chunk) => { text += chunk; });
      response.on("end", () => resolve(text));
    }).on("error", reject);
  });
  server.close();
  assert.equal(body, "ok");
});

test("trust is asked of the user's own store, never the system's", async () => {
  const calls = [];
  const exec = async (file, args) => {
    calls.push([file, ...args]);
    return { ok: true, output: "" };
  };
  const certificate = { certPath: "/tmp/localhost.crt", serial: "0F61" };
  await trustCertificate(certificate, { platform: "darwin", exec });
  await trustCertificate(certificate, { platform: "win32", exec });
  assert.ok(calls[0].includes("add-trusted-cert") && !calls[0].includes("-d"), "no admin store on macOS");
  assert.ok(calls[0].some((arg) => arg.endsWith("login.keychain-db")));
  assert.deepEqual(calls[1], ["certutil.exe", "-user", "-addstore", "Root", "/tmp/localhost.crt"]);
  assert.equal(await isCertificateTrusted(certificate, { platform: "linux", exec }), null);
  await assert.rejects(trustCertificate(certificate, { platform: "linux", exec }));
});
