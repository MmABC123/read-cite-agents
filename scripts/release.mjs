// npm run release -- 2.0.1
// Checks every commit for personal data, sets the version in manifest.json and versions.json, runs the tests and the build, commits,
// makes the tag, and only after you confirm pushes main and the tag to GitHub. The tag starts the
// release workflow (.github/workflows/release.yml), which makes a draft release to publish by hand.
// Giving the current version (the first release) tags it without a version commit.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const run = (command, args, options = {}) => execFileSync(command, args, { encoding: "utf8", stdio: options.quiet ? "pipe" : "inherit" });
const git = (...args) => run("git", args, { quiet: true }).trim();
const fail = (message) => {
  console.error(`release: ${message}`);
  process.exit(1);
};
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const parts = (version) => version.split(".").map(Number);
const newer = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let index = 0; index < 3; index += 1) if (x[index] !== y[index]) return x[index] > y[index];
  return false;
};

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version || "")) fail("give the version as x.y.z, e.g. npm run release -- 2.0.1");
if (git("branch", "--show-current") !== "main") fail("release from the main branch");
if (git("status", "--porcelain")) fail("commit or stash your changes first");
if (git("tag", "--list", version)) fail(`the tag ${version} already exists`);

const manifest = readJson("manifest.json");
const current = manifest.version;
if (version !== current && !newer(version, current)) fail(`${version} is not newer than ${current}`);

// Nothing personal in any commit that would go public (scripts/privacy-check.mjs).
run("node", ["scripts/privacy-check.mjs", "--all"]);
run("npm", ["test"]);
run("npm", ["run", "build"]);

if (version !== current) {
  manifest.version = version;
  writeJson("manifest.json", manifest);
  const versions = readJson("versions.json");
  versions[version] = manifest.minAppVersion;
  writeJson("versions.json", versions);
  git("add", "manifest.json", "versions.json");
  git("commit", "-m", `Release ${version}`);
}
git("tag", "-a", version, "-m", version);
console.log(`\nTagged ${version}${version === current ? "" : ` (from ${current})`}.`);

const answer = (await createInterface({ input: process.stdin, output: process.stdout }).question(`Push main and the tag ${version} to GitHub? This starts the release build. [y/N] `)).trim().toLowerCase();
if (answer !== "y" && answer !== "yes") {
  console.log(`Not pushed. To push later: git push origin main ${version}\nTo undo: git tag -d ${version}${version === current ? "" : " && git reset --hard HEAD~1"}`);
  process.exit(0);
}
run("git", ["push", "origin", "main", version]);
console.log(`\nPushed. When the workflow finishes, publish the draft release ${version} on GitHub (Releases).`);
