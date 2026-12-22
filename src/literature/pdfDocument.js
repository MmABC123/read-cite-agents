// The files PDF.js needs beside itself, which Obsidian ships and gives its own viewer, as options
// for getDocument. A plugin has to name them:
//
//   cmaps            without them the Chinese, Japanese or Korean of a PDF that doesn't embed its
//                    fonts (most CNKI PDFs) is neither drawn nor found in its text
//   standard_fonts   the standard fonts, for PDFs that don't embed those
//   wasm, iccs       decoders for JPEG 2000 images (many scans) and color profiles
//
// The addresses are absolute: PDF.js's worker has no page to resolve them against.
export function pdfResources() {
  const base = globalThis.window?.location?.href;
  if (!base) return {};
  const folder = (name) => new URL(`/lib/pdfjs/${name}/`, base).href;
  return { cMapUrl: folder("cmaps"), cMapPacked: true, standardFontDataUrl: folder("standard_fonts"), wasmUrl: folder("wasm"), iccUrl: folder("iccs") };
}
