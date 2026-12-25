import { Notice } from "obsidian";
import { normalizeTitle } from "./entries.js";
import { fetchDoiRecord } from "./lookup.js";

// Keeps journal articles in step with the issue they are in, in the background. An article online
// before its issue has no volume or pages yet, and its year is not the one citations use; a file
// from another reference manager may carry that year too. Two moments, both with doi.org's record:
//   after an import from a file      each imported article with a DOI, once
//   when the library opens           the articles still without a volume and issue, once a month
//
// Only what is certain changes (issueChanges): empty fields are filled, and the year only when it is
// exactly the record's online-first year. The citekey never changes. Everything else about a
// reference is the user's, in Edit.

const DAY = 24 * 60 * 60 * 1000;
const RECHECK_DAYS = 30;
// Requests one after another, so a large import doesn't run into doi.org's limit.
const PAUSE = 1000;
const SAVE_EVERY = 20;
const FILLED = ["volume", "issue", "pages"];

const text = (value) => String(value ?? "").trim();

// saved: a reference's frontmatter; found: fetchDoiRecord's { data, firstYear }.
// → the fields to change, {} when there is nothing certain to change.
export function issueChanges(saved, { data, firstYear = null }) {
  if (saved.type !== "article-journal" || data.type !== "article-journal") return {};
  // A DOI typed or exported wrong names another work.
  const [own, record] = [normalizeTitle(saved.title), normalizeTitle(data.title)];
  if (!own || !record || !(own.includes(record) || record.includes(own))) return {};
  // Another volume or issue than the record's: the user's version stays as it is.
  if (["volume", "issue"].some((field) => text(saved[field]) && text(data[field]) && text(saved[field]) !== text(data[field]))) return {};
  const changes = {};
  for (const field of FILLED) if (!text(saved[field]) && text(data[field])) changes[field] = text(data[field]);
  if (firstYear && data.year && data.year !== firstYear && Number(saved.year) === firstYear) changes.year = data.year;
  return changes;
}

const withoutIssue = (entry) => !text(entry.volume) && !text(entry.issue);

// The entries to look up now. checks: citekey → when it was last looked up, 0 for just imported.
export function dueEntries(entries, checks, now = Date.now()) {
  return entries.filter((entry) => {
    if (entry.type !== "article-journal" || !entry.doi) return false;
    const last = checks[entry.citekey];
    return last === 0 || (withoutIssue(entry) && now - (last || 0) >= RECHECK_DAYS * DAY);
  });
}

// What the user is told: only about years, since citations of these references change with them.
export function yearNotice(years) {
  if (years.length === 0) return "";
  if (years.length === 1) return `Updated 1 reference: now in an issue (${years[0].from} → ${years[0].to}).`;
  return `Updated the year of ${years.length} references to their issue's.`;
}

export class IssueChecker {
  constructor(plugin, { fetchRecord = fetchDoiRecord, pause = PAUSE, notify = (message) => new Notice(message, 8000) } = {}) {
    this.plugin = plugin;
    this.fetchRecord = fetchRecord;
    this.pause = pause;
    this.notify = notify;
    this.running = false;
    this.stopped = false;
  }

  stop() {
    this.stopped = true;
  }

  // References just imported from a file: looked up once, also when Obsidian closes before that.
  async imported(files) {
    const checks = { ...this.plugin.settings.issueChecks };
    for (const file of files) checks[file.basename] = 0;
    this.plugin.settings.issueChecks = checks;
    await this.plugin.saveSettings();
    this.schedule();
  }

  // Shortly after, when Obsidian has read the new or changed notes.
  schedule(delay = 5000) {
    window.setTimeout(() => void this.run().catch((error) => console.error("Read Cite + Agents: the check for issues failed.", error)), delay);
  }

  async run() {
    if (this.running || this.stopped) return;
    this.running = true;
    const years = [];
    const { plugin } = this;
    try {
      const seen = new Set();
      let unsaved = 0;
      for (;;) {
        // Read afresh each time: an import can add more while this runs.
        const entry = dueEntries(plugin.references.entries(), plugin.settings.issueChecks).find((item) => !seen.has(item.citekey));
        if (!entry || this.stopped) break;
        if (seen.size > 0) await new Promise((resolve) => window.setTimeout(resolve, this.pause));
        if (this.stopped) break;
        seen.add(entry.citekey);
        const found = await this.fetchRecord(entry.doi).catch(() => ({ ok: false, retry: true }));
        // Offline, or too many requests: the rest waits for the next time.
        if (found.retry) break;
        if (found.ok) {
          const changes = await plugin.references.changeFields(entry.file, (saved) => issueChanges(saved, found));
          if (changes.year) years.push({ from: found.firstYear, to: changes.year });
        }
        plugin.settings.issueChecks = { ...plugin.settings.issueChecks, [entry.citekey]: Date.now() };
        unsaved += 1;
        if (unsaved % SAVE_EVERY === 0) await plugin.saveSettings();
      }
      if (unsaved > 0) {
        this.forgetSettled();
        await plugin.saveSettings();
      }
    } finally {
      this.running = false;
      const message = yearNotice(years);
      if (message) this.notify(message);
    }
  }

  // Only the articles still without an issue, and those not looked up yet, are kept in the settings.
  forgetSettled() {
    const entries = new Map(this.plugin.references.entries().map((entry) => [entry.citekey, entry]));
    this.plugin.settings.issueChecks = Object.fromEntries(Object.entries(this.plugin.settings.issueChecks)
      .filter(([citekey, last]) => entries.has(citekey) && (last === 0 || withoutIssue(entries.get(citekey)))));
  }
}
