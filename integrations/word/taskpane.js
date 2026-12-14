// Read Cite + Agents: Word task pane that inserts citations from the Read Cite + Agents literature library.
//
// Each citation is a Word field "ADDIN RCA_CITE {json}" (see citations.js) whose code carries
// the cited references and a copy of their CSL data, so documents refresh without the library.
// The bibliography is a field too ("ADDIN RCA_BIBL"). Every change re-renders all of them
// with citeproc, so disambiguation (2012a / 2012b) stays consistent across the document.
//
// Like Zotero, a citation whose text was edited by hand is noticed on refresh (its text no longer
// matches the "plain" text saved in its code). The pane then walks through them one at a time,
// selecting each in the document, and asks whether to keep the edit or restore the generated text.
// Kept edits are marked "custom" and left alone until the citation is updated from the pane; "Decide
// later" leaves the rest untouched until the next refresh.
//
// References deleted from the library keep working from the data their citations carry. Refresh
// reports them, and in the Citation area they are marked, with Replace… to pick another reference
// in their place.
//
// Older documents are converted on their first refresh: content-control citations
// ("mmrag-cite:<id>" + keys in the document settings) and content-control bibliographies
// ("mmscholar-bib" / "mmrag-bib") become fields. Names starting with "mmscholar" / "MMSCHOLAR"
// come from before the rename to Read Cite + Agents, "mmrag" / "MMRAG" from before that.

const LEGACY_BIB_TAGS = ["mmscholar-bib", "mmrag-bib"];
const LEGACY_CITE_TAG = "mmrag-cite:";
const SETTINGS_LEGACY_CITATIONS = "mmragCitations";
const SETTINGS_STYLE = "rcaStyle";
// The document's copy of a style from the Styles folder in Obsidian (loadStyle).
const SETTINGS_STYLE_COPY = "rcaStyleCopy";
const SETTINGS_LEGACY_STYLES = ["mmscholarStyle", "mmragStyle"];
// How this document cites references in Chinese: "auto" (as the style's language: in English for a
// style in English), "chinese" or "english" (citations.js itemsForStyle).
const SETTINGS_CHINESE = "rcaChineseReferences";
const CHINESE_MODES = ["auto", "chinese", "english"];
const STYLES = {
  // apa: APA rules citeproc doesn't apply by itself (citations.js: spellOutLoneEtAl, narrativeAnd).
  apa: { label: "APA 7th edition", file: "csl/apa.csl", locale: "en-US", apa: true },
  gbt: { label: "GB/T 7714-2015 (author-date)", file: "csl/china-national-standard-gb-t-7714-2015-author-date.csl", locale: "zh-CN" }
};
const LOCALE_FILES = { "en-US": "csl/locales-en-US.xml", "zh-CN": "csl/locales-zh-CN.xml" };
const LOCATOR_LABELS = ["page", "chapter", "section", "paragraph", "figure", "table", "line", "volume"];
// compareLocationWith results meaning "this field's text contains the cursor".
const CONTAINS_CURSOR = new Set(["Contains", "ContainsStart", "ContainsEnd", "Equal"]);

const {
  makeFieldCode, parseFieldCode, isBibliographyCode, sameText, renderCitation, spellOutLoneEtAl, entryFromCsl, chineseStyle, itemsForStyle, lackingEnglishTitle,
  diffText, contextSnippet, fieldOoxml, bibliographyOoxml, bibliographyText, parseCiteMarker, stripDocx
} = window.RcaCite;
const RECENT_LIMIT = 5;
const MIN_QUERY = 2;
const textCache = new Map();
let searchTimer = null;
let selectionTimer = null;
let results = [];
let highlighted = -1;
// The citation being composed. `draft` is the new citation built from search results; `editing`
// is the citation containing the cursor (its field code when read, whether it was edited by hand).
// The pane shows `editing` while the cursor is in a citation and `draft` otherwise, so a half-built
// draft survives clicking into an existing citation. Both are { cites, form, entries, dirty }, where
// entries maps citekeys to { citekey, title, authors, year, container } for the chips.
let draft = emptyDraft();
let editing = null;
let expanded = null;
// Index in the citation where the next picked reference goes, after "Replace…".
let replacing = null;

Office.onReady(({ host }) => {
  if (host !== Office.HostType.Word) {
    setStatus("Open this add-in in Word.", true);
    return;
  }
  if (!Office.context.requirements.isSetSupported("WordApi", "1.5")) {
    setStatus("This version of Word is too old: citations use Word fields, which need Word 16.70 or later.", true);
    return;
  }
  showStyleName(styleLabel(currentStyleId()));
  // The style's dialog waits for a choice first; refreshing then shows its own progress.
  document.getElementById("change-style").onclick = () => void run(changeStyle);
  const searchBox = document.getElementById("search");
  searchBox.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void search(searchBox.value).catch(showError), 180);
  });
  searchBox.addEventListener("keydown", onSearchKey);
  document.getElementById("form").onchange = (event) => {
    current().form = event.target.value;
    current().dirty = true;
  };
  document.getElementById("commit").onclick = () => void run(commit, { button: "commit", busy: editing ? "Updating the citation…" : "Inserting the citation…" });
  document.getElementById("insert-bibliography").onclick = () => void run(insertBibliography, { button: "insert-bibliography", busy: "Inserting the bibliography…", done: "Bibliography inserted" });
  document.getElementById("refresh").onclick = () => void run(refreshDocument, { button: "refresh", busy: "Refreshing citations…", done: "Citations refreshed" });
  document.getElementById("convert-markers").onclick = () => void run(convertMarkers, { button: "more-toggle", busy: "Converting [@citekey] markers…" });
  document.getElementById("plain-copy").onclick = () => void run(createPlainCopy, { button: "more-toggle", busy: "Making a plain-text copy…" });
  for (const button of document.querySelectorAll("#more button")) {
    button.addEventListener("click", () => document.getElementById("more").removeAttribute("open"));
  }
  Office.context.document.addHandlerAsync(Office.EventType.DocumentSelectionChanged, () => {
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => void showCitationAtCursor().catch((error) => console.error(error)), 250);
  });
  renderComposer();
  void search("").catch(showError);
  void connect();
  void showCitationAtCursor().catch((error) => console.error(error));
});

