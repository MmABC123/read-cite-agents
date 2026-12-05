// Keeps the developer's personal data out of this public repository.
//
//   node scripts/privacy-check.mjs --staged   what is about to be committed (the pre-commit hook)
//   node scripts/privacy-check.mjs --push     the commits about to be pushed (the pre-push hook)
//   node scripts/privacy-check.mjs --all      every commit and its message (npm run release)
//   node scripts/privacy-check.mjs --tree     every file git would commit now (npm run privacy)
//
// It looks for three things:
// - files that hold your own data: data.json (settings), history/ (AI conversations), keys, .env;
// - secrets: API keys, tokens, private keys;
// - your own words: the terms in a private config kept OUTSIDE the repository
//   (~/.config/rca/privacy.json, or $RCA_PRIVACY_CONFIG), plus what it finds in your vault: the
//   references you wrote (an author matches one of your names) give their citekeys, titles, DOIs
//   and co-authors. Your home folder and user name are added too.
//
// The config, never committed:
//   {
//     "names": ["Doe, Jane", "Jane Doe"],        how you appear in a reference's authors
//     "terms": ["jdoe", "jane@example.com"],     anything else that must never be published
//     "vault": "/path/to/vault"                  optional; default: the vault this plugin is in
//   }
// The hooks are on after `npm run hooks` (git config core.hooksPath .githooks).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = process.env.RCA_PRIVACY_CONFIG || path.join(os.homedir(), ".config", "rca", "privacy.json");
const ITEMS = path.join("ReadCiteAgents", "References", "Items");

const FORBIDDEN_FILES = [
  [/(^|\/)data\.json$/, "plugin settings"],
  [/(^|\/)history\//, "AI conversations"],
  [/(^|\/)\.env(\.|$)/, "environment file"],
  [/\.(pem|key|p12|pfx)$/i, "key or certificate"]
];
const SECRETS = [
  ["OpenAI key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/]
];

const git = (args, input) => execFileSync("git", args, { cwd: repo, input, maxBuffer: 1 << 30 });
const gitText = (args, input) => git(args, input).toString("utf8");
const fail = (message) => {
  console.error(`privacy-check: ${message}`);
  process.exit(2);
};
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const normalize = (text) => String(text).toLowerCase().replace(/\s+/g, " ");
const isCjk = (text) => /[㐀-鿿]/.test(text);

// --- what to look for ------------------------------------------------------------------------------

function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return null;
  try {
    return YAML.parse(match[1]);
  } catch {
    return null;
  }
}

// "Family, Given" as it may be written: as is, "Given Family", and run together for Chinese names.
function nameForms(name) {
  const [family, given] = String(name).split(",").map((part) => part.trim());
  if (!given) return [family];
  return isCjk(name) ? [`${family}, ${given}`, `${family}${given}`] : [`${family}, ${given}`, `${given} ${family}`];
}

export function personalTerms(config, vault) {
  // [label, matcher]; a matcher is a lower-case substring or a RegExp.
  const terms = new Map();
  const add = (label, value, { word = false } = {}) => {
    const text = String(value || "").trim();
    if (!text || (!isCjk(text) && text.length < 4)) return;
    const key = normalize(text);
    if (!terms.has(key)) terms.set(key, [label, word ? new RegExp(`(?<![\\w-])${escape(key)}(?![\\w-])`) : key]);
  };
  for (const term of config.terms || []) add("private term", term);
  for (const name of config.names || []) for (const form of nameForms(name)) add("your name", form);
  add("home folder", os.homedir());
  add("user name", os.userInfo().username, { word: true });

  const names = new Set((config.names || []).flatMap(nameForms).map(normalize));
  const items = path.join(vault, ITEMS);
  if (!existsSync(items)) fail(`no reference notes at ${items}; set "vault" in ${CONFIG}`);
  let own = 0;
  for (const file of readdirSync(items).filter((name) => name.endsWith(".md"))) {
    const data = frontmatter(readFileSync(path.join(items, file), "utf8"));
    const authors = (data?.authors || []).map(String);
    if (!authors.some((author) => nameForms(author).some((form) => names.has(normalize(form))))) continue;
    own += 1;
    const citekey = data.citekey || file.slice(0, -3);
    add(`your paper ${citekey}`, citekey, { word: true });
    // The first 40 characters of the title: enough to be unique, and survives a changed ending.
    if (data.title && String(data.title).length >= 12) add(`title of ${citekey}`, String(data.title).slice(0, 40));
    if (data.doi) add(`DOI of ${citekey}`, data.doi);
    for (const author of authors) {
      if (nameForms(author).some((form) => names.has(normalize(form)))) continue;
      for (const form of nameForms(author)) add(`co-author on ${citekey}`, form);
    }
  }
  return { terms: [...terms.values()], own };
}

// --- checking --------------------------------------------------------------------------------------

export function findIn(text, terms) {
  const found = [];
  for (const [label, pattern] of SECRETS) if (pattern.test(text)) found.push(label);
  const lower = normalize(text);
  for (const [label, matcher] of terms) {
    if (typeof matcher === "string" ? lower.includes(matcher) : matcher.test(lower)) found.push(label);
  }
  return found;
}

const isBinary = (buffer) => buffer.subarray(0, 8000).includes(0);

// Reads many objects at once: [{ spec, buffer }]; a spec is "<sha>" or ":<path>" (the index).
function readObjects(specs) {
  if (!specs.length) return [];
  const out = git(["cat-file", "--batch"], `${specs.join("\n")}\n`);
  const objects = [];
  let offset = 0;
  for (const spec of specs) {
    const end = out.indexOf(10, offset);
    const header = out.subarray(offset, end).toString();
    offset = end + 1;
    if (header.endsWith(" missing")) continue;
    const size = Number(header.split(" ")[2]);
    objects.push({ spec, buffer: out.subarray(offset, offset + size) });
    offset += size + 1;
  }
  return objects;
}

const problems = [];
const report = (where, what) => problems.push(`${where}: ${what}`);

function checkPaths(paths, where = (file) => file) {
  for (const file of paths) {
    for (const [pattern, label] of FORBIDDEN_FILES) if (pattern.test(file)) report(where(file), `must not be committed (${label})`);
  }
}

function checkBuffer(where, buffer, terms) {
  if (isBinary(buffer)) return;
  for (const label of findIn(buffer.toString("utf8"), terms)) report(where, label);
}

// [blob sha, path] of the files a commit adds or changes. diff-tree -z writes ":<meta>\0<path>\0" per
// file, the new blob's sha being the meta's fourth field.
function changedFiles(commit) {
  const fields = gitText(["diff-tree", "-r", "-z", "--root", "--no-commit-id", "--diff-filter=ACMR", commit]).split("\0");
  const files = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    if (fields[index].startsWith(":")) files.push([fields[index].split(" ")[3], fields[index + 1]]);
  }
  return files;
}

