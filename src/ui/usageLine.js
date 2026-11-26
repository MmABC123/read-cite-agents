import { describeUsage } from "../ai/usage.js";

// The line under an answer: a small bar for how much of the AI's context the largest prompt took,
// then the calls and tokens (see ai/usage.js). Hover for the details.
export function renderUsageLine(container, usage, contextWindow) {
  const { share, text, title } = describeUsage(usage, contextWindow);
  const line = container.createDiv({ cls: "rca-usage", attr: { title } });
  const bar = line.createSpan({ cls: `rca-usage-bar${share > 0.8 ? " is-high" : ""}` });
  bar.createSpan({ cls: "rca-usage-fill" }).setCssStyles({ width: `${Math.max(2, Math.round(share * 100))}%` });
  line.createSpan({ text });
  return line;
}