async function connect() {
  try {
    const { vault, references } = await fetchJson("/api/ping");
    // The vault whose library this is: the one open in Obsidian that holds the port.
    setStatus(`Connected to Obsidian${vault ? ` · vault ${vault}` : ""} · ${references} references`);
  } catch {
    setStatus("Can't reach Obsidian. Existing citations still refresh from the data saved in this document, but new references can't be inserted. Check that Obsidian is open and the Read Cite + Agents plugin is enabled.", true);
  }
}

// --- composing a citation -------------------------------------------------------------------

function emptyDraft() {
  return { cites: [], form: "normal", entries: {}, dirty: false };
}

function current() {
  return editing || draft;
}

// Fewer than MIN_QUERY characters shows the references added to the library most recently.
async function search(query) {
  const text = query.trim();
  if (text.length < MIN_QUERY) {
    results = await fetchJson(`/api/recent?limit=${RECENT_LIMIT}`).catch(() => []);
    renderResults(results.length > 0 ? "Recently added to your library" : "Type at least 2 characters to search your library.", false);
    return;
  }
  showSearching();
  results = await fetchJson(`/api/search?q=${encodeURIComponent(text)}`);
  renderResults(results.length > 0 ? "" : "No matching references.", true);
}

// While the library answers: the ring at the top of the list (it appears after 0.3 s, so a quick
// answer doesn't flash it).
function showSearching() {
  const list = document.getElementById("results");
  list.querySelector(".results-caption")?.remove();
  const note = document.createElement("li");
  note.className = "results-caption";
  note.append(spinner(), "Searching your library…");
  list.prepend(note);
}

// Enter adds the highlighted entry. With an empty search box and references already picked, Enter
// inserts instead, so nothing starts highlighted then (the arrow keys can still pick one).
function renderResults(caption, isSearch) {
  const cited = new Set(current().cites.map(({ key }) => key));
  highlighted = isSearch || current().cites.length === 0 ? results.findIndex((entry) => !cited.has(entry.citekey)) : -1;
  const list = document.getElementById("results");
  list.replaceChildren();
  if (caption) {
    const note = document.createElement("li");
    note.className = "results-caption";
    note.textContent = caption;
    list.append(note);
  }
  results.forEach((entry, index) => {
    const added = cited.has(entry.citekey);
    const item = document.createElement("li");
    item.className = "result";
    item.classList.toggle("is-added", added);
    item.classList.toggle("is-highlighted", index === highlighted);
    const title = document.createElement("div");
    title.className = "result-title";
    title.textContent = entry.title || entry.citekey;
    const meta = document.createElement("div");
    meta.className = "result-meta";
    meta.textContent = [entry.authors, entry.year, entry.container, added ? "added" : ""].filter(Boolean).join(" · ");
    item.append(title, meta);
    if (!added) item.onclick = () => addEntry(entry);
    list.append(item);
  });
}

function onSearchKey(event) {
  const box = event.target;
  const selectable = results.map((entry, index) => ({ entry, index })).filter(({ entry }) => !current().cites.some(({ key }) => key === entry.citekey));
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (selectable.length === 0) return;
    const position = selectable.findIndex(({ index }) => index === highlighted);
    // Up from the first entry clears the highlight, so Enter inserts again.
    const next = event.key === "ArrowDown" ? Math.min(position + 1, selectable.length - 1) : position - 1;
    highlighted = next >= 0 ? selectable[next].index : -1;
    document.querySelectorAll("#results .result").forEach((item, index) => item.classList.toggle("is-highlighted", index === highlighted));
  } else if (event.key === "Enter") {
    event.preventDefault();
    if (highlighted >= 0) addEntry(results[highlighted]);
    else if (!box.value.trim() && current().cites.length > 0) void run(commit);
  } else if (event.key === "Escape") {
    box.value = "";
    void search("").catch(showError);
  } else if (event.key === "Backspace" && !box.value && current().cites.length > 0) {
    removeCite(current().cites.length - 1);
  }
}

function addEntry(entry) {
  const target = current();
  if (target.cites.some(({ key }) => key === entry.citekey)) return;
  if (replacing !== null && replacing <= target.cites.length) target.cites.splice(replacing, 0, { key: entry.citekey });
  else target.cites.push({ key: entry.citekey });
  replacing = null;
  target.entries[entry.citekey] = entry;
  target.dirty = true;
  const box = document.getElementById("search");
  box.value = "";
  box.focus();
  renderComposer();
  void search("").catch(showError);
}

function removeCite(index) {
  const target = current();
  const [removed] = target.cites.splice(index, 1);
  if (removed && expanded === removed.key) expanded = null;
  target.dirty = true;
  renderComposer();
  void search(document.getElementById("search").value).catch(showError);
}

function renderComposer() {
  const target = current();
  const isEditing = Boolean(editing);
  document.getElementById("mode").textContent = isEditing ? "Editing citation at cursor" : "New citation";
  document.getElementById("mode").classList.toggle("is-editing", isEditing);
  document.getElementById("edited").hidden = !(isEditing && editing.edited);
  document.getElementById("form").value = target.form;
  const chips = document.getElementById("chips");
  chips.replaceChildren();
  target.cites.forEach((cite, index) => {
    const chip = document.createElement("span");
    chip.className = "chip";
    chip.classList.toggle("is-open", expanded === cite.key);
    const orphan = isOrphan(target, cite.key);
    chip.classList.toggle("is-orphan", orphan);
    const label = document.createElement("button");
    label.type = "button";
    label.className = "chip-label";
    label.title = orphan ? "Not in your library: this citation uses the data saved in the document. Click for options." : "Page, prefix and suffix";
    label.textContent = chipLabel(target, cite);
    label.onclick = () => {
      expanded = expanded === cite.key ? null : cite.key;
      renderComposer();
    };
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "chip-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Remove from this citation");
    remove.onclick = () => removeCite(index);
    chip.append(label, remove);
    chips.append(chip);
  });
  if (target.cites.length === 0) {
    const empty = document.createElement("span");
    empty.className = "chips-empty";
    empty.textContent = isEditing ? "No references left: Update deletes this citation." : "Search below and pick references to cite here.";
    chips.append(empty);
  }
  renderCiteDetails(target);
  const commitButton = document.getElementById("commit");
  if (!isEditing) commitButton.textContent = target.cites.length > 1 ? `Insert citation (${target.cites.length} references)` : "Insert citation";
  else if (target.cites.length === 0) commitButton.textContent = "Delete citation";
  else commitButton.textContent = editing.edited ? "Update (replaces your edited text)" : "Update citation";
}

