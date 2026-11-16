// The Word task pane's HTTPS certificate: one self-signed certificate per machine that is valid only
// for localhost and 127.0.0.1 and can't sign other certificates. The user trusts that one certificate
// (never a CA), so a leaked key could only impersonate localhost. The key lives outside the vault so
// syncing the vault never copies it.
import { execFile } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";

// macOS refuses TLS certificates valid for more than 825 days.
const VALIDITY_DAYS = 800;
export const RENEW_WITHIN_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const COMMON_NAME = "Read Cite + Agents Word add-in (localhost)";
const KEY_FILENAME = "localhost.key";
const CERT_FILENAME = "localhost.crt";

export function certificateDirectory(platform = process.platform, home = os.homedir(), env = process.env) {
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "ReadCiteAgents");
  if (platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "ReadCiteAgents");
  return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "rca");
}

// Minimal DER encoding, enough for one X.509 certificate.
function der(tag, content) {
  const length = content.length;
  let header;
  if (length < 0x80) header = Buffer.from([tag, length]);
  else if (length < 0x100) header = Buffer.from([tag, 0x81, length]);
  else header = Buffer.from([tag, 0x82, length >> 8, length & 0xff]);
  return Buffer.concat([header, content]);
}
const sequence = (...items) => der(0x30, Buffer.concat(items));
const set = (...items) => der(0x31, Buffer.concat(items));
const octetString = (content) => der(0x04, content);
const bitString = (content) => der(0x03, Buffer.concat([Buffer.from([0]), content]));
const explicit = (number, content) => der(0xa0 + number, content);

function oid(dotted) {
  const [first, second, ...rest] = dotted.split(".").map(Number);
  const bytes = [first * 40 + second];
  for (const value of rest) {
    const chunk = [value & 0x7f];
    for (let remaining = value >> 7; remaining > 0; remaining >>= 7) chunk.unshift((remaining & 0x7f) | 0x80);
    bytes.push(...chunk);
  }
  return der(0x06, Buffer.from(bytes));
}

function time(date) {
  const iso = date.toISOString().replace(/[-:T]/g, "").slice(0, 14);
  // RFC 5280: UTCTime through 2049, GeneralizedTime from 2050.
  return date.getUTCFullYear() < 2050 ? der(0x17, Buffer.from(`${iso.slice(2)}Z`)) : der(0x18, Buffer.from(`${iso}Z`));
}

function extension(id, critical, value) {
  return sequence(oid(id), ...(critical ? [Buffer.from([0x01, 0x01, 0xff])] : []), octetString(value));
}

export function createLocalhostCertificate(now = new Date()) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = publicKey.export({ type: "spki", format: "der" });
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x01;
  const name = sequence(set(sequence(oid("2.5.4.3"), der(0x0c, Buffer.from(COMMON_NAME)))));
  const signatureAlgorithm = sequence(oid("1.2.840.10045.4.3.2"));
  const notBefore = new Date(now.getTime() - DAY);
  const notAfter = new Date(now.getTime() + VALIDITY_DAYS * DAY);
  const extensions = sequence(
    extension("2.5.29.19", true, sequence()),
    extension("2.5.29.15", true, der(0x03, Buffer.from([0x07, 0x80]))),
    extension("2.5.29.37", false, sequence(oid("1.3.6.1.5.5.7.3.1"))),
    extension("2.5.29.17", false, sequence(der(0x82, Buffer.from("localhost")), der(0x87, Buffer.from([127, 0, 0, 1])))),
    extension("2.5.29.14", false, octetString(crypto.createHash("sha1").update(spki).digest()))
  );
  const tbs = sequence(
    explicit(0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    signatureAlgorithm,
    name,
    sequence(time(notBefore), time(notAfter)),
    name,
    spki,
    explicit(3, extensions)
  );
  const certificate = sequence(tbs, signatureAlgorithm, bitString(crypto.sign("sha256", tbs, privateKey)));
  const base64 = certificate.toString("base64").replace(/.{64}/g, "$&\n").replace(/\n$/, "");
  return {
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
    cert: `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n`
  };
}

