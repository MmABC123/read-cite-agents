// Functions the popup runs in the page you're reading (chrome.scripting.executeScript, only when you
// click the extension's button). Each must stand alone: it is sent to the page as source.

// What the page says about itself: its address and title, its <meta> tags, its JSON-LD and COinS,
// and the start of its text. Read Cite + Agents works out the reference from these.
export function readPage() {
  const meta = [];
  for (const element of document.querySelectorAll("meta[name], meta[property]")) {
    const name = element.getAttribute("name") || element.getAttribute("property");
    const content = element.getAttribute("content");
    if (name && content) meta.push([name, content]);
    if (meta.length >= 800) break;
  }
  const jsonld = Array.from(document.querySelectorAll("script[type='application/ld+json']")).slice(0, 10).map((script) => (script.textContent || "").slice(0, 200000));
  const coins = Array.from(document.querySelectorAll("span.Z3988")).slice(0, 3).map((span) => span.getAttribute("title") || "");
  const text = (document.body ? document.body.innerText : "").slice(0, 30000);
  return { url: location.href, title: document.title, contentType: document.contentType, meta, jsonld, coins, text };
}

// Downloads a PDF the way the page would (with your access to the publisher) → { data (base64),
// size } or { error }.
export async function fetchPdf(url) {
  try {
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) return { error: `HTTP ${response.status}` };
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") return { error: "The link gave a web page, not a PDF." };
    let binary = "";
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(at, at + 0x8000));
    return { data: btoa(binary), size: bytes.length };
  } catch (error) {
    return { error: String(error?.message || error) };
  }
}