// "Sagiv & Schwartz 2022, p. 12" for a chip.
function chipLabel(target, cite) {
  const entry = target.entries[cite.key];
  const name = entry ? [entry.authors, entry.year].filter(Boolean).join(" ") || cite.key : cite.key;
  const locator = cite.locator ? `${cite.label && cite.label !== "page" ? cite.label : "p."} ${cite.locator}` : "";
  return [cite.prefix, name].filter(Boolean).join(" ") + (locator ? `, ${locator}` : "") + (cite.suffix ? ` ${cite.suffix}` : "");
}

function renderCiteDetails(target) {
  const details = document.getElementById("cite-details");
  const cite = target.cites.find(({ key }) => key === expanded);
  details.hidden = !cite;
  details.replaceChildren();
  if (!cite) return;
  if (isOrphan(target, cite.key)) details.append(orphanNotice(target, cite));
  const locator = document.createElement("div");
  locator.className = "cite-row";
  const label = document.createElement("select");
  for (const option of LOCATOR_LABELS) label.append(new Option(option, option));
  label.value = cite.label || "page";
  label.onchange = () => {
    cite.label = label.value;
    changedDetails(target);
  };
  locator.append(label, detailInput(target, cite, "locator", "12 or 3-5"));
  const around = document.createElement("div");
  around.className = "cite-row";
  around.append(detailInput(target, cite, "prefix", "Prefix: see"), detailInput(target, cite, "suffix", "Suffix"));
  details.append(locator, around);
}

function detailInput(target, cite, name, placeholder) {
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = placeholder;
  input.value = cite[name] || "";
  input.oninput = () => {
    cite[name] = input.value;
    changedDetails(target);
  };
  return input;
}

// Updates the chip text without re-rendering the inputs being typed in.
function changedDetails(target) {
  target.dirty = true;
  const index = target.cites.findIndex(({ key }) => key === expanded);
  const label = document.querySelectorAll("#chips .chip-label")[index];
  if (label) label.textContent = chipLabel(target, target.cites[index]);
}

// A reference the citation carries but the library no longer has (known only while editing, and
// only when Obsidian answered).
function isOrphan(target, key) {
  return Boolean(target.orphans && target.orphans.has(key));
}

function orphanNotice(target, cite) {
  const box = document.createElement("div");
  box.className = "orphan";
  const text = document.createElement("div");
  text.textContent = "Not in your library any more. The document still has its data, so it keeps formatting.";
  const actions = document.createElement("div");
  actions.className = "cite-row";
  const replace = document.createElement("button");
  replace.type = "button";
  replace.textContent = "Replace…";
  replace.onclick = () => {
    replacing = target.cites.findIndex(({ key }) => key === cite.key);
    removeCite(replacing);
    document.getElementById("search").focus();
    setStatus("Pick the replacement below, then click Update citation");
  };
  actions.append(replace);
  box.append(text, actions);
  return box;
}

// Loads the citation containing the cursor into the composer, or goes back to the draft. Unsaved
// changes to the same citation survive selection events.
async function showCitationAtCursor() {
  const found = await Word.run(async (context) => {
    const host = await citationAtCursor(context, context.document.getSelection());
    return host ? { code: host.field.code, data: host.data, edited: isHandEdited(host) } : null;
  });
  if (!found) {
    if (!editing) return;
    editing = null;
  } else {
    if (editing && editing.code === found.code) return;
    const entries = {};
    for (const key of found.data.keys) entries[key] = entryFromCsl(found.data.items[key], key);
    // Unknown (Obsidian not reachable) counts as present: nothing is marked.
    const library = await fetchItems(found.data.keys);
    const orphans = new Set(library ? found.data.keys.filter((key) => !library[key]) : []);
    editing = {
      code: found.code,
      items: found.data.items,
      edited: found.edited,
      cites: found.data.cites.map((cite) => ({ ...cite })),
      form: found.data.form,
      entries,
      orphans,
      dirty: false
    };
  }
  expanded = null;
  replacing = null;
  renderComposer();
  void search(document.getElementById("search").value).catch(showError);
}

function commit() {
  return editing ? updateCitation() : insertCitation();
}

// Inserts the draft as a new citation at the end of the selection (never replacing selected text).
async function insertCitation() {
  const { cites, form } = draft;
  if (cites.length === 0) return "Pick at least one reference first";
  const keys = cites.map(({ key }) => key);
  const fresh = await fetchItems(keys);
  if (!fresh) throw new Error("Can't reach Obsidian, so new references can't be inserted.");
  const lost = keys.filter((key) => !fresh[key]);
  if (lost.length > 0) throw new Error(`Not in the library: ${lost.join(", ")}`);
  // The field goes in with its formatted text rather than a [@key] placeholder, so the refresh
  // below usually leaves it as it is and the line doesn't reflow twice.
  const text = await previewCitationText(cites, form, fresh).catch(() => "") || keys.map((key) => `[@${key}]`).join("; ");
  let blocked = false;
  await Word.run(async (context) => {
    const selection = context.document.getSelection();
    // The draft is shown only outside citations, but the cursor may have moved since.
    if (await citationAtCursor(context, selection)) {
      blocked = true;
      return;
    }
    const font = selection.font;
    font.load("name,size");
    selection.load("isEmpty");
    await context.sync();
    const code = makeFieldCode({ cites, form }, fresh);
    // Inserted in front of the cursor, so Word leaves a plain cursor after the citation by itself.
    // select() scrolls the window so the cursor sits at a fixed height, so it is called only when
    // text was selected (the selection would otherwise grow to cover the citation). Comparing
    // locations instead isn't reliable: next to a field the cursor rarely compares "Equal".
    const inserted = selection.getRange("End").insertOoxml(fieldOoxml(code, text), "Before");
    matchFont(inserted, font);
    if (!selection.isEmpty) inserted.getRange("After").select();
    await context.sync();
  });
  if (blocked) return "The cursor is inside a citation: move it out to insert a new one";
  draft = emptyDraft();
  expanded = null;
  renderComposer();
  void search("").catch(showError);
  const message = await refreshDocument();
  return message || `Inserted a citation with ${keys.length} reference${keys.length === 1 ? "" : "s"}`;
}