// The commits' changed files and messages. With `whole`, every file each commit holds.
function checkCommits(commits, terms, { whole = false } = {}) {
  const blobs = new Map();
  for (const commit of commits) {
    const message = gitText(["log", "-1", "--format=%B", commit]);
    for (const label of findIn(message, terms)) report(`message of ${commit.slice(0, 7)}`, label);
    const listing = whole
      ? gitText(["ls-tree", "-r", "-z", commit]).split("\0").filter(Boolean).map((line) => {
        const [meta, file] = line.split("\t");
        return [meta.split(" ")[2], file];
      })
      : changedFiles(commit);
    checkPaths(listing.map(([, file]) => file), (file) => `${file} (${commit.slice(0, 7)})`);
    for (const [sha, file] of listing) if (!blobs.has(sha)) blobs.set(sha, `${file} (${commit.slice(0, 7)})`);
  }
  for (const { spec, buffer } of readObjects([...blobs.keys()])) checkBuffer(blobs.get(spec), buffer, terms);
}

async function stdinText() {
  if (process.stdin.isTTY) return "";
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

// --- main ------------------------------------------------------------------------------------------

async function main() {
  const mode = process.argv[2];
  if (!["--staged", "--push", "--all", "--tree"].includes(mode)) fail("give --staged, --push, --all or --tree");
  if (!existsSync(CONFIG)) fail(`no private config at ${CONFIG}. Create it (see the top of scripts/privacy-check.mjs); without it your own words can't be checked.`);
  let config;
  try {
    config = JSON.parse(readFileSync(CONFIG, "utf8"));
  } catch (error) {
    fail(`can't read ${CONFIG}: ${error.message}`);
  }
  if (!config.names?.length) fail(`${CONFIG} has no "names"`);
  const vault = config.vault || path.resolve(repo, "../../..");
  const { terms, own } = personalTerms(config, vault);

  if (mode === "--staged") {
    const files = gitText(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"]).split("\0").filter(Boolean);
    checkPaths(files);
    for (const { spec, buffer } of readObjects(files.map((file) => `:${file}`))) checkBuffer(spec.slice(1), buffer, terms);
  } else if (mode === "--tree") {
    const files = gitText(["ls-files", "-co", "--exclude-standard", "-z"]).split("\0").filter(Boolean);
    checkPaths(files);
    for (const file of files) {
      const full = path.join(repo, file);
      if (existsSync(full)) checkBuffer(file, readFileSync(full), terms);
    }
  } else if (mode === "--all") {
    checkCommits(gitText(["rev-list", "--all"]).split("\n").filter(Boolean), terms, { whole: true });
  } else {
    // pre-push gives "<local ref> <local sha> <remote ref> <remote sha>" per line.
    const zero = /^0+$/;
    const commits = new Set();
    for (const line of (await stdinText()).split("\n").filter(Boolean)) {
      const [, local, , remote] = line.split(" ");
      if (zero.test(local)) continue;
      const range = zero.test(remote) ? [local, "--not", "--remotes"] : [`${remote}..${local}`];
      for (const commit of gitText(["rev-list", ...range]).split("\n").filter(Boolean)) commits.add(commit);
    }
    checkCommits([...commits], terms);
  }

  if (problems.length) {
    console.error(`privacy-check: personal data found (${mode.slice(2)}):`);
    for (const problem of [...new Set(problems)].slice(0, 50)) console.error(`  ${problem}`);
    console.error("Remove it (use made-up data in tests and examples), then try again.");
    process.exit(1);
  }
  console.log(`privacy-check: clean (${mode.slice(2)}; ${terms.length} terms, ${own} of your papers).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