export function describeCertificate(cert, now = new Date()) {
  const x509 = new crypto.X509Certificate(cert);
  const notAfter = new Date(x509.validTo);
  return {
    notAfter,
    daysLeft: Math.floor((notAfter.getTime() - now.getTime()) / DAY),
    fingerprint: x509.fingerprint256,
    sha1: x509.fingerprint.replace(/:/g, ""),
    serial: x509.serialNumber
  };
}

// Loads the certificate, making a new one when there is none or it has expired. `renew` replaces it
// regardless (the user renewing before it expires).
export async function ensureCertificate({ directory = certificateDirectory(), now = new Date(), renew = false } = {}) {
  const keyPath = path.join(directory, KEY_FILENAME);
  const certPath = path.join(directory, CERT_FILENAME);
  if (!renew) {
    try {
      const [key, cert] = await Promise.all([fs.readFile(keyPath, "utf8"), fs.readFile(certPath, "utf8")]);
      const info = describeCertificate(cert, now);
      if (info.daysLeft >= 0 && crypto.createPublicKey(key).export({ type: "spki", format: "der" })
        .equals(new crypto.X509Certificate(cert).publicKey.export({ type: "spki", format: "der" }))) {
        return { key, cert, certPath, created: false, ...info };
      }
    } catch {
      // Missing or unreadable: make a new one.
    }
  }
  const { key, cert } = createLocalhostCertificate(now);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.writeFile(keyPath, key, { mode: 0o600 });
  await fs.chmod(keyPath, 0o600);
  await fs.writeFile(certPath, cert, { mode: 0o644 });
  return { key, cert, certPath, created: true, ...describeCertificate(cert, now) };
}

function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true }, (error, stdout, stderr) => {
      resolve({ ok: !error, output: `${stdout || ""}${stderr || ""}`.trim() });
    });
  });
}

const LOGIN_KEYCHAIN = () => path.join(os.homedir(), "Library", "Keychains", "login.keychain-db");

// true or false where Word runs (macOS, Windows); null where trust can't be checked.
export async function isCertificateTrusted(certificate, { platform = process.platform, exec = run } = {}) {
  if (platform === "darwin") {
    return (await exec("/usr/bin/security", ["verify-cert", "-q", "-L", "-p", "ssl", "-n", "localhost", "-c", certificate.certPath])).ok;
  }
  if (platform === "win32") {
    return (await exec("certutil.exe", ["-user", "-verifystore", "Root", certificate.serial])).ok;
  }
  return null;
}

// Asks the OS to trust the certificate for the current user only. The OS shows its own password or
// confirmation dialog; nothing here touches the system-wide store.
export async function trustCertificate(certificate, { platform = process.platform, exec = run } = {}) {
  let result;
  if (platform === "darwin") {
    result = await exec("/usr/bin/security", ["add-trusted-cert", "-r", "trustRoot", "-p", "ssl", "-k", LOGIN_KEYCHAIN(), certificate.certPath]);
  } else if (platform === "win32") {
    result = await exec("certutil.exe", ["-user", "-addstore", "Root", certificate.certPath]);
  } else {
    throw new Error("Trusting the certificate is only supported on macOS and Windows.");
  }
  if (!result.ok) throw new Error(result.output || "The certificate was not trusted.");
}

export async function untrustCertificate(certificate, { platform = process.platform, exec = run } = {}) {
  if (platform === "darwin") {
    await exec("/usr/bin/security", ["remove-trusted-cert", certificate.certPath]);
    await exec("/usr/bin/security", ["delete-certificate", "-Z", certificate.sha1, LOGIN_KEYCHAIN()]);
  } else if (platform === "win32") {
    await exec("certutil.exe", ["-user", "-delstore", "Root", certificate.serial]);
  }
}
