import { COLLECTIONS_PATH } from "../constants.js";

// Zotero-style collections that never move files.
//
// The tree (names, nesting, order, and empty collections) lives in References/collections.json.
// Membership lives in each item's frontmatter as readable paths ("Values/Measurement") so
// Bases, search and plain reading all see it. Renaming or moving a collection therefore
// rewrites the paths in every affected item.

export const COLLECTION_SEPARATOR = "/";

export function collectionPath(collections, id) {
  const byId = new Map(collections.map((collection) => [collection.id, collection]));
  const names = [];
  const seen = new Set();
  for (let current = byId.get(id); current && !seen.has(current.id); current = byId.get(current.parent)) {
    seen.add(current.id);
    names.unshift(current.name);
  }
  return names.join(COLLECTION_SEPARATOR);
}

export function findCollectionByPath(collections, targetPath) {
  return collections.find((collection) => collectionPath(collections, collection.id) === targetPath) || null;
}

export function childCollections(collections, parentId) {
  return collections
    .filter((collection) => (collection.parent || null) === (parentId || null))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
}

export function descendantIds(collections, id) {
  const result = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const collection of collections) {
      if (collection.parent && result.has(collection.parent) && !result.has(collection.id)) {
        result.add(collection.id);
        grew = true;
      }
    }
  }
  return result;
}

// Is `path` the collection at `base` or anywhere below it?
export function isPathWithin(path, base) {
  return path === base || path.startsWith(`${base}${COLLECTION_SEPARATOR}`);
}

// Rewrites an item's membership list after `oldBase` was renamed or moved to `newBase`
// (or deleted, when newBase is null). Keeps order and drops duplicates.
export function rebaseMembership(paths, oldBase, newBase) {
  const result = [];
  for (const path of paths) {
    let next = path;
    if (isPathWithin(path, oldBase)) {
      next = newBase === null ? null : `${newBase}${path.slice(oldBase.length)}`;
    }
    if (next !== null && !result.includes(next)) result.push(next);
  }
  return result;
}

export function validateCollectionName(collections, name, parentId, ignoreId = null) {
  const trimmed = String(name || "").trim();
  if (!trimmed) throw new Error("Collection name cannot be empty.");
  if (trimmed.includes(COLLECTION_SEPARATOR)) throw new Error(`Collection names cannot contain "${COLLECTION_SEPARATOR}".`);
  if (trimmed.length > 100) throw new Error("Collection name is too long.");
  const clash = childCollections(collections, parentId)
    .some((collection) => collection.id !== ignoreId && collection.name.toLowerCase() === trimmed.toLowerCase());
  if (clash) throw new Error(`A collection named "${trimmed}" already exists here.`);
  return trimmed;
}

export function membershipOf(frontmatter) {
  const value = frontmatter?.collections;
  return (Array.isArray(value) ? value : value ? [value] : []).map(String).filter(Boolean);
}

export class CollectionStore {
  // listItemFiles() returns the reference item files whose frontmatter may hold memberships.
  constructor(app, listItemFiles) {
    this.app = app;
    this.listItemFiles = listItemFiles;
    this.collections = [];
  }

  async load() {
    try {
      const data = JSON.parse(await this.app.vault.adapter.read(COLLECTIONS_PATH));
      this.collections = Array.isArray(data.collections) ? data.collections : [];
    } catch {
      this.collections = [];
    }
    return this;
  }

  async save() {
    const data = { version: 1, collections: this.collections };
    await this.app.vault.adapter.write(COLLECTIONS_PATH, `${JSON.stringify(data, null, 2)}\n`);
  }

  // A collection by its path or, failing that, its name (any case), or null.
  find(wanted) {
    const name = String(wanted || "").trim().toLowerCase();
    if (!name) return null;
    const { collections } = this;
    return collections.find((candidate) => this.pathOf(candidate.id).toLowerCase() === name)
      || collections.find((candidate) => candidate.name.toLowerCase() === name)
      || null;
  }

  pathOf(id) {
    return collectionPath(this.collections, id);
  }

  byPath(path) {
    return findCollectionByPath(this.collections, path);
  }

