import { joinTokens, restoredWords } from "./titleCase.js";

// Reviewing a converted title (see titleCase.js), used when adding references by DOI or ISBN and
// when changing the case of titles in the library. The converted title is shown word by word;
// words the conversion changed are highlighted and a click switches one back to its original form
// (and back again). "Keep original" saves the title as it came; "Edit" turns it into a text box.
//
// state: { original, tokens, converted, mode: "converted" | "original" | "edited", edited }

export function titleReviewState(original, conversion) {
  return { original, tokens: conversion.tokens, converted: conversion.converted, mode: conversion.converted ? "converted" : "original", edited: "" };
}

export function reviewedTitle(state) {
  if (state.mode === "edited") return state.edited.trim() || state.original;
  return state.mode === "converted" ? joinTokens(state.tokens) : state.original;
}

// Words switched back to capitalized, for the "keep capitalized" list.
export function reviewedKeepWords(state) {
  return state.mode === "converted" ? restoredWords(state.tokens) : [];
}

// Renders the review into `container`; `onChange` runs after every change the user makes.
export function renderTitleReview(container, state, { caseName = "sentence case", onChange = () => {} } = {}) {
  container.empty();
  container.addClass("rca-title-review");
  const rerender = () => {
    renderTitleReview(container, state, { caseName, onChange });
    onChange();
  };

  const line = container.createDiv({ cls: "rca-title-review-text" });
  if (state.mode === "edited") {
    const input = line.createEl("textarea", { cls: "rca-title-review-input" });
    input.rows = 2;
    input.value = state.edited;
    input.addEventListener("input", () => {
      state.edited = input.value;
      onChange();
    });
    window.setTimeout(() => input.focus(), 0);
  } else if (state.mode === "converted") {
    for (const token of state.tokens) {
      if (token.original === undefined || !token.changed) {
        line.appendText(token.text);
        continue;
      }
      const restored = token.text === token.original;
      const word = line.createSpan({
        cls: `rca-title-word ${restored ? "is-restored" : "is-changed"}`,
        text: token.text,
        attr: { "aria-label": restored ? `Kept as “${token.original}”: click to use “${token.suggested}”` : `Changed from “${token.original}”: click to keep it` }
      });
      word.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        token.text = restored ? token.suggested : token.original;
        rerender();
      };
    }
  } else {
    line.appendText(state.original);
  }

  const tools = container.createDiv({ cls: "rca-lib-muted rca-title-review-tools" });
  if (state.converted && state.mode !== "edited") tools.createSpan({ text: `Original: ${state.original} · ` });
  const link = (text, action) => {
    const anchor = tools.createEl("a", { text, href: "#" });
    anchor.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      action();
      rerender();
    };
    return anchor;
  };
  if (state.mode === "edited") {
    link(state.converted ? `Back to ${caseName}` : "Undo edit", () => {
      state.mode = state.converted ? "converted" : "original";
    });
    return;
  }
  if (state.converted) {
    link(state.mode === "converted" ? "Keep original" : `Use ${caseName}`, () => {
      state.mode = state.mode === "converted" ? "original" : "converted";
    });
    tools.appendText(" · ");
  }
  link("Edit", () => {
    state.edited = reviewedTitle(state);
    state.mode = "edited";
  });
}
