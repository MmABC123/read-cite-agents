import { api, pairingCode } from "./api.js";

const input = document.getElementById("token");
const message = document.getElementById("message");

function say(text, kind = "") {
  message.textContent = text;
  message.className = kind;
  message.hidden = !text;
}

input.value = await pairingCode();

document.getElementById("show").onclick = (event) => {
  input.type = input.type === "password" ? "text" : "password";
  event.target.textContent = input.type === "password" ? "Show" : "Hide";
};

document.getElementById("save").onclick = async () => {
  const token = input.value.trim();
  await chrome.storage.local.set({ token });
  try {
    const ping = await api("/connector/ping", { token });
    say(ping.paired ? `Paired with Read Cite + Agents ${ping.version}.` : "Obsidian answered, but this code doesn't match. Copy it again from the settings.", ping.paired ? "ok" : "warn");
  } catch (error) {
    say(error.message, "warn");
  }
};
