// Sample data: the people and papers here are made up (see tests/README.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryVault } from "./memoryVault.js";
import { ReferenceLibrary } from "../src/literature/library.js";
import { IssueChecker, dueEntries, issueChanges, yearNotice } from "../src/literature/issueCheck.js";
import { fetchDoiRecord } from "../src/literature/lookup.js";

const RECORD = { type: "article-journal", title: "Daily Routines and Values", year: 2023, volume: "12", issue: "3", pages: "40-55" };
const FOUND = { ok: true, data: RECORD, firstYear: 2021 };
const SAVED = { type: "article-journal", title: "Daily routines and values", year: 2021, doi: "10.5555/a" };

test("only empty fields are filled, and only the online-first year is corrected", () => {
  assert.deepEqual(issueChanges(SAVED, FOUND), { volume: "12", issue: "3", pages: "40-55", year: 2023 });
  assert.deepEqual(issueChanges({ ...SAVED, year: 2022 }, FOUND), { volume: "12", issue: "3", pages: "40-55" }, "a year that is neither is the user's");
  assert.deepEqual(issueChanges({ ...SAVED, volume: "12", issue: "3", pages: "e40" }, FOUND), { year: 2023 }, "pages that are there stay");
  assert.deepEqual(issueChanges({ ...SAVED, volume: "11" }, FOUND), {}, "another volume: nothing is certain");
  assert.deepEqual(issueChanges({ ...SAVED, title: "Something else" }, FOUND), {}, "the DOI of another work");
  assert.deepEqual(issueChanges({ ...SAVED, type: "chapter" }, FOUND), {});
  assert.deepEqual(issueChanges(SAVED, { ok: true, data: { ...RECORD, year: 2021, volume: "", issue: "", pages: "" } }), {}, "not in an issue yet");
  assert.deepEqual(issueChanges({ ...SAVED, title: "Daily routines and values: A diary study" }, FOUND).year, 2023, "with or without its subtitle");
});

test("just imported articles are due once, those without an issue once a month", () => {
  const now = Date.parse("2026-06-30T00:00:00Z");
  const day = 24 * 60 * 60 * 1000;
  const entry = (citekey, more = {}) => ({ citekey, type: "article-journal", doi: "10.5555/x", volume: "", issue: "", ...more });
  const entries = [
    entry("never"), entry("recent"), entry("old"), entry("settled", { volume: "3" }), entry("imported", { volume: "3" }),
    entry("nodoi", { doi: "" }), entry("book", { type: "book" })
  ];
  assert.deepEqual(dueEntries(entries, { recent: now - 5 * day, old: now - 31 * day, imported: 0 }, now).map((item) => item.citekey), ["never", "old", "imported"]);
});

test("the notice is about years only", () => {
  assert.equal(yearNotice([]), "");
  assert.equal(yearNotice([{ from: 2025, to: 2026 }]), "Updated 1 reference: now in an issue (2025 → 2026).");
  assert.equal(yearNotice([{}, {}]), "Updated the year of 2 references to their issue's.");
});

test("doi.org's record alone, sending only the DOI", async () => {
  const urls = [];
  const request = (status, json) => async ({ url }) => {
    urls.push(url);
    return { status, json, text: "" };
  };
  const dates = (year) => ({ "date-parts": [[year, 1]] });
  const found = await fetchDoiRecord("10.5555/a", { request: request(200, { type: "journal-article", title: "X", issued: dates(2021), "published-print": dates(2023) }) });
  assert.deepEqual([found.ok, found.data.year, found.firstYear], [true, 2023, 2021]);
  assert.deepEqual(urls, ["https://doi.org/10.5555/a"]);
  assert.deepEqual(await fetchDoiRecord("10.5555/a", { request: request(404, null) }), { ok: false, retry: false });
  assert.deepEqual(await fetchDoiRecord("10.5555/a", { request: request(429, null) }), { ok: false, retry: true });
});

async function setup(items, fetchRecord) {
  const vault = memoryVault();
  const references = new ReferenceLibrary(vault.app);
  const files = [];
  for (const item of items) files.push(await references.createItem(item));
  const plugin = { references, settings: { issueChecks: {} }, saved: 0, saveSettings: async () => { plugin.saved += 1; } };
  const notices = [];
  const checker = new IssueChecker(plugin, { fetchRecord, pause: 0, notify: (message) => notices.push(message) });
  checker.schedule = () => {};
  return { plugin, checker, notices, files, text: (file) => vault.text(file.path), vault };
}

test("an imported article gets its issue, in its note too, and keeps its citekey and notes", async () => {
  const asked = [];
  const { plugin, checker, notices, files, text, vault } = await setup([{ ...SAVED, authors: ["Doe, Jane"], volume: "12" }], async (doi) => {
    asked.push(doi);
    return FOUND;
  });
  await vault.app.vault.process(files[0], (note) => note.replace("\n## Abstract", "\nA line of my own.\n\n## Abstract"));
  await checker.imported(files);
  assert.deepEqual(plugin.settings.issueChecks, { doe2021daily: 0 });
  await checker.run();
  const [entry] = plugin.references.entries();
  assert.deepEqual([entry.citekey, entry.year, entry.volume, entry.issue, entry.pages], ["doe2021daily", 2023, "12", "3", "40-55"]);
  assert.match(text(files[0]), /\nDoe · 2023 · 12\(3\), 40-55 · doi:10\.5555\/a\n/);
  assert.match(text(files[0]), /\nA line of my own\.\n/);
  assert.deepEqual(notices, ["Updated 1 reference: now in an issue (2021 → 2023)."]);
  assert.deepEqual(plugin.settings.issueChecks, {}, "settled: not kept in the settings");
  await checker.run();
  assert.deepEqual(asked, ["10.5555/a"], "and not asked again");
});

test("offline or refused, the rest waits; unknown DOIs and articles without an issue wait a month", async () => {
  const items = [1, 2, 3].map((number) => ({ ...SAVED, title: `Paper number ${number}`, citekey: `p${number}`, doi: `10.5555/${number}` }));
  const answers = { "10.5555/1": { ok: false, retry: false }, "10.5555/2": { ok: false, retry: true }, "10.5555/3": FOUND };
  const { plugin, checker, notices, files, text } = await setup(items, async (doi) => answers[doi]);
  const before = files.map(text);
  await checker.imported(files);
  await checker.run();
  assert.ok(plugin.settings.issueChecks.p1 > 0);
  assert.deepEqual([plugin.settings.issueChecks.p2, plugin.settings.issueChecks.p3], [0, 0]);
  assert.deepEqual(files.map(text), before, "no note is touched");
  assert.deepEqual(notices, []);
});
