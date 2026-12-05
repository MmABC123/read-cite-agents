// The Read Cite + Agents plugin's local server (src/connector/server.js), reachable only from this
// computer while Obsidian is running.
export const SERVER = "http://127.0.0.1:23122";

export async function pairingCode() {
  const { token = "" } = await chrome.storage.local.get("token");
  return token;
}

// → the JSON answer; throws an Error with the plugin's message (error.status set) otherwise.
export async function api(path, { method = "GET", body = null, token = null } = {}) {
  const code = token ?? (await pairingCode());
  let response;
  try {
    response = await fetch(`${SERVER}${path}`, {
      method,
      headers: { "X-RCA-Token": code, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw Object.assign(new Error("Can't reach Read Cite + Agents. Is Obsidian open, with the Browser extension option on and a pairing code made?"), { status: 0 });
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(answer.error || `HTTP ${response.status}`), { status: response.status });
  return answer;
}