// The text a new citation gets when rendered on its own. Refresh renders it again among the rest
// of the document, which only differs for disambiguation (2012a) or numbering.
async function previewCitationText(cites, form, items) {
  const style = await loadStyle(currentStyleId());
  const keys = Array.from(new Set(cites.map(({ key }) => key)));
  const styled = itemsForStyle(items, style, chineseMode());
  const engine = await createEngine(style, styled);
  engine.updateItems(keys);
  if (style.apa) spellOutLoneEtAl(engine, keys, styled);
  engine.setOutputFormat("text");
  return renderCitation(engine, { cites, form }, styled, { apa: style.apa });
}

// Writes the composer back to the citation at the cursor. Its "plain" text and "custom" mark are
// dropped, so the refresh regenerates the text (this is also how a kept hand edit is reverted).
async function updateCitation() {
  const target = editing;
  const keys = target.cites.map(({ key }) => key);
  const added = keys.filter((key) => !target.items[key]);
  const fresh = added.length > 0 ? await fetchItems(added) : {};
  if (!fresh) throw new Error("Can't reach Obsidian, so new references can't be added.");
  let changed = true;
  await Word.run(async (context) => {
    const host = await citationAtCursor(context, context.document.getSelection());
    if (!host || host.field.code !== target.code) {
      changed = false;
      return;
    }
    if (keys.length === 0) host.field.delete();
    else host.field.code = makeFieldCode({ cites: target.cites, form: target.form }, { ...target.items, ...fresh });
    await context.sync();
  });
  editing = null;
  if (!changed) {
    await showCitationAtCursor();
    return "The citation changed in the document meanwhile; check it and update again";
  }
  const message = await refreshDocument();
  return message || (keys.length === 0 ? "Citation deleted" : "Citation updated");
}

// Picks the citation style in a dialog and, after confirmation, reformats the whole document. The
// built-in styles come first, then those in the Styles folder of the vault (Obsidian's styles.js);
// the picked one is previewed with references from the document, or the newest in the library.
async function changeStyle() {
  const cited = await Word.run(async (context) => (await readOurFields(context)).citations);
  const count = cited.length;
  const now = currentStyleId();
  let folder = [];
  try {
    folder = await fetchJson("/api/styles");
  } catch {
    folder = [];
  }
  const builtIn = Object.entries(STYLES).map(([id, style]) => ({ id, label: style.label }));
  const fromFolder = folder.map(({ id, label }) => ({ id, label }));
  const copy = savedCopy(now);
  if (copy && !fromFolder.some(({ id }) => id === now)) fromFolder.push({ id: now, label: `${copy.label} (saved in this document)` });
  const choices = [...builtIn, ...fromFolder].map(({ id, label: text }) => {
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "style-choice";
    input.value = id;
    input.checked = id === now;
    const row = document.createElement("li");
    const label = document.createElement("label");
    label.className = "dialog-check";
    label.append(input, document.createTextNode(text));
    row.append(label);
    return { row, input };
  });
  const rows = choices.map(({ row }) => row);
  const note = document.createElement("li");
  note.className = "dialog-group";
  if (fromFolder.length > 0) {
    note.textContent = "Added in Obsidian";
    rows.splice(builtIn.length, 0, note);
  }
  // Styles are added in Obsidian only: the pane just picks among them.
  const howToAdd = document.createElement("li");
  howToAdd.className = "dialog-group";
  howToAdd.textContent = "Need another style? Add it in Obsidian, under Settings → Read Cite + Agents → Citation styles: find it in the official style repository, have the AI write one it lacks (such as your journal's), or add a .csl file.";
  rows.push(howToAdd);
  // How references in Chinese are cited in this document.
  const modeNow = chineseMode();
  const chineseHeading = document.createElement("li");
  chineseHeading.className = "dialog-group";
  chineseHeading.textContent = "References in Chinese";
  rows.push(chineseHeading);
  const modeChoices = CHINESE_MODES.map((mode) => {
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "chinese-choice";
    input.value = mode;
    input.checked = mode === modeNow;
    const text = document.createElement("span");
    const row = document.createElement("li");
    const label = document.createElement("label");
    label.className = "dialog-check";
    label.append(input, text);
    row.append(label);
    rows.push(row);
    return { input, text };
  });
  const describeModes = (style) => {
    const english = style && !chineseStyle(style);
    for (const { input, text } of modeChoices) {
      text.textContent = input.value === "auto"
        ? `As the style's language${style ? (english ? ": in English (pinyin names, English title, \"(in Chinese)\")" : ": in Chinese") : ""}`
        : input.value === "chinese" ? "In Chinese (for a paper in Chinese)" : "In English (for a paper in English)";
    }
  };
  describeModes(null);
  const preview = document.createElement("li");
  preview.className = "style-preview";
  rows.push(preview);
  const sample = await previewSample(cited);
  let shown = 0;
  const pickedMode = () => (modeChoices.find(({ input }) => input.checked) || {}).input?.value || "auto";
  const showPreview = async () => {
    const picked = (choices.find(({ input }) => input.checked) || {}).input;
    const ticket = ++shown;
    let style = null;
    try {
      style = picked ? await loadStyle(picked.value, { keep: false }) : null;
    } catch {
      style = null;
    }
    if (ticket !== shown) return;
    describeModes(style);
    if (!picked || !sample) {
      preview.hidden = true;
      return;
    }
    let lines;
    try {
      lines = await renderPreview(style || await loadStyle(picked.value, { keep: false }), sample, pickedMode());
    } catch (error) {
      lines = { error: `This style can't be used here: ${error.message || error}` };
    }
    if (ticket !== shown) return;
    preview.hidden = false;
    preview.classList.toggle("is-error", Boolean(lines.error));
    preview.replaceChildren(...(lines.error ? [lines.error] : [lines.citation, ...lines.entries]).map((line) => {
      const paragraph = document.createElement("p");
      paragraph.textContent = line;
      return paragraph;
    }));
  };
  for (const { input } of [...choices, ...modeChoices]) input.addEventListener("change", () => void showPreview());
  void showPreview();
  const answer = await showDialog({
    title: "Citation style",
    text: count === 0
      ? "This document has no citations yet; new ones will use the style you pick."
      : `Changing the style reformats ${count === 1 ? "the 1 citation" : `all ${count} citations`} and the bibliography in this document. Citations you chose to keep as edited by hand stay as they are.`,
    rows,
    buttons: [{ label: "Cancel", value: false }, { label: "Reformat", value: true, primary: true }]
  });
  const picked = (choices.find(({ input }) => input.checked) || {}).input;
  const mode = pickedMode();
  if (!answer || !picked || (picked.value === now && mode === modeNow)) return "Citation style unchanged";
  // Before anything is saved: a folder style that can't be had leaves the document as it was.
  const style = await loadStyle(picked.value, { keep: false });
  const settings = Office.context.document.settings;
  if (STYLES[picked.value]) settings.remove(SETTINGS_STYLE_COPY);
  else settings.set(SETTINGS_STYLE_COPY, style);
  settings.set(SETTINGS_STYLE, picked.value);
  if (mode === "auto") settings.remove(SETTINGS_CHINESE);
  else settings.set(SETTINGS_CHINESE, mode);
  await saveSettings();
  showStyleName(style.label);
  const message = await refreshDocument();
  return message || `Reformatted as ${style.label}`;
}

