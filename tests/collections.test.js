// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CollectionStore,
  collectionPath,
  descendantIds,
  isPathWithin,
  rebaseMembership,
  validateCollectionName
} from "../src/literature/collections.js";

function fakeLibrary(items) {
  const files = items.map(([path, collections]) => ({ path, frontmatter: collections ? { title: path, collections: [...collections] } : { title: path } }));
  let json = null;
  const app = {
    vault: {
      adapter: {
        read: async () => {
          if (json === null) throw new Error("missing");
          return json;
        },
        write: async (_path, data) => {
          json = data;
        }
      }
    },
    metadataCache: { getFileCache: (file) => ({ frontmatter: file.frontmatter }) },
    fileManager: { processFrontMatter: async (file, mutate) => mutate(file.frontmatter) }
  };
  const store = new CollectionStore(app, () => files);
  return { files, store, saved: () => JSON.parse(json), byPath: (path) => files.find((file) => file.path === path).frontmatter };
}

test("paths are built from the tree and prefix checks respect segment boundaries", () => {
  const tree = [
    { id: "a", name: "Values", parent: null },
    { id: "b", name: "Measurement", parent: "a" }
  ];
  assert.equal(collectionPath(tree, "b"), "Values/Measurement");
  assert.ok(isPathWithin("Values/Measurement", "Values"));
  assert.ok(isPathWithin("Values", "Values"));
  assert.ok(!isPathWithin("Values2", "Values"));
  assert.deepEqual([...descendantIds(tree, "a")].sort(), ["a", "b"]);
});

test("rebaseMembership renames subtrees, drops deleted ones and de-duplicates", () => {
  assert.deepEqual(rebaseMembership(["Values", "Values/A", "Values2", "Other"], "Values", "Core"), ["Core", "Core/A", "Values2", "Other"]);
  assert.deepEqual(rebaseMembership(["Values/A", "Other"], "Values", null), ["Other"]);
  assert.deepEqual(rebaseMembership(["X/A", "Y/A"], "X", "Y"), ["Y/A"]);
});

test("collection names are validated among siblings", () => {
  const tree = [{ id: "a", name: "Values", parent: null }];
  assert.throws(() => validateCollectionName(tree, "  ", null), /empty/);
  assert.throws(() => validateCollectionName(tree, "a/b", null), /cannot contain/);
  assert.throws(() => validateCollectionName(tree, "values", null), /already exists/);
  assert.equal(validateCollectionName(tree, "values", "a"), "values");
  assert.equal(validateCollectionName(tree, "Values", null, "a"), "Values");
});

test("create, rename and move persist the tree and rewrite memberships", async () => {
  const { store, saved, byPath } = fakeLibrary([
    ["one.md", ["Values", "Values/Measurement"]],
    ["two.md", ["Values2"]],
    ["three.md", null]
  ]);
  await store.load();
  const values = await store.create("Values");
  const measurement = await store.create("Measurement", values.id);
  await store.create("Values2");
  assert.equal(saved().collections.length, 3);

  assert.equal(await store.rename(values.id, "Core values"), 1);
  assert.deepEqual(byPath("one.md").collections, ["Core values", "Core values/Measurement"]);
  assert.deepEqual(byPath("two.md").collections, ["Values2"]);

  await assert.rejects(store.move(values.id, measurement.id), /into itself/);
  const methods = await store.create("Methods");
  assert.equal(await store.move(measurement.id, methods.id), 1);
  assert.deepEqual(byPath("one.md").collections, ["Core values", "Methods/Measurement"]);
  assert.equal(store.pathOf(measurement.id), "Methods/Measurement");
});

test("removing a collection removes its subtree but never the references", async () => {
  const { store, byPath } = fakeLibrary([
    ["one.md", ["Values/Measurement"]],
    ["two.md", ["Values", "Other"]]
  ]);
  await store.load();
  await store.reconcile(["Values/Measurement", "Other"]);
  const values = store.byPath("Values");
  assert.equal(await store.remove(values.id), 2);
  assert.equal(byPath("one.md").collections, undefined);
  assert.deepEqual(byPath("two.md").collections, ["Other"]);
  assert.deepEqual(store.collections.map((collection) => store.pathOf(collection.id)), ["Other"]);
});

test("reconcile creates missing chains once; add and remove count only real changes", async () => {
  const { files, store, byPath } = fakeLibrary([["one.md", null], ["two.md", ["A"]]]);
  await store.load();
  assert.equal(await store.reconcile(["A/B/C", "A"]), true);
  assert.equal(await store.reconcile(["A/B/C"]), false);
  assert.equal(store.collections.length, 3);
  assert.equal(await store.addItems(files, "A/B"), 2);
  assert.equal(await store.addItems(files, "A/B"), 0);
  assert.deepEqual(byPath("two.md").collections, ["A", "A/B"]);
  assert.equal(await store.removeItems(files, "A/B"), 2);
  assert.equal(byPath("one.md").collections, undefined);
});

test("the collection picker offers to create what was typed when it isn't a collection", async () => {
  const { collectionChoices, splitCollectionPath } = await import("../src/literature/referenceActions.js");
  const paths = ["Stability", "Values", "Values/Change"];
  const contains = (query) => (path) => path.toLowerCase().includes(query.toLowerCase());
  assert.deepEqual(collectionChoices(paths, "", contains("")), [{ path: "Stability" }, { path: "Values" }, { path: "Values/Change" }, { create: "" }]);
  assert.deepEqual(collectionChoices(paths, "val", contains("val")), [{ create: "val" }, { path: "Values" }, { path: "Values/Change" }]);
  assert.deepEqual(collectionChoices(paths, "values", contains("values")), [{ path: "Values" }, { path: "Values/Change" }]);
  assert.deepEqual(collectionChoices(paths, " Values / Wellbeing ", contains("wellbeing")), [{ create: "Values/Wellbeing" }]);
  assert.deepEqual(splitCollectionPath("/Values/ Sub /Name/"), { parent: "Values/Sub", name: "Name" });
  assert.deepEqual(splitCollectionPath("Name"), { parent: "", name: "Name" });
});
