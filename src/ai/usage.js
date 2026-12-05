// How much of the AI's context an answer used. Each AI call reports its tokens: exactly when the
// CLI says (Claude Code's `usage`, and the model's context window in `modelUsage`), otherwise
// estimated from the prompt and the answer. An answer's usage adds up its calls: how many,
// the tokens in and out in all, and the largest prompt, which is what has to fit the context.

// Rough token count: a CJK character is about one token, other text about four characters a token.
export function estimateTokens(text) {
  const value = String(text || "");
  const cjk = (value.match(/[㐀-鿿豈-﫿]/g) || []).length;
  return Math.ceil(cjk + (value.length - cjk) / 4);
}

// One call → { input, output, exact, contextWindow }.
export function callUsage(payload, prompt) {
  const usage = payload?.usage;
  if (usage && Number.isFinite(Number(usage.input_tokens))) {
    const model = payload.modelUsage ? Object.values(payload.modelUsage)[0] : null;
    return {
      input: Number(usage.input_tokens) + Number(usage.cache_read_input_tokens || 0) + Number(usage.cache_creation_input_tokens || 0),
      output: Number(usage.output_tokens || 0),
      exact: true,
      contextWindow: Number(model?.contextWindow) || null
    };
  }
  const answer = payload?.result || (payload?.structured_output ? JSON.stringify(payload.structured_output) : "");
  return { input: estimateTokens(prompt), output: estimateTokens(answer), exact: false, contextWindow: null };
}

// An answer's calls, added up as they come: meter.add(callUsage(…)); meter.total() →
// { calls, input, output, peak, exact, contextWindow }.
export function usageMeter() {
  const total = { calls: 0, input: 0, output: 0, peak: 0, exact: true, contextWindow: null };
  return {
    add(call) {
      total.calls += 1;
      total.input += call.input;
      total.output += call.output;
      total.peak = Math.max(total.peak, call.input);
      total.exact = total.exact && call.exact;
      total.contextWindow = call.contextWindow || total.contextWindow;
    },
    total: () => ({ ...total })
  };
}

function short(tokens) {
  return tokens >= 1000 ? `${Math.round(tokens / 100) / 10}k`.replace(/\.0k$/, "k") : String(tokens);
}

// → { share (0–1 of the context the largest prompt took), text, title } for the line under an answer.
// `contextWindow` is assumed when the AI didn't report one.
export const AI_CONTEXT_WINDOW = 200000;
export function describeUsage(total, contextWindow = AI_CONTEXT_WINDOW) {
  const window = total.contextWindow || contextWindow;
  const approx = total.exact ? "" : "≈";
  const share = window ? Math.min(1, total.peak / window) : 0;
  const text = `${approx}${short(total.peak)} / ${short(window)} context (${Math.round(share * 100)}%) · ${total.calls} AI ${total.calls === 1 ? "call" : "calls"} · ${approx}${short(total.input)} in, ${short(total.output)} out`;
  const title = [
    `The largest prompt sent for this answer was ${approx}${total.peak} tokens, of a ${window}-token context${total.contextWindow ? " (reported by the AI)" : " (assumed: the AI did not report it)"}.`,
    `${total.calls} AI ${total.calls === 1 ? "call" : "calls"}: ${approx}${total.input} tokens in and ${approx}${total.output} out in all.`,
    total.exact ? "Counts reported by the AI." : "Estimated from the text (the AI did not report its counts)."
  ].join("\n");
  return { share, text, title };
}