// Up to two references to preview styles with: the document's first ones, else the newest in the
// library. Null when there are none (an empty document with Obsidian closed).
async function previewSample(cited) {
  let keys = Array.from(new Set(cited.flatMap(({ data }) => data.keys))).slice(0, 2);
  const embedded = Object.assign({}, ...cited.map(({ data }) => data.items));
  if (keys.length === 0) {
    try {
      keys = (await fetchJson("/api/recent?limit=2")).map(({ citekey }) => citekey);
    } catch {
      keys = [];
    }
  }
  const byId = { ...embedded, ...((keys.length > 0 && await fetchItems(keys)) || {}) };
  keys = keys.filter((key) => byId[key]);
  return keys.length > 0 ? { keys, byId } : null;
}

// A citation of the sample references and their bibliography entries, as plain text.
async function renderPreview(style, { keys, byId }, mode = chineseMode()) {
  const styled = itemsForStyle(byId, style, mode);
  const engine = await createEngine(style, styled);
  engine.updateItems(keys);
  if (style.apa) spellOutLoneEtAl(engine, keys, styled);
  engine.setOutputFormat("text");
  const citation = renderCitation(engine, { cites: keys.map((key) => ({ key })), form: "normal" }, styled, { apa: style.apa });
  const bibliography = engine.makeBibliography();
  return { citation, entries: bibliography ? bibliography[1].map((entry) => entry.trim()) : [] };
}

// The bibliography goes in a new paragraph after the selection, under a "References" heading.
async function insertBibliography() {
  let exists = false;
  await Word.run(async (context) => {
    const { bibliographies } = await readOurFields(context);
    const controls = context.document.contentControls;
    controls.load("items/tag");
    await context.sync();
    exists = bibliographies.length > 0 || controls.items.some((control) => LEGACY_BIB_TAGS.includes(control.tag));
    if (exists) return;
    const heading = context.document.getSelection().insertParagraph("References", "After");
    const body = heading.insertParagraph("", "After");
    body.getRange("Content").insertOoxml(bibliographyOoxml([], false), "Replace");
    await context.sync();
  });
  const message = await refreshDocument();
  return exists ? message || "This document already has a bibliography; refreshed it" : message;
}

// Re-renders every citation and the bibliography. Reference data comes from the library when
// Obsidian is reachable (and is then saved into the fields), otherwise from the fields themselves.
async function refreshDocument() {
  const style = await loadStyle(currentStyleId());
  let offline = false;
  let missing = [];
  let orphaned = [];
  let kept = 0;
  let postponed = 0;
  let untranslated = [];
  await Word.run(async (context) => {
    await convertLegacyCitations(context);
    await convertLegacyBibliographies(context);
    const { citations, bibliographies } = await readOurFields(context);
    if (citations.length > 0) setStatus(`Refreshing ${citations.length === 1 ? "1 citation" : `${citations.length} citations`}${bibliographies.length ? " and the bibliography" : ""}…`, false, true);
    for (const { field } of [...citations, ...bibliographies]) field.result.load("text");
    await context.sync();

    const keys = Array.from(new Set(citations.flatMap(({ data }) => data.keys)));
    const embedded = Object.assign({}, ...citations.map(({ data }) => data.items));
    const fresh = keys.length > 0 ? await fetchItems(keys) : {};
    offline = fresh === null;
    const byId = { ...embedded, ...(fresh || {}) };
    missing = keys.filter((key) => !byId[key]);
    // Deleted from the library but still formatted from the document's own copy.
    orphaned = fresh ? keys.filter((key) => !fresh[key] && embedded[key]).map((key) => entryFromCsl(embedded[key], key)) : [];

    // As the style cites them (Chinese references in English for a style in English); the
    // fields keep the data as it is.
    const mode = chineseMode();
    const styled = itemsForStyle(byId, style, mode);
    const engine = await createEngine(style, styled);
    const known = keys.filter((key) => byId[key]);
    untranslated = lackingEnglishTitle(byId, known, style, mode);
    engine.updateItems(known);
    if (style.apa) spellOutLoneEtAl(engine, known, styled);
    engine.setOutputFormat("text");
    // A citation whose code could not be read (no cites) keeps its text.
    const live = citations.filter(({ data }) => data.cites.length > 0);
    for (const citation of live) citation.text = renderCitation(engine, citation.data, styled, { apa: style.apa });

    // Nothing is written before every hand edit has been decided, so closing the pane midway
    // leaves the document as it was.
    const edited = live.filter((citation) => !citation.data.custom && isHandEdited(citation));
    if (edited.length > 0) await reviewHandEdits(context, edited);
    for (const citation of live) {
      const { field, data, text } = citation;
      if (citation.decision === "later") {
        // Untouched, code included, so the next refresh asks again.
        postponed += 1;
        continue;
      }
      if (citation.decision === "keep") data.custom = true;
      const code = makeFieldCode({ ...data, plain: text }, byId);
      if (code.trim() !== field.code.trim()) field.code = code;
      if (data.custom) kept += 1;
      // Only touch text that changed, so Track Changes doesn't mark every citation on each refresh.
      else if (text !== field.result.text) field.result.insertText(text, "Replace");
    }

    engine.setOutputFormat("html");
    const bibliography = keys.length > 0 ? engine.makeBibliography() : null;
    const entries = bibliography ? bibliography[1] : [];
    const hanging = Boolean(bibliography && bibliography[0].hangingindent);
    for (const { field } of bibliographies) {
      if (sameText(field.result.text, bibliographyText(entries))) continue;
      await replaceBibliography(context, field, entries, hanging);
    }
    await context.sync();
  });
  await showCitationAtCursor();
  const notes = [];
  if (offline) notes.push("Obsidian not reachable: used the reference data saved in this document");
  if (missing.length > 0) notes.push(`not found: ${missing.join(", ")}`);
  if (orphaned.length > 0) {
    const names = orphaned.slice(0, 3).map(({ authors, year, citekey }) => [authors, year].filter(Boolean).join(" ") || citekey);
    const more = orphaned.length > 3 ? ` and ${orphaned.length - 3} more` : "";
    notes.push(`not in your library, formatted from the data saved in this document: ${names.join(", ")}${more} (put the cursor in the citation to replace it)`);
  }
  if (untranslated.length > 0) {
    const shown = untranslated.slice(0, 3).join(", ");
    const more = untranslated.length > 3 ? ` and ${untranslated.length - 3} more` : "";
    notes.push(`${untranslated.length === 1 ? "1 reference in Chinese has" : `${untranslated.length} references in Chinese have`} no English title, so the Chinese title shows: ${shown}${more} (add it in Obsidian: Edit reference, English version)`);
  }
  if (kept > 0) notes.push(`${kept} citation${kept === 1 ? "" : "s"} edited by hand left as ${kept === 1 ? "it is" : "they are"}`);
  if (postponed > 0) notes.push(`${postponed} edited citation${postponed === 1 ? "" : "s"} to decide on next refresh`);
  return notes.length > 0 ? `Citations refreshed (${notes.join("; ")})` : undefined;
}

