// Sample data: the citekeys here are made up (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Notice } from "obsidian";
import { PROFILE_CONCURRENCY, SearchProfiles } from "../src/literature/searchProfiles.js";

// A SearchProfiles whose make() waits until the test settles it, with no notice drawn.
function queue(citekeys) {
  const entries = citekeys.map((citekey) => ({ citekey, fulltext: { path: `${citekey}.md` } }));
  const plugin = {
    isEnabled: () => true,
    references: { entryByCitekey: (key) => entries.find((entry) => entry.citekey === key) },
    app: { workspace: { trigger: () => {} } }
  };
  const profiles = new SearchProfiles(plugin);
  profiles.say = () => {};
  const pending = new Map();
  let most = 0;
  profiles.make = (entry, signal) => new Promise((resolve, reject) => {
    most = Math.max(most, profiles.current.size);
    pending.set(entry.citekey, { resolve, reject });
    signal.addEventListener("abort", () => reject(Object.assign(new Error("stopped"), { name: "AbortError" })));
  });
  const settle = async (citekey, error) => {
    const { resolve, reject } = pending.get(citekey);
    pending.delete(citekey);
    if (error) reject(error);
    else resolve();
    await new Promise((done) => setImmediate(done));
  };
  return { profiles, entries, pending, settle, most: () => most };
}

test("profiles are made a few at a time, and the queue moves on as each one ends", async () => {
  Notice.messages.length = 0;
  const { profiles, entries, pending, settle, most } = queue(["a", "b", "c", "d", "e"]);
  profiles.enqueue(entries);
  assert.equal(PROFILE_CONCURRENCY, 3);
  assert.deepEqual([...pending.keys()], ["a", "b", "c"]);
  assert.deepEqual(["a", "d"].map((key) => profiles.statusOf(key)), ["making", "queued"]);

  profiles.enqueue([entries[0], entries[3]]);
  assert.deepEqual(profiles.queue, ["d", "e"], "a reference already queued or being made is not queued again");

  await settle("b");
  assert.deepEqual([...pending.keys()], ["a", "c", "d"], "the next one starts when one ends");
  await settle("a", new Error("the AI returned no profile"));
  assert.equal(profiles.statusOf("a"), "failed");
  await settle("c");
  await settle("d");
  await settle("e");
  assert.equal(most(), 3, "never more than three at once");
  assert.equal(profiles.current.size, 0);
  assert.equal(profiles.batch, null);
  assert.match(Notice.messages.at(-1), /^Read Cite \+ Agents: 4 AI search profiles made; 1 failed:\na: the AI returned no profile$/);
});

test("Stop empties the queue and stops the profiles being made, which don't count as failed", async () => {
  Notice.messages.length = 0;
  const { profiles, entries, pending } = queue(["a", "b", "c", "d"]);
  profiles.enqueue(entries);
  profiles.stop();
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(profiles.queue, []);
  assert.equal(profiles.current.size, 0);
  assert.ok(entries.every((entry) => profiles.statusOf(entry.citekey) === null));
  assert.equal(pending.size, 3, "the three started were asked to stop");
  assert.equal(Notice.messages.length, 0, "nothing made, nothing failed: no closing notice");
});
