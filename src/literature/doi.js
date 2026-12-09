// DOIs, found and written the same way everywhere: in pasted text, in a PDF, on a web page and in
// a registry's record.

// A DOI in running text. It stops at a space, a quote, an angle bracket, a comma or a semicolon, which
// in text end the DOI far more often than they belong to it.
export const DOI_PATTERN = /\b10\.\d{4,9}\/[^\s"<>,;]+/gi;

// Whether `text` holds what starts like a DOI ("10.1234/…").
export function hasDoi(text) {
  return /10\.\d{4,9}\//.test(String(text ?? ""));
}

// A DOI as it may be written ("https://doi.org/10.1234/x.", "doi:10.1234%2Fx", a publisher's
// "…/doi/pdf/10.1234/x.pdf") → the bare DOI ("10.1234/x"), or "" when there is none.
export function cleanDoi(value) {
  const text = String(value ?? "");
  const start = text.search(/10\.\d{4,9}(?:\/|%2F)/i);
  if (start < 0) return "";
  let doi = text.slice(start).match(/^[^\s"']+/)[0];
  if (doi.includes("%")) {
    try {
      doi = decodeURIComponent(doi);
    } catch {
      // Not URL-encoded after all: kept as written.
    }
  }
  return doi.replace(/[.,;)\]}>]+$/, "").replace(/\.(?:pdf|full|abstract|epdf)$/i, "");
}
