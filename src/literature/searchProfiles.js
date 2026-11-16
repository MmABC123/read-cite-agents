import { Notice } from "obsidian";
import { parseStructuredOutput, runAiCli } from "../ai/cli.js";
import { providerConfig } from "../ai/providers.js";
import { applyHeadingLevels, headingLevels, headingList, markTidied, sameText, splitNote, tidyByRules } from "./tidyFulltext.js";
import { PROFILE_PREFIX, PROFILE_SCHEMA, buildProfilePrompt, profileProperties, normalizeProfile, placeProfileSection, renderProfile } from "./searchProfile.js";

// Makes AI search profiles (searchProfile.js) one reference at a time, with the AI search profile model, and writes
// them into the reference notes: profile-* properties and the "## AI search profile" section. A notice shows the
// progress with a Stop button. The same answer tidies the full text (tidyFulltext.js): the rules
// put back lost hyphens and take out page numbers, and the AI gives the headings their levels. (Citation links between references come with the full text: citationLinks.js.)
export class SearchProfiles {
  constructor(plugin) {
    this.plugin = plugin;
    this.queue = [];
    this.running = false;
    this.controller = null;
    this.current = null;
    this.failed = new Set();
  }

  // "queued", "making", "failed" or null, for the reference panel's row.
  statusOf(citekey) {
    if (this.current === citekey) return "making";
    if (this.queue.includes(citekey)) return "queued";
    return this.failed.has(citekey) ? "failed" : null;
  }

  changed() {
    this.plugin.app.workspace.trigger("rca:profiles");
  }

  // Which of these references can get a profile: those with a full text.
  withFulltext(entries) {
    return entries.filter((entry) => entry.fulltext);
  }

  enqueue(entries) {
    if (!this.plugin.isEnabled("searchProfiles")) return;
    const ready = this.withFulltext(entries);
    if (ready.length === 0) {
      new Notice("Read Cite + Agents: an AI search profile is made from the full text. Convert the PDF to Markdown first.");
      return;
    }
    for (const entry of ready) {
      if (!this.queue.includes(entry.citekey) && this.current !== entry.citekey) this.queue.push(entry.citekey);
      this.failed.delete(entry.citekey);
    }
    this.changed();
    if (!this.running) void this.run();
  }

  stop() {
    this.queue = [];
    this.controller?.abort();
    this.changed();
  }

  async run() {
    this.running = true;
    const notice = new Notice("", 0);
    const say = (text) => {
      const fragment = document.createDocumentFragment();
      fragment.append(`${text}\n`);
      const stop = document.createElement("a");
      stop.textContent = "Stop";
      stop.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.stop();
      });
      fragment.append(stop);
      notice.setMessage(fragment);
    };
    let done = 0;
    const failed = [];
    try {
      while (this.queue.length > 0) {
        const citekey = this.queue.shift();
        const entry = this.plugin.references.entryByCitekey(citekey);
        if (!entry?.fulltext) continue;
        say(`Read Cite + Agents: making the AI search profile for ${citekey}${this.queue.length ? ` (${this.queue.length} more queued)` : ""}…`);
        this.controller = new AbortController();
        this.current = citekey;
        this.changed();
        try {
          await this.make(entry, this.controller.signal);
          done += 1;
        } catch (error) {
          if (error?.name === "AbortError") break;
          console.error(`Read Cite + Agents: AI search profile for ${citekey} failed`, error);
          this.failed.add(citekey);
          failed.push(`${citekey}: ${error.message}`);
        } finally {
          this.controller = null;
          this.current = null;
          this.changed();
        }
      }
    } finally {
      this.running = false;
      this.queue = [];
      notice.hide();
    }
    if (done || failed.length) {
      new Notice(`Read Cite + Agents: ${done} AI search profile${done === 1 ? "" : "s"} made${failed.length ? `; ${failed.length} failed:\n${failed.join("\n")}` : "."}`, failed.length ? 15000 : 5000);
    }
  }

  // One reference's profile, written into its note. → the profile.
  async make(entry, signal) {
    const { app, settings } = this.plugin;
    const fulltext = await app.vault.read(entry.fulltext);
    const { head, body } = splitNote(fulltext);
    const tidy = tidyByRules(body);
    const prompt = buildProfilePrompt({ entry, fulltext: `${head}${tidy.body}`, headings: headingList(tidy.body) });
    const response = await runAiCli(prompt, settings, PROFILE_SCHEMA, app.vault.adapter.basePath, { signal, role: "profiles", maxTurns: 3 });
    const raw = response.structured_output || parseStructuredOutput(response.result);
    if (!raw || typeof raw !== "object") throw new Error("the AI returned no profile");
    const profile = normalizeProfile(raw);
    const model = providerConfig(settings, undefined, { role: "profiles" }).model;
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const properties = profileProperties(profile, { model, date });
    await app.fileManager.processFrontMatter(entry.file, (frontmatter) => {
      for (const key of Object.keys(frontmatter)) if (key.startsWith(PROFILE_PREFIX)) delete frontmatter[key];
      Object.assign(frontmatter, properties);
    });
    await app.vault.process(entry.file, (text) => placeProfileSection(text, renderProfile(profile, entry.citekey, { model, date })));
    await this.tidy(entry, fulltext, tidy, raw.headings, date);
    return profile;
  }

  // Writes the tidied full text (the rules' tidying, and the AI's heading levels when they fit), unless
  // it was converted again meanwhile or the result doesn't say the same as the full text.
  async tidy(entry, fulltext, tidy, answer, date) {
    const { head } = splitNote(fulltext);
    const body = applyHeadingLevels(tidy.body, headingLevels(headingList(tidy.body), answer)) ?? tidy.body;
    if (!sameText(tidy.kept, body)) {
      console.error(`Read Cite + Agents: tidying the full text of ${entry.citekey} would change its words; left as it was`);
      return;
    }
    await this.plugin.app.vault.process(entry.fulltext, (text) => (text === fulltext ? `${markTidied(head, date)}${body}` : text));
  }
}