// Rewrites the paragraphs a bibliography field spans. The range stops before the last paragraph
// mark, so the new last entry takes that mark instead of leaving an empty paragraph behind.
async function replaceBibliography(context, field, entries, hanging) {
  const paragraphs = field.result.paragraphs;
  paragraphs.load("items");
  await context.sync();
  const range = paragraphs.getFirst().getRange("Content").expandTo(paragraphs.getLast().getRange("Content"));
  const inserted = range.insertOoxml(bibliographyOoxml(entries, hanging), "Replace");
  // The kept paragraph mark brings its old formatting; set the layout on every entry explicitly.
  const written = inserted.paragraphs;
  written.load("items");
  await context.sync();
  for (const paragraph of written.items) {
    paragraph.leftIndent = entries.length > 0 && hanging ? 36 : 0;
    paragraph.firstLineIndent = entries.length > 0 && hanging ? -36 : 0;
    paragraph.spaceAfter = entries.length > 0 ? 6 : 0;
  }
}

// Turns Pandoc-style markers typed or pasted into the document ("[@sagiv2022personal]",
// "[@a; @b, p. 3]") into citations. Markers with unknown citekeys are left as they are.
async function convertMarkers() {
  await refreshDocument();
  let converted = 0;
  const unknown = new Set();
  await Word.run(async (context) => {
    const found = context.document.body.search("\\[\\@*\\]", { matchWildcards: true });
    found.load("items/text");
    await context.sync();
    const markers = found.items.map((range) => ({ range, ...parseCiteMarker(range.text) })).filter(({ cites }) => cites.length > 0);
    if (markers.length === 0) return;
    const fresh = await fetchItems(Array.from(new Set(markers.flatMap(({ cites }) => cites.map(({ key }) => key)))));
    if (!fresh) throw new Error("Can't reach Obsidian to look up these citekeys.");
    const usable = markers.filter(({ cites }) => {
      const lost = cites.filter(({ key }) => !fresh[key]);
      lost.forEach(({ key }) => unknown.add(key));
      return lost.length === 0;
    });
    for (const marker of usable) {
      marker.font = marker.range.font;
      marker.font.load("name,size");
    }
    await context.sync();
    for (const { range, cites, form, font } of usable) {
      const inserted = range.insertOoxml(fieldOoxml(makeFieldCode({ cites, form }, fresh), range.text), "Replace");
      matchFont(inserted, font);
    }
    await context.sync();
    converted = usable.length;
  });
  if (converted > 0) await refreshDocument();
  const parts = [converted > 0 ? `Converted ${converted} [@citekey] marker${converted === 1 ? "" : "s"}` : "No [@citekey] markers to convert"];
  if (unknown.size > 0) parts.push(`not in the library (left as they are): ${Array.from(unknown).join(", ")}`);
  return parts.join("; ");
}

// Like EndNote's "Convert to Plain Text": a new document with every citation and the bibliography
// turned into ordinary text. The open document is not changed.
async function createPlainCopy() {
  const bytes = await documentBytes();
  const { bytes: cleaned } = stripDocx(bytes, { unzipSync: fflate.unzipSync, zipSync: fflate.zipSync, DOMParser, XMLSerializer });
  await Word.run(async (context) => {
    context.application.createDocument(toBase64(cleaned)).open();
    await context.sync();
  });
  return "The plain-text copy opened in a new window (this document is unchanged). Use Save As in that window to keep it.";
}

// --- dialogs --------------------------------------------------------------------------------

// Walks through citations edited by hand since Read Cite + Agents wrote them, one at a time and in
// document order, selecting each in the document. Sets `decision` on each: "keep" (keep the edit
// and stop updating the citation), "restore" (regenerate) or "later" (leave it for next time).
async function reviewHandEdits(context, citations) {
  const paragraphs = citations.map(({ field }) => {
    const paragraph = field.result.paragraphs.getFirst();
    paragraph.load("text");
    return paragraph;
  });
  await context.sync();
  let rest = null;
  for (const [index, citation] of citations.entries()) {
    if (rest) {
      citation.decision = rest;
      continue;
    }
    citation.field.result.select();
    await context.sync();
    const remaining = citations.length - index - 1;
    const sameForRest = document.createElement("input");
    sameForRest.type = "checkbox";
    const decision = await showDialog({
      title: "Edited citation",
      counter: citations.length > 1 ? `${index + 1} of ${citations.length}` : "",
      text: "",
      rows: [
        dialogBlock("In the document", snippetNodes(contextSnippet(paragraphs[index].text, citation.field.result.text))),
        dialogBlock("Changes you made", diffNodes(diffText(citation.text, citation.field.result.text))),
        dialogBlock("Generated text", [document.createTextNode(citation.text)], true),
        ...(remaining > 0 ? [checkboxRow(sameForRest, `Same choice for the remaining ${remaining}`)] : [])
      ],
      buttons: [
        { label: "Restore generated", value: "restore" },
        { label: "Keep my edit", value: "keep", primary: true }
      ],
      dismiss: { label: "Decide later", value: "later" }
    });
    citation.decision = decision;
    if (decision === "later" || sameForRest.checked) rest = decision;
  }
}

