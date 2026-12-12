// The PDF reader's reading position: a page and how far down it (0–1), so it survives a change of
// zoom or width, a hidden tab, and a reload of the view. Pure helpers, kept apart from the view so
// they can be tested without a DOM.

// `pages`: [{ number, top, height }] in scroll order, in the scroller's pixels.
export function positionAt(pages, scrollTop) {
  const page = pages.find((candidate) => candidate.height > 0 && candidate.top + candidate.height > scrollTop);
  if (!page) return null;
  return { page: page.number, offset: Math.min(1, Math.max(0, (scrollTop - page.top) / page.height)) };
}

// The scrollTop that puts `position` at the top again (null when its page isn't there).
export function scrollTopFor(pages, position) {
  if (!position) return null;
  const page = pages.find((candidate) => candidate.number === position.page);
  return page ? page.top + position.offset * page.height : null;
}

// The position and zoom saved in a view state (see PdfReaderView.getState), checked: anything
// missing or malformed is null, so an old or hand-edited workspace.json can't break the reader.
export function readingState(state, maxZoom = 5, minZoom = 0.3) {
  const scroll = state?.scroll;
  const page = Number(scroll?.page);
  const offset = Number(scroll?.offset);
  const position = Number.isInteger(page) && page >= 1 && Number.isFinite(offset)
    ? { page, offset: Math.min(1, Math.max(0, offset)) }
    : null;
  const zoomValue = state?.zoom;
  const zoom = typeof zoomValue === "number" && Number.isFinite(zoomValue) ? Math.min(maxZoom, Math.max(minZoom, zoomValue)) : null;
  return { position, zoom };
}
