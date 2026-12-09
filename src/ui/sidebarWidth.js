import { VIEW_TYPE_AGENT, VIEW_TYPE_REFERENCE_PANEL } from "../constants.js";

// While the reference panel or the Agent is the visible tab of a sidebar, the sidebar can't be dragged
// narrower than their layout needs (styles.css, .rca-wide-sidebar). A class set here rather than a CSS
// :has() selector, which the browser would re-check on every change in the workspace.
const WIDE_VIEWS = [VIEW_TYPE_REFERENCE_PANEL, VIEW_TYPE_AGENT];
const WIDE_CLASS = "rca-wide-sidebar";

export function trackSidebarWidth(plugin) {
  const { workspace } = plugin.app;
  const sidebars = () => [workspace.leftSplit, workspace.rightSplit].map((split) => split?.containerEl).filter(Boolean);
  const update = () => {
    for (const el of sidebars()) {
      // A tab group hides the leaves of its other tabs with display: none.
      const shown = [...el.querySelectorAll(".workspace-tab-container > .workspace-leaf > .workspace-leaf-content")]
        .some((content) => WIDE_VIEWS.includes(content.dataset.type) && content.parentElement.style.display !== "none");
      el.toggleClass(WIDE_CLASS, shown);
    }
  };
  workspace.onLayoutReady(update);
  plugin.registerEvent(workspace.on("layout-change", update));
  plugin.registerEvent(workspace.on("active-leaf-change", update));
  plugin.register(() => {
    for (const el of sidebars()) el.removeClass(WIDE_CLASS);
  });
}
