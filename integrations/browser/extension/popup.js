import { api } from "./api.js";
import { fetchPdf, readPage } from "./page.js";

const $ = (id) => document.getElementById(id);
const BADGES = {
  verified: ["Verified", "ok"],
  exists: ["In your library", ""],
  page: ["Check in Obsidian", "warn"],
  unidentified: ["Not identified", "warn"],
  pdf: ["PDF", ""]
};

let tab = null;
let page = null;
let found = null;
// The PDF search's answer: { status: "ok" | "needs-access" | "other-work" | "none", source, note }.
let pdf = null;
let pdfSearch = null;

function message(text, kind = "") {
  const element = $("message");
  element.textContent = text;
  element.className = kind;
  element.hidden = !text;
}

// `text` after the turning ring (.rca-spinner in popup.css), for work in progress.
function busy(element, text) {
  const ring = document.createElement("span");
  ring.className = "rca-spinner";
  ring.setAttribute("aria-hidden", "true");
  element.replaceChildren(ring, text);
}

function status(text, working = false) {
  if (working) busy($("status"), text);
  else $("status").textContent = text;
  $("status").hidden = !text;
}

async function run(func, args = []) {
  const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args });
  return result?.result;
}

// "Swann, William B." → "Swann, W. B."; other forms stay.
function shortName(name) {
  const [family, given] = String(name).split(/,\s*/);
  if (!given) return name;
  return `${family}, ${given.split(/[\s-]+/).filter(Boolean).map((part) => (/^[A-Z]/.test(part) ? `${part[0]}.` : part)).join(" ")}`;
}

function people({ names = [], more = 0 } = {}) {
  if (!names.length) return "";
  const list = names.map(shortName);
  return more ? `${list.join("; ")} et al.` : list.join(names.length === 2 ? " & " : "; ");
}

// The plugin replaces the extension's files after its own update, but the browser keeps the old
// manifest until the extension is reloaded → whether it is being reloaded, which closes the popup.
async function reloadAfterUpdate() {
  try {
    const { version } = await (await fetch("manifest.json", { cache: "no-store" })).json();
    if (version === chrome.runtime.getManifest().version) return false;
    status(`Updated to version ${version}. Click the button again.`);
    setTimeout(() => chrome.runtime.reload(), 1500);
    return true;
  } catch {
    return false;
  }
}

async function start() {
  $("options").onclick = () => chrome.runtime.openOptionsPage();
  if (await reloadAfterUpdate()) return;
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^https?:/.test(tab.url)) {
    status("Open a paper's page first, then click the button again.");
    return;
  }
  let ping;
  try {
    ping = await api("/connector/ping");
  } catch (error) {
    status(error.message);
    return;
  }
  if (!ping.paired) {
    status("Paste the pairing code from Obsidian (Settings → Read Cite + Agents → Browser extension) into this extension's options.");
    message("Open options", "");
    $("message").onclick = () => chrome.runtime.openOptionsPage();
    $("message").style.cursor = "pointer";
    return;
  }
  try {
    page = await run(readPage);
  } catch (error) {
    status(`Can't read this page: ${error.message}`);
    return;
  }
  if (!page) {
    status("Can't read this page.");
    return;
  }
  const isPdf = page.contentType === "application/pdf";
  status(isPdf ? "" : "Looking it up…", true);
  const [described, { collections }, stored] = await Promise.all([
    isPdf ? Promise.resolve({ status: "pdf", title: page.title || tab.title || "This PDF", how: "It will be identified from its own text in Obsidian (Add from PDF)." }) : api("/connector/identify", { method: "POST", body: { page } }),
    api("/connector/collections"),
    chrome.storage.local.get("collection")
  ]).catch((error) => {
    status(error.message);
    return [];
  });
  if (!described) return;
  found = described;
  show(collections || [], stored?.collection || "");
  if (!isPdf && found.status !== "unidentified" && !found.existing?.hasPdf) pdfSearch = lookForPdf();
}