  children(parentId = null) {
    return childCollections(this.collections, parentId);
  }

  async create(name, parentId = null) {
    const validName = validateCollectionName(this.collections, name, parentId);
    const siblings = this.children(parentId);
    const collection = {
      id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: validName,
      parent: parentId || null,
      order: siblings.length ? Math.max(...siblings.map((sibling) => sibling.order ?? 0)) + 1 : 0
    };
    this.collections.push(collection);
    await this.save();
    return collection;
  }

  async rename(id, name) {
    const collection = this.collections.find((candidate) => candidate.id === id);
    if (!collection) throw new Error("Collection not found.");
    const oldPath = this.pathOf(id);
    collection.name = validateCollectionName(this.collections, name, collection.parent, id);
    await this.save();
    return this.rewriteMembership(oldPath, this.pathOf(id));
  }

  // Moves a collection under newParentId (null = top level), carrying its subtree along.
  async move(id, newParentId) {
    const collection = this.collections.find((candidate) => candidate.id === id);
    if (!collection) throw new Error("Collection not found.");
    if ((collection.parent || null) === (newParentId || null)) return 0;
    if (newParentId && descendantIds(this.collections, id).has(newParentId)) {
      throw new Error("A collection cannot be moved into itself or one of its subcollections.");
    }
    validateCollectionName(this.collections, collection.name, newParentId, id);
    const oldPath = this.pathOf(id);
    const siblings = this.children(newParentId);
    collection.parent = newParentId || null;
    collection.order = siblings.length ? Math.max(...siblings.map((sibling) => sibling.order ?? 0)) + 1 : 0;
    await this.save();
    return this.rewriteMembership(oldPath, this.pathOf(id));
  }

  // Deletes a collection and its subcollections. Items are only taken out of them, never deleted.
  async remove(id) {
    const path = this.pathOf(id);
    const doomed = descendantIds(this.collections, id);
    this.collections = this.collections.filter((collection) => !doomed.has(collection.id));
    await this.save();
    return this.rewriteMembership(path, null);
  }

  // Creates registry entries for memberships found in items but missing from the tree
  // (hand-edited frontmatter, imports). Returns true when the tree changed.
  async reconcile(paths) {
    let changed = false;
    for (const fullPath of new Set(paths)) {
      let parentId = null;
      const names = fullPath.split(COLLECTION_SEPARATOR).map((name) => name.trim()).filter(Boolean);
      for (const name of names) {
        let existing = this.children(parentId).find((collection) => collection.name === name);
        if (!existing) {
          const siblings = this.children(parentId);
          existing = {
            id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
            name,
            parent: parentId,
            order: siblings.length ? Math.max(...siblings.map((sibling) => sibling.order ?? 0)) + 1 : 0
          };
          this.collections.push(existing);
          changed = true;
        }
        parentId = existing.id;
      }
    }
    if (changed) await this.save();
    return changed;
  }

  async addItems(files, path) {
    let count = 0;
    for (const file of files) {
      await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
        const current = membershipOf(frontmatter);
        if (current.includes(path)) return;
        frontmatter.collections = [...current, path];
        count += 1;
      });
    }
    return count;
  }

  async removeItems(files, path) {
    let count = 0;
    for (const file of files) {
      await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
        const current = membershipOf(frontmatter);
        if (!current.includes(path)) return;
        const next = current.filter((entry) => entry !== path);
        if (next.length > 0) frontmatter.collections = next;
        else delete frontmatter.collections;
        count += 1;
      });
    }
    return count;
  }

  // Returns how many items were rewritten.
  async rewriteMembership(oldPath, newPath) {
    let count = 0;
    for (const file of this.listItemFiles()) {
      const current = membershipOf(this.app.metadataCache.getFileCache(file)?.frontmatter);
      if (!current.some((path) => isPathWithin(path, oldPath))) continue;
      await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
        const next = rebaseMembership(membershipOf(frontmatter), oldPath, newPath);
        if (next.length > 0) frontmatter.collections = next;
        else delete frontmatter.collections;
      });
      count += 1;
    }
    return count;
  }
}
