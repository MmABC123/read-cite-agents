import { addIcon } from "obsidian";

// The Read Cite + Agents logo (a page with a folded corner and a quotation mark), drawn on the
// 24-unit grid of assets/logo.svg. Obsidian's addIcon wraps it in a 0 0 100 100 viewBox, so it is
// scaled up; the stroke width is left to Obsidian's --icon-stroke, as for its own Lucide icons.
export const RCA_ICON = "rca-logo";

const PATHS = [
  "M14 3H6.5A1.5 1.5 0 0 0 5 4.5V19.5A1.5 1.5 0 0 0 6.5 21H17.5A1.5 1.5 0 0 0 19 19.5V8Z",
  "M14 3V8H19",
  "M10 12.5C9 12.8 8.5 13.6 8.5 14.6V16.5H10.5V14.5H9.2",
  "M15 12.5C14 12.8 13.5 13.6 13.5 14.6V16.5H15.5V14.5H14.2"
];

export function registerRcaIcon() {
  const paths = PATHS.map((d) => `<path d="${d}"/>`).join("");
  addIcon(RCA_ICON, `<g transform="scale(4.1666667)" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`);
}
