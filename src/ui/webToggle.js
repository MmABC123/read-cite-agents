import { setIcon } from "obsidian";

// A switch shown next to a chat's input, whose state is a setting (`settingKey`), so each chat
// remembers it. `labels`: { on, off } descriptions for screen readers and the tooltip; `onChange`
// runs after a click. → { isOn() }.
export function settingToggle(container, plugin, settingKey, { icon, text, labels, onChange = null }) {
  const button = container.createEl("button", { cls: "rca-web-toggle" });
  setIcon(button.createSpan({ cls: "rca-web-toggle-icon" }), icon);
  button.createSpan({ cls: "rca-web-toggle-label", text });
  const isOn = () => Boolean(plugin.settings[settingKey]);
  const update = () => {
    const on = isOn();
    button.toggleClass("is-active", on);
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", on ? labels.on : labels.off);
  };
  button.onclick = async () => {
    plugin.settings[settingKey] = !isOn();
    await plugin.saveSettings();
    update();
    onChange?.(isOn());
  };
  update();
  return { isOn };
}

// The web-search switch.
export function webSearchToggle(container, plugin, settingKey) {
  return settingToggle(container, plugin, settingKey, {
    icon: "globe",
    text: "Web",
    labels: {
      on: "Web search on: the AI may search the web and read pages. Click to turn off.",
      off: "Web search off: the AI answers without the web. Click to let it search."
    }
  });
}