function show(collections, lastCollection) {
  status("");
  $("card").hidden = false;
  const [label, kind] = BADGES[found.status] || ["", ""];
  $("badge").textContent = label;
  $("badge").className = `badge ${kind}`;
  $("type").textContent = found.type || "";
  $("title").textContent = found.title || page.title || "Untitled";
  $("authors").textContent = people(found.authors);
  $("authors").hidden = !$("authors").textContent;

  // "2012 · In Van Lange, P. A. M. et al. (Eds.), Handbook…, pp. 23–42" or "2021 · Journal, 12(3), 201–219"
  const pages = found.pages ? String(found.pages).replace("-", "–") : "";
  const editors = people(found.editors);
  const where = /chapter/i.test(found.type || "")
    ? [editors ? `In ${editors} (Eds.), ${found.container}` : found.container ? `In ${found.container}` : "", pages ? `pp. ${pages}` : ""]
    : [found.container, found.volume ? `${found.volume}${found.issue ? `(${found.issue})` : ""}` : "", pages];
  $("source").textContent = [found.year, where.filter(Boolean).join(", ") || found.publisher].filter(Boolean).join(" · ");

  if (found.doi) {
    $("doi").hidden = false;
    $("doi-link").textContent = `doi.org/${found.doi}`;
    $("doi-link").href = `https://doi.org/${found.doi}`;
  }
  if (found.abstract) {
    $("abstract-box").hidden = false;
    $("abstract").textContent = found.abstract.length >= 700 ? `${found.abstract}…` : found.abstract;
  }
  const how = {
    exists: () => `Already saved as ${found.existing.citekey}${found.existing.hasPdf ? ", with its PDF" : ", without a PDF"}.`,
    verified: () => `Confirmed by the registry record (${found.how}).`,
    page: () => "From the page's own details, which the registries don't confirm: you'll check them in Obsidian.",
    unidentified: () => "Couldn't tell which work this page is.",
    pdf: () => found.how
  }[found.status];
  $("how").textContent = how ? how() : "";
  if (found.filled?.length) {
    const byOrigin = {};
    for (const { field, from } of found.filled) (byOrigin[from] ||= []).push(field.toLowerCase());
    $("filled").textContent = `The registry record has no ${found.filled.map(({ field }) => field.toLowerCase()).join(" or ")}: ${Object.entries(byOrigin).map(([from, fields]) => `${fields.join(" and ")} from ${from}`).join("; ")}.`;
    $("filled").hidden = false;
  }

  const select = $("collection");
  for (const path of collections) select.append(new Option(path, path));
  if (collections.includes(lastCollection)) select.value = lastCollection;
  select.onchange = () => chrome.storage.local.set({ collection: select.value });
  $("collection-field").hidden = found.status === "exists";

  const save = $("save");
  if (found.status === "exists") {
    save.textContent = found.existing.hasPdf ? "Already saved" : "Attach the PDF";
    save.disabled = true;
  } else if (found.status === "pdf") {
    save.textContent = "Add from PDF in Obsidian";
  } else if (found.status !== "verified") {
    save.textContent = "Open in Obsidian to check";
  }
  save.onclick = () => void saveIt();
}

// Finds the PDF while you look: the page's PDF link downloaded in the tab (with your access), else
// Read Cite + Agents tries the link itself and an open-access copy. It checks the PDF is this work.
async function lookForPdf() {
  $("pdf-row").hidden = false;
  busy($("pdf-status"), "Looking for the PDF…");
  let provided = null;
  if (found.pdfUrl) {
    const downloaded = await run(fetchPdf, [found.pdfUrl]).catch(() => null);
    if (downloaded?.data) provided = { data: downloaded.data };
  }
  try {
    pdf = await api("/connector/pdf", { method: "POST", body: { page, pdf: provided } });
  } catch (error) {
    pdf = { status: "none", note: error.message };
  }
  const size = pdf.size ? ` (${(pdf.size / 1048576).toFixed(1)} MB)` : "";
  const text = {
    ok: `PDF found and checked: it's this paper. From ${pdf.source}${size}.`,
    "needs-access": "The PDF link needs a sign-in to the publisher, or gave a web page instead.",
    "other-work": "The PDF linked here is another work, so it won't be saved.",
    none: "No PDF found here or as an open-access copy. Save now and add the PDF later: open the publisher's page and click again, or drag the PDF onto the reference."
  }[pdf.status] || pdf.note || "";
  $("pdf-status").textContent = pdf.status === "ok" && pdf.note ? `${text} ${pdf.note}` : text;
  $("pdf-status").className = `small ${pdf.status === "ok" ? "ok" : pdf.status === "none" ? "muted" : "warn"}`;
  $("pdf-row").className = `pdf-row ${pdf.status === "ok" ? "ok" : ""}`;
  $("pdf-field").hidden = pdf.status !== "ok";
  if (found.status === "exists" && pdf.status === "ok") $("save").disabled = false;
}

async function saveIt() {
  const save = $("save");
  save.disabled = true;
  save.classList.add("is-busy");
  busy(save, "Saving…");
  message("");
  // Saving waits for the PDF search, so a PDF being checked isn't left out.
  if (pdfSearch) {
    busy(save, "Checking the PDF…");
    await pdfSearch;
    busy(save, "Saving…");
  }
  const isPdf = found.status === "pdf";
  let pdfChoice = null;
  if (isPdf) {
    const downloaded = await run(fetchPdf, [page.url]).catch(() => null);
    pdfChoice = downloaded?.data ? { data: downloaded.data } : { download: true };
  } else if (pdf?.status === "ok" && (found.status === "exists" || $("pdf").checked)) {
    pdfChoice = { checked: true };
  }
  try {
    const result = await api("/connector/save", { method: "POST", body: { page, collection: $("collection").value || null, pdf: pdfChoice } });
    const kind = result.status === "saved" || result.status === "attached" ? "ok" : result.status === "editing" ? "" : "warn";
    message(result.message, kind);
    save.classList.remove("is-busy");
    save.textContent = result.status === "editing" ? "Opened in Obsidian" : result.status === "exists" ? "Already saved" : "Saved";
  } catch (error) {
    message(error.message, "warn");
    save.classList.remove("is-busy");
    save.disabled = false;
    save.textContent = "Try again";
  }
}

void start();
