// Quoting an earlier answer in a chat (Ask this paper and the Agent): the researcher selects part of
// an answer and chooses "Ask about this", or "Reply to this answer" for the whole of it. The quote
// sits above the input until the next question is sent, and is kept on that question as
// `replyTo: { answer, text, whole }`, saved with the conversation:
//
//   answer  the answer's number in the conversation (1 for the first answer, and so on)
//   text    the quoted words (the whole answer for a reply to all of it)
//   whole   true when the whole answer is quoted
//
// The model is told which answer the question follows up and gets the quoted words, so it answers
// about that part. The answers in the conversation it is given carry their numbers ("You (answer 2):").

// Longer quotes (a whole long answer) are cut for the prompt; the conversation still has the answer.
export const MAX_REPLY_QUOTE_CHARS = 4000;

// Each message's answer number: 1, 2, … for the answers in order, null for the questions.
export function answerNumbers(messages) {
  let count = 0;
  return (messages || []).map((message) => (message?.role === "assistant" ? (count += 1) : null));
}

// The messages, with each answer's number as `answer` (copies; the messages are not changed).
export function numberAnswers(messages) {
  const numbers = answerNumbers(messages);
  return (messages || []).map((message, index) => (numbers[index] ? { ...message, answer: numbers[index] } : message));
}

// Selected or copied text → the quote: spaces and blank lines tidied.
export function cleanQuote(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// A selection that starts or ends inside a word takes the whole word: the position where the word
// around `index` in `text` starts (wordStart) or ends (wordEnd). Letters and digits of alphabetic
// scripts only: Chinese has no spaces between words, so a selection there is kept as it is.
const WORD_CHAR = /[A-Za-z0-9\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
const inWord = (text, index) => index > 0 && index < text.length && WORD_CHAR.test(text[index - 1]) && WORD_CHAR.test(text[index]);

export function wordStart(text, index) {
  let at = index;
  if (!inWord(text, at)) return at;
  while (at > 0 && WORD_CHAR.test(text[at - 1])) at -= 1;
  return at;
}

export function wordEnd(text, index) {
  let at = index;
  if (!inWord(text, at)) return at;
  while (at < text.length && WORD_CHAR.test(text[at])) at += 1;
  return at;
}

// → { answer, text, whole }, or null without an answer number or text.
export function makeReplyQuote(answer, text, { whole = false } = {}) {
  const quote = cleanQuote(text);
  if (!Number.isInteger(answer) || answer < 1 || !quote) return null;
  return { answer, text: quote, whole: Boolean(whole) };
}

// A label for the quote, in the question and above the input: "Answer 2" / "Answer 2 (whole)".
export function replyQuoteLabel(replyTo) {
  return `Answer ${replyTo.answer}${replyTo.whole ? " (whole)" : ""}`;
}

// The quote in a saved conversation or research note: a callout titled "Re: Answer 2".
export function replyQuoteNote(replyTo) {
  return [`> [!quote] Re: ${replyQuoteLabel(replyTo)}`, ...String(replyTo.text).split("\n").map((line) => `> ${line}`)].join("\n");
}

// The quote as it shows in the chat: a whole answer's Markdown (bold, headings, citations in
// brackets) as plain text. The model gets the quote as it is.
export function quotePreview(text) {
  return String(text || "")
    .replace(/\s*\[[^[\]]*\bpp?\.\s*\d+[^[\]]*\](?!\()/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, "$1$2")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function limited(text, max) {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// The question for the model: what it follows up, the quoted words, then the question itself.
export function questionWithReplyQuote(question, replyTo) {
  const asked = String(question || "").trim();
  if (!replyTo?.text) return asked;
  const quote = limited(String(replyTo.text), MAX_REPLY_QUOTE_CHARS).split("\n").map((line) => `> ${line}`).join("\n");
  const intro = replyTo.whole
    ? `The researcher is replying to your answer ${replyTo.answer} in this conversation (quoted in full below). Their question follows up that answer.`
    : `The researcher is following up on part of your answer ${replyTo.answer} in this conversation. They quoted these words from it, and their question is about them: answer about what these words say and mean in that answer, not about the topic in general.`;
  return [intro, `Quoted from your answer ${replyTo.answer}:`, quote, `Their question:\n${asked}`].join("\n\n");
}

// One message of the conversation as the model is given it. `you`: what the answers are labelled
// ("You", "Assistant"); `max`: messages longer than this are cut.
export function historyLine(message, { you = "You", max = Infinity } = {}) {
  const content = limited(String(message.content || ""), max);
  if (message.role === "user") {
    const reply = message.replyTo?.text
      ? ` (following up your answer ${message.replyTo.answer}${message.replyTo.whole ? "" : `, about “${limited(message.replyTo.text.replace(/\s+/g, " "), 200)}”`})`
      : "";
    return `Researcher${reply}: ${content}`;
  }
  return `${you}${message.answer ? ` (answer ${message.answer})` : ""}: ${content}`;
}
