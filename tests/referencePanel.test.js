// The reference panel's tabs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ItemView } from "obsidian";
import { ReferencePanelView } from "../src/literature/referencePanel.js";

function panel() {
  const view = new ReferencePanelView({}, { app: {}, isEnabled: () => true });
  view.render = () => {};
  view.chat.focus = () => {};
  return view;
}

test("a tab chosen while the panel loads isn't undone by its saved state", async () => {
  // A sidebar panel not shown since Obsidian started loads when revealed; its saved state
  // (here Info) can arrive after "Ask about this passage" has chosen Ask.
  const original = ItemView.prototype.setState;
  let loaded;
  ItemView.prototype.setState = () => new Promise((resolve) => (loaded = resolve));
  try {
    const view = panel();
    const restoring = view.setState({ tab: "info" }, {});
    view.showTab("ask");
    loaded();
    await restoring;
    assert.equal(view.tab, "ask");
  } finally {
    ItemView.prototype.setState = original;
  }
});

test("the saved tab is used when none was chosen, and an unknown one is ignored", async () => {
  const view = panel();
  await view.setState({ tab: "annotations" }, {});
  assert.equal(view.tab, "annotations");
  await view.setState({ tab: "nonsense" }, {});
  assert.equal(view.tab, "annotations");
});
