import { Notice } from "obsidian";

// Work in progress, shown the same way everywhere: the turning ring (.rca-spinner in styles.css;
// the browser extension and the Word add-in draw the same one) before what is being done, buttons
// that can't be pressed twice while they work, and the time taken for long work.

export function spinner(parent) {
  return parent.createSpan({ cls: "rca-spinner", attr: { "aria-hidden": "true" } });
}

// `el` shows the ring and `text`.
export function showBusy(el, text) {
  el.empty();
  spinner(el);
  el.appendText(text);
}

// `el` shows `text` alone again.
export function showDone(el, text) {
  el.empty();
  el.setText(text);
}

// The button shows the ring and `text`, and can't be pressed, until the returned function is called
// with the label to show then (its own by default).
export function busyButton(button, text) {
  const label = button.textContent;
  const wasDisabled = button.disabled;
  button.disabled = true;
  button.addClass("is-busy");
  showBusy(button, text);
  return (after = label) => {
    button.removeClass("is-busy");
    showDone(button, after);
    button.disabled = wasDisabled;
  };
}

// The time since `started` (ms), as "0:12".
export function elapsed(started, now = Date.now()) {
  const seconds = Math.max(0, Math.floor((now - started) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

// A notice that stays while a long job runs: the ring, the text set with set(text), and a Stop link
// when `onStop` is given. Built once, so the ring keeps turning while the text changes.
// → { set(text), hide() }.
export function workNotice(onStop = null) {
  const notice = new Notice("", 0);
  const fragment = activeDocument.createDocumentFragment();
  const ring = activeDocument.createElement("span");
  ring.className = "rca-spinner";
  ring.setAttribute("aria-hidden", "true");
  const text = activeDocument.createElement("span");
  fragment.append(ring, text);
  if (onStop) {
    const stop = activeDocument.createElement("a");
    stop.textContent = "Stop";
    stop.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onStop();
    });
    fragment.append(stop);
  }
  notice.setMessage(fragment);
  return {
    set(message) {
      text.textContent = onStop ? `${message}\n` : message;
    },
    hide() {
      notice.hide();
    }
  };
}
