import { Notice, Platform } from "obsidian";
import * as crypto from "crypto";

// A notice that stays while a long job runs, showing `title`, the current step and the time taken.
// → { update(step), close() }.
export function progressNotice(title) {
  const notice = new Notice("", 0);
  const started = Date.now();
  let step = "Starting…";
  const render = () => {
    const seconds = Math.floor((Date.now() - started) / 1000);
    notice.setMessage(`${title}\n${step} (${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")})`);
  };
  const tick = window.setInterval(render, 1000);
  render();
  return {
    update(text) {
      step = text;
      render();
    },
    close() {
      window.clearInterval(tick);
      notice.hide();
    }
  };
}

// Shows a vault file in the system's file manager, selected in its folder: Obsidian's own
// "Reveal in Finder" when it has it, else Electron's.
export const REVEAL_LABEL = Platform.isMacOS ? "Reveal in Finder" : "Show in system explorer";

export function revealInSystem(app, file) {
  if (typeof app.showInFolder === "function") void app.showInFolder(file.path);
  else window.require?.("electron")?.shell?.showItemInFolder(app.vault.adapter.getFullPath(file.path));
}

export async function copyTextToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    new Notice("Message copied.");
  } catch (error) {
    new Notice(`Could not copy message: ${error.message}`);
  }
}

export function summarizeApiError(detail) {
  try {
    const json = JSON.parse(detail);
    return (json.error && json.error.message) || json.message || json.code || detail;
  } catch {
    return detail.length > 500 ? `${detail.slice(0, 500)}...` : detail;
  }
}

export function throwIfAborted(signal) {
  if (signal && signal.aborted) throw createAbortError();
}

export function createAbortError() {
  const error = new Error("Indexing cancelled.");
  error.name = "AbortError";
  return error;
}

export function waitWithSignal(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    let timeout;
    const abort = () => {
      clearTimeout(timeout);
      reject(createAbortError());
    };
    timeout = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    if (!signal) return;
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}

export function stableId(input) {
  return crypto.createHash("sha1").update(input).digest("hex");
}