function dialogBlock(label, nodes, muted = false) {
  const block = document.createElement("li");
  const caption = document.createElement("div");
  caption.className = "dialog-caption";
  caption.textContent = label;
  const box = document.createElement("div");
  box.className = muted ? "dialog-box-text is-muted" : "dialog-box-text";
  box.append(...nodes);
  block.append(caption, box);
  return block;
}

function snippetNodes({ before, cite, after }) {
  const strong = document.createElement("strong");
  strong.textContent = cite;
  return [document.createTextNode(before), strong, document.createTextNode(after)];
}

function diffNodes(parts) {
  return parts.map(({ type, text }) => {
    if (type === "same") return document.createTextNode(text);
    const span = document.createElement(type === "ins" ? "ins" : "del");
    span.textContent = text;
    return span;
  });
}

function checkboxRow(checkbox, text) {
  const row = document.createElement("li");
  const label = document.createElement("label");
  label.className = "dialog-check";
  label.append(checkbox, document.createTextNode(text));
  row.append(label);
  return row;
}

// A modal inside the task pane (Office add-ins can't use window.confirm) → the clicked button's
// value. `dismiss` is an optional quiet link in the header.
function showDialog({ title, counter = "", text, rows, buttons, dismiss = null }) {
  const dialog = document.getElementById("dialog");
  document.getElementById("dialog-title").textContent = title;
  document.getElementById("dialog-counter").textContent = counter;
  const paragraph = document.getElementById("dialog-text");
  paragraph.textContent = text;
  paragraph.hidden = !text;
  document.getElementById("dialog-rows").replaceChildren(...rows);
  const dismissButton = document.getElementById("dialog-dismiss");
  dismissButton.hidden = !dismiss;
  if (dismiss) dismissButton.textContent = dismiss.label;
  const actions = document.getElementById("dialog-actions");
  return new Promise((resolve) => {
    const close = (value) => {
      dialog.hidden = true;
      dismissButton.onclick = null;
      actions.replaceChildren();
      resolve(value);
    };
    actions.replaceChildren(...buttons.map(({ label, value, primary }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      if (primary) button.className = "primary";
      button.onclick = () => close(value);
      return button;
    }));
    if (dismiss) dismissButton.onclick = () => close(dismiss.value);
    dialog.hidden = false;
    actions.lastElementChild.focus();
  });
}

// --- fields ---------------------------------------------------------------------------------

async function readOurFields(context) {
  const fields = context.document.body.fields;
  fields.load("items/code");
  await context.sync();
  const citations = [];
  const bibliographies = [];
  for (const field of fields.items) {
    const data = parseFieldCode(field.code);
    if (data) citations.push({ field, data });
    else if (isBibliographyCode(field.code)) bibliographies.push({ field });
  }
  return { citations, bibliographies };
}

// The citation whose text contains the cursor (result text loaded), or null.
async function citationAtCursor(context, selection) {
  const { citations } = await readOurFields(context);
  const relations = citations.map(({ field }) => field.result.compareLocationWith(selection));
  for (const { field } of citations) field.result.load("text");
  await context.sync();
  return citations.find((_, index) => CONTAINS_CURSOR.has(relations[index].value)) || null;
}

// Whether the citation's text is no longer what Read Cite + Agents last wrote (or was kept as a hand edit).
function isHandEdited({ field, data }) {
  return data.custom || Boolean(data.plain && !sameText(field.result.text, data.plain));
}

async function convertLegacyCitations(context) {
  const controls = context.document.contentControls;
  controls.load("items/tag");
  await context.sync();
  const legacy = controls.items.filter((control) => control.tag && control.tag.startsWith(LEGACY_CITE_TAG));
  if (legacy.length === 0) return;
  const map = Office.context.document.settings.get(SETTINGS_LEGACY_CITATIONS) || {};
  const convertible = legacy
    .map((control) => ({ control, keys: map[control.tag.slice(LEGACY_CITE_TAG.length)] || [] }))
    .filter(({ keys }) => keys.length > 0);
  for (const entry of convertible) {
    entry.font = entry.control.getRange("Content").font;
    entry.font.load("name,size");
  }
  await context.sync();
  for (const { control, keys, font } of convertible) {
    const inserted = control.insertOoxml(fieldOoxml(makeFieldCode({ cites: keys }, {}), keys.map((key) => `[@${key}]`).join("; ")), "Replace");
    matchFont(inserted, font);
    control.delete(true);
  }
  await context.sync();
  if (convertible.length === legacy.length) {
    Office.context.document.settings.remove(SETTINGS_LEGACY_CITATIONS);
    await saveSettings();
  }
}

// Bibliographies from before it became a field were hidden content controls; the refresh that
// follows fills the new field.
async function convertLegacyBibliographies(context) {
  const controls = context.document.contentControls;
  controls.load("items/tag");
  await context.sync();
  const legacy = controls.items.filter((control) => LEGACY_BIB_TAGS.includes(control.tag));
  for (const control of legacy) {
    control.insertOoxml(bibliographyOoxml([], false), "Replace");
    control.delete(true);
  }
  if (legacy.length > 0) await context.sync();
}

// Inserted OOXML runs carry no formatting; give them the surrounding font.
function matchFont(range, font) {
  if (font.name) range.font.name = font.name;
  if (font.size) range.font.size = font.size;
}

// --- helpers --------------------------------------------------------------------------------

