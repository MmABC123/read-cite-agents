import { Notice, Platform } from "obsidian";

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

// Throws the AbortError that Stop leaves behind, if `signal` has been aborted.
export function throwIfAborted(signal) {
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
}
