// Catches identifiers used without an import (esbuild would silently treat them as globals).
import globals from "globals";

export default [
  {
    files: ["src/**/*.js", "tests/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      // Obsidian's globals for the window in front (popout windows have their own document).
      globals: { ...globals.browser, ...globals.node, activeDocument: "readonly", activeWindow: "readonly" }
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["warn", { args: "none" }]
    }
  },
  // The browser extension: module scripts in the extension's pages, with the chrome.* API.
  {
    files: ["integrations/browser/extension/**/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.browser, chrome: "readonly" }
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["error", { args: "none" }]
    }
  },
  // The Word task pane: plain browser scripts sharing one page, so a function that was removed or
  // never defined is caught here rather than when a button is clicked in Word.
  {
    files: ["integrations/word/*.js"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "script",
      globals: { ...globals.browser, Office: "readonly", Word: "readonly", CSL: "readonly", fflate: "readonly" }
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["error", { args: "none", vars: "local" }]
    }
  }
];