// The style to render with: a built-in one, or one from the Styles folder in Obsidian, by its CSL
// id. A document keeps a copy of its folder style, so it still renders with Obsidian closed, on
// another computer, or after the file left the folder; the copy follows the folder's file whenever
// Obsidian has it (keep: false only reads). Never falls back to another style: that would
// reformat the document without asking.
async function loadStyle(id, { keep = true } = {}) {
  if (STYLES[id]) return STYLES[id];
  let fresh = null;
  try {
    fresh = await fetchJson(`/api/style?id=${encodeURIComponent(id)}`);
  } catch {
    fresh = null;
  }
  const copy = savedCopy(id);
  if (!fresh) {
    if (copy) return copy;
    throw new Error(`The citation style ${id} isn't among the styles of Read Cite + Agents, or Obsidian isn't running. Add it in Obsidian (Settings → Read Cite + Agents → Citation styles), or pick another style.`);
  }
  if (keep && JSON.stringify(copy) !== JSON.stringify(fresh)) {
    Office.context.document.settings.set(SETTINGS_STYLE_COPY, fresh);
    await saveSettings();
  }
  return fresh;
}

function savedCopy(id) {
  const copy = Office.context.document.settings.get(SETTINGS_STYLE_COPY);
  return copy && copy.id === id && copy.xml ? copy : null;
}

function styleLabel(id) {
  return STYLES[id]?.label || savedCopy(id)?.label || "Citation style";
}

async function createEngine(style, itemsById) {
  const [styleXml] = await Promise.all([
    style.xml || fetchText(style.file),
    ...Object.values(LOCALE_FILES).map(fetchText)
  ]);
  const sys = {
    // A folder style's language may come with it from the folder (locales-xx-XX.xml).
    retrieveLocale: (lang) => (lang === style.locale && style.localeXml) || textCache.get(LOCALE_FILES[lang]) || textCache.get(LOCALE_FILES["en-US"]),
    retrieveItem: (id) => itemsById[id]
  };
  return new CSL.Engine(sys, styleXml, style.locale, true);
}

// citekey → CSL-JSON from the library, or null when Obsidian can't be reached.
async function fetchItems(keys) {
  try {
    const items = await fetchJson(`/api/items?keys=${encodeURIComponent(keys.join(","))}`);
    return Object.fromEntries(items.map((item) => [item.id, item]));
  } catch {
    return null;
  }
}

function documentBytes() {
  return new Promise((resolve, reject) => {
    Office.context.document.getFileAsync(Office.FileType.Compressed, { sliceSize: 4194304 }, (result) => {
      if (result.status !== Office.AsyncResultStatus.Succeeded) {
        reject(result.error);
        return;
      }
      const file = result.value;
      const slices = [];
      const next = (index) => {
        if (index === file.sliceCount) {
          file.closeAsync();
          const bytes = new Uint8Array(slices.reduce((total, slice) => total + slice.length, 0));
          let offset = 0;
          for (const slice of slices) {
            bytes.set(slice, offset);
            offset += slice.length;
          }
          resolve(bytes);
          return;
        }
        file.getSliceAsync(index, (sliceResult) => {
          if (sliceResult.status !== Office.AsyncResultStatus.Succeeded) {
            file.closeAsync();
            reject(sliceResult.error);
            return;
          }
          slices.push(new Uint8Array(sliceResult.value.data));
          next(index + 1);
        });
      };
      next(0);
    });
  });
}

function toBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function currentStyleId() {
  const saved = [SETTINGS_STYLE, ...SETTINGS_LEGACY_STYLES].map((name) => Office.context.document.settings.get(name)).find(Boolean);
  if (STYLES[saved]) return saved;
  // A style from the Styles folder, by its CSL id (a URL).
  return typeof saved === "string" && /^https?:\/\//.test(saved) ? saved : "apa";
}

function chineseMode() {
  const saved = Office.context.document.settings.get(SETTINGS_CHINESE);
  return CHINESE_MODES.includes(saved) ? saved : "auto";
}

// The style's name, and the document's choice for references in Chinese when it isn't the default.
function showStyleName(label) {
  const mode = chineseMode();
  document.getElementById("style-name").textContent = mode === "auto" ? label : `${label} · Chinese references in ${mode === "chinese" ? "Chinese" : "English"}`;
}

function saveSettings() {
  return new Promise((resolve, reject) => {
    Office.context.document.settings.saveAsync((result) => {
      if (result.status === Office.AsyncResultStatus.Succeeded) resolve();
      else reject(result.error);
    });
  });
}

// `action` may return a status message that replaces `successMessage`.
// The buttons that change the document: one action at a time.
const ACTION_BUTTONS = ["commit", "refresh", "insert-bibliography", "convert-markers", "plain-copy", "change-style"];
let working = false;

// Runs a button's action: the buttons wait meanwhile, the pressed one (`button`, an id) shows the
// ring, and the status line says what is being done (`busy`), then the outcome (the action's own
// message, else `done`).
async function run(action, { button = null, busy = "", done = "" } = {}) {
  if (working) return;
  working = true;
  const buttons = ACTION_BUTTONS.map((id) => document.getElementById(id)).filter(Boolean);
  for (const element of buttons) element.disabled = true;
  const pressed = button ? document.getElementById(button) : null;
  const label = pressed ? Array.from(pressed.childNodes) : null;
  if (pressed) {
    pressed.classList.add("is-busy");
    pressed.prepend(spinner());
  }
  if (busy) setStatus(busy, false, true);
  try {
    const message = await action();
    setStatus(message || done || "Done");
  } catch (error) {
    showError(error);
  } finally {
    if (pressed) {
      pressed.classList.remove("is-busy");
      pressed.replaceChildren(...label);
    }
    for (const element of buttons) element.disabled = false;
    working = false;
    renderComposer();
  }
}

function showError(error) {
  console.error(error);
  setStatus(`Error: ${error.message || error}`, true);
}

async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

async function fetchText(url) {
  if (!textCache.has(url)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    textCache.set(url, await response.text());
  }
  return textCache.get(url);
}

// The turning ring (.rca-spinner in taskpane.css), before work in progress.
function spinner() {
  const ring = document.createElement("span");
  ring.className = "rca-spinner";
  ring.setAttribute("aria-hidden", "true");
  return ring;
}

function setStatus(text, isError = false, isWorking = false) {
  const status = document.getElementById("status");
  if (isWorking) status.replaceChildren(spinner(), text);
  else status.textContent = text;
  status.classList.toggle("is-error", isError);
}
