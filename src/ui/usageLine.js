import { modelText } from "../ai/chatModel.js";
import { AI_PROVIDERS } from "../ai/providers.js";
import { describeUsage } from "../ai/usage.js";

// The line under an answer: a small bar for how much of the AI's context the largest prompt took,
// then the model that wrote it (ai/chatModel.js modelUsed; answers saved before it was kept have none),
// the calls and the tokens (see ai/usage.js). Hover for the details.
export function renderUsageLine(container, usage, model = null) {
  const { share, text, title } = describeUsage(usage);
  const line = container.createDiv({ cls: "rca-usage", attr: { title: model ? `Answered by ${model.model} (${AI_PROVIDERS[model.provider]?.label || model.provider}${model.effort ? `, ${model.effort} effort` : ""}).\n${title}` : title } });
  const bar = line.createSpan({ cls: `rca-usage-bar${share > 0.8 ? " is-high" : ""}` });
  bar.createSpan({ cls: "rca-usage-fill" }).setCssStyles({ width: `${Math.max(2, Math.round(share * 100))}%` });
  const words = line.createSpan();
  if (model) words.createSpan({ cls: "rca-usage-model", text: `${modelText(model)} · ` });
  words.createSpan({ text });
  return line;
}
