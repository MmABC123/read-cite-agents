import { createHash, createPublicKey, randomBytes, randomUUID, verify } from "crypto";
import { promises as fs } from "fs";
import * as http from "http";
import * as path from "path";

// "Sign in with ChatGPT" (OpenAI's token sharing for open-source, locally run apps): the researcher
// signs in with their ChatGPT account in the browser, and the AI features run on their ChatGPT plan
// through OpenAI's Responses API. Nothing to install, and the model gets no tools at all, only the
// web search a chat's web switch turns on.
//
// Sign-in (developers.openai.com/siwc/token-sharing-open-source/sign-in): OAuth with PKCE in the
// system browser, back to a listener on 127.0.0.1. The first sign-in registers this install
// (client_id dynamic_agent_client, with a host id that stays with this computer) and the callback
// carries the issued client id, kept for every later sign-in. Plan usage needs the
// chatgpt.tokens.use.direct scope. Access tokens last an hour; the refresh token is replaced on
// every refresh and lasts 30 days from it.
//
// The credentials are secrets: they are kept in Obsidian's keychain (app.secretStorage, encrypted by
// the system) or, without one, in a file only the user can read, outside the vault. Never in the
// plugin's settings, which sync with the vault.
//
// An API key (ApiKeyAccount, below) is the other way to the same kind of request: paid per use on
// the user's OpenAI or OpenRouter account instead of their ChatGPT plan. OpenRouter serves OpenAI's
// Responses API too (openrouter.ai/docs/api_reference/responses), so requests are the same but for
// the address and the web search tool. The key is kept the same way as the sign-in.

export const CHATGPT_AUTH = "https://auth.openai.com/api/accounts/authorize";
export const CHATGPT_TOKEN = "https://auth.openai.com/api/accounts/oauth/token";
export const CHATGPT_REVOKE = "https://auth.openai.com/api/accounts/oauth/revoke";
export const CHATGPT_JWKS = "https://auth.openai.com/.well-known/jwks.json";
export const CHATGPT_ISSUER = "https://auth.openai.com";
export const OPENAI_API = "https://api.openai.com/v1";
export const MANAGE_USAGE_URL = "https://chatgpt.com/settings/usage";
export const OPENROUTER_API = "https://openrouter.ai/api/v1";
export const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const APP_NAME = "Read Cite + Agents";
const CALLBACK_PATH = "/auth/callback";
const PREFERRED_PORT = 1455;
const SIGN_IN_TIMEOUT = 10 * 60 * 1000;
const SECRET_ID = "rca-chatgpt";

// The services an API key can be for: where requests go, the web search tool there, and the pages
// to make a key, see usage and add credit.
export const API_KEY_SERVICES = {
  openai: {
    label: "OpenAI",
    apiBase: OPENAI_API,
    webTool: { type: "web_search" },
    // Its text models (the list also has embeddings, speech, images and moderation); a key is needed.
    usableModel: (model) => /^(gpt-|o\d|chatgpt-)/.test(model.id) && !/(audio|realtime|transcribe|tts|image|search|embedding)/.test(model.id),
    secretId: "rca-openai-api-key",
    file: "openai.json",
    keysUrl: "https://platform.openai.com/api-keys",
    usageUrl: "https://platform.openai.com/usage",
    billingUrl: "https://platform.openai.com/settings/organization/billing"
  },
  openrouter: {
    label: "OpenRouter",
    apiBase: OPENROUTER_API,
    webTool: { type: "openrouter:web_search" },
    // The models that take a JSON schema, which the Agent needs; the list is public.
    usableModel: (model) => (model.supported_parameters || []).includes("structured_outputs") && !model.id.endsWith(":batch"),
    publicModels: true,
    secretId: "rca-openrouter-api-key",
    file: "openrouter.json",
    keysUrl: "https://openrouter.ai/settings/keys",
    usageUrl: "https://openrouter.ai/activity",
    billingUrl: "https://openrouter.ai/settings/credits"
  }
};

const base64url = (buffer) => Buffer.from(buffer).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomToken = (bytes = 32) => base64url(randomBytes(bytes));
const form = (fields) => new URLSearchParams(Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null)));

// The accounts the plugin set up on load (main.js), by provider id ("chatgpt", "openai"), for runAiCli.
const accounts = new Map();
export function setAiAccount(id, account) {
  accounts.set(id, account);
}
export function aiAccount(id) {
  const account = accounts.get(id);
  if (!account) throw new Error(`${API_KEY_SERVICES[id]?.label || "ChatGPT"} isn't set up.`);
  return account;
}

// --- storage -------------------------------------------------------------------------------------

// The record: { hostId, clientId, account: { email, subject }, session: { idToken, accessToken,
// refreshToken, expiresAt, scopes } }. Signing out removes the session only: the host id and the
// issued client id stay for the next sign-in, as OpenAI asks.
// The API key's record is { apiKey }, under its own id or file name.
export function keychainStore(secretStorage, id = SECRET_ID) {
  return {
    kind: "keychain",
    async load() {
      const text = secretStorage.getSecret(id);
      return text ? JSON.parse(text) : null;
    },
    async save(record) {
      secretStorage.setSecret(id, JSON.stringify(record));
    }
  };
}

export function fileStore(directory, name = "chatgpt.json") {
  const file = path.join(directory, name);
  return {
    kind: "file",
    async load() {
      try {
        return JSON.parse(await fs.readFile(file, "utf8"));
      } catch {
        return null;
      }
    },
    async save(record) {
      await fs.mkdir(directory, { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      await fs.writeFile(temporary, JSON.stringify(record), { mode: 0o600 });
      await fs.rename(temporary, file);
    }
  };
}

// --- tokens --------------------------------------------------------------------------------------

function jwtParts(token) {
  const [header, payload, signature] = String(token || "").split(".");
  if (!header || !payload || !signature) throw new Error("The sign-in returned an invalid ID token.");
  return {
    header: JSON.parse(Buffer.from(header, "base64url").toString("utf8")),
    claims: JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
    signed: `${header}.${payload}`,
    signature: Buffer.from(signature, "base64url")
  };
}

// Checks the ID token's signature (OpenAI's published keys), issuer, audience, expiry and nonce,
// and returns its claims.
export async function verifyIdToken(token, { clientId, nonce, fetchImpl, now = Date.now() }) {
  const { header, claims, signed, signature } = jwtParts(token);
  if (header.alg !== "RS256") throw new Error(`The sign-in's ID token uses ${header.alg}, which isn't expected.`);
  const response = await fetchImpl(CHATGPT_JWKS);
  if (!response.ok) throw new Error(`Could not fetch OpenAI's signing keys (HTTP ${response.status}).`);
  const { keys = [] } = await response.json();
  const jwk = keys.find((key) => key.kid === header.kid) || (keys.length === 1 ? keys[0] : null);
  if (!jwk) throw new Error("The sign-in's ID token was signed with an unknown key.");
  if (!verify("RSA-SHA256", Buffer.from(signed), createPublicKey({ key: jwk, format: "jwk" }), signature)) throw new Error("The sign-in's ID token has an invalid signature.");
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== CHATGPT_ISSUER) throw new Error("The sign-in's ID token is from an unexpected issuer.");
  if (!audience.includes(clientId)) throw new Error("The sign-in's ID token is for another app.");
  if (claims.exp && claims.exp * 1000 < now - 60000) throw new Error("The sign-in's ID token has expired. Try again.");
  if (nonce && claims.nonce !== nonce) throw new Error("The sign-in didn't match this attempt. Try again.");
  return claims;
}

const scopesOf = (value) => String(value || "").split(/[\s+]+/).filter(Boolean);

function sessionFrom(token, previous = null) {
  return {
    idToken: token.id_token || previous?.idToken || "",
    accessToken: token.access_token,
    refreshToken: token.refresh_token || previous?.refreshToken || "",
    expiresAt: Date.now() + Number(token.expires_in || 3600) * 1000,
    scopes: token.scope ? scopesOf(token.scope) : previous?.scopes || []
  };
}

// Refresh errors that mean the sign-in is over and the user has to sign in again.
const ENDED = new Set(["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"]);

// A fetch for the account's own requests (token, revoke, signing keys, models) through Obsidian's
// requestUrl, which CORS doesn't bind: OpenAI's signing keys (CHATGPT_JWKS) come without a CORS
// header, so a browser fetch from Obsidian fails there with "Failed to fetch". Streamed answers keep
// the browser's fetch, which api.openai.com allows.
export function fetchVia(requestUrl) {
  return async (url, { method = "GET", headers = {}, body } = {}) => {
    const response = await requestUrl({ url, method, headers, body: body === undefined ? undefined : String(body), throw: false });
    return { ok: response.status >= 200 && response.status < 300, status: response.status, json: async () => JSON.parse(response.text), text: async () => response.text };
  };
}

// --- the account ---------------------------------------------------------------------------------

export class ChatGptAccount {
  // store: keychainStore or fileStore. openUrl(url) opens the system browser. fetchImpl: requests
  // through Obsidian (fetchVia(requestUrl)), which isn't held to the page's CORS rules.
  constructor({ store, openUrl, fetchImpl }) {
    this.store = store;
    this.openUrl = openUrl;
    this.fetch = fetchImpl;
    this.refreshing = null;
    this.listeners = new Set();
  }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async record() {
    return (await this.store.load()) || {};
  }

  async save(record) {
    await this.store.save(record);
    for (const listener of this.listeners) listener();
  }

  // → { email, planUsage } while signed in, else null.
  async status() {
    const { account, session } = await this.record();
    if (!session?.refreshToken) return null;
    return { email: account?.email || "", planUsage: session.scopes.includes(PLAN_SCOPE) };
  }

  // Opens the browser to sign in, waits for it (until `signal` aborts or ten minutes pass) and keeps
  // the credentials. → { email, planUsage }.
  async signIn({ signal } = {}) {
    const record = await this.record();
    const hostId = record.hostId || `urn:uuid:${randomUUID()}`;
    if (!record.hostId) await this.save({ ...record, hostId });
    const verifier = randomToken();
    const state = randomToken(16);
    const nonce = randomToken(16);
    const { server, redirectUri } = await listen();
    try {
      const returning = Boolean(record.clientId);
      const query = form({
        client_id: record.clientId || "dynamic_agent_client",
        agent_name_hint: returning ? undefined : APP_NAME,
        ext_agent_host_id: hostId,
        response_type: "code",
        redirect_uri: redirectUri,
        scope: SCOPES,
        resource: OPENAI_API,
        state,
        nonce,
        code_challenge_method: "S256",
        code_challenge: base64url(createHash("sha256").update(verifier).digest()),
        login_hint: returning ? record.account?.email : undefined
      });
      const callback = waitForCallback(server, signal);
      this.openUrl(`${CHATGPT_AUTH}?${query}`);
      const params = await callback;
      if (params.state !== state) throw new Error("The sign-in didn't match this attempt. Try again.");
      // The registration's client id, kept as soon as it comes back: if the rest of this sign-in
      // fails, the next one reuses it instead of registering Read Cite + Agents a second time.
      if (!returning && params.client_id) await this.save({ ...record, hostId, clientId: params.client_id });
      if (params.error) throw new Error(params.error === "access_denied" ? "Sign-in was cancelled." : `Sign-in failed: ${params.error_description || params.error}.`);
      if (returning && params.client_id && params.client_id !== record.clientId) throw new Error("The sign-in came back for a different app registration. Try again.");
      const clientId = returning ? record.clientId : params.client_id;
      if (!clientId) throw new Error("ChatGPT didn't finish registering Read Cite + Agents. Try again.");
      const response = await this.fetch(CHATGPT_TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form({ grant_type: "authorization_code", client_id: clientId, code: params.code, code_verifier: verifier, redirect_uri: redirectUri, resource: OPENAI_API })
      });
      const token = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(`Sign-in failed: ${token.error_description || token.error || `HTTP ${response.status}`}.`);
      const claims = await verifyIdToken(token.id_token, { clientId, nonce, fetchImpl: this.fetch });
      const session = sessionFrom({ ...token, scope: token.scope || params.scope });
      await this.save({ hostId, clientId, account: { email: claims.email || "", subject: claims.sub }, session });
      return { email: claims.email || "", planUsage: session.scopes.includes(PLAN_SCOPE) };
    } finally {
      server.close();
    }
  }

  // Revokes the refresh token and forgets the session. → { revoked } (false when OpenAI couldn't be
  // reached: the user can disconnect the app in ChatGPT's settings).
  async signOut() {
    const record = await this.record();
    let revoked = !record.session?.refreshToken;
    if (!revoked) {
      try {
        const response = await this.fetch(CHATGPT_REVOKE, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form({ token: record.session.refreshToken, token_type_hint: "refresh_token", client_id: record.clientId })
        });
        revoked = response.ok;
      } catch {
        revoked = false;
      }
    }
    await this.save({ hostId: record.hostId, clientId: record.clientId, account: record.account });
    return { revoked };
  }

  // A valid access token, refreshed when it is about to expire (one refresh at a time).
  async accessToken() {
    const record = await this.record();
    const { session } = record;
    if (!session?.refreshToken) throw chatGptError("Not signed in to ChatGPT. Use Continue with ChatGPT in Settings → Read Cite + Agents → AI.", "signed_out");
    if (!session.scopes.includes(PLAN_SCOPE)) throw chatGptError("Using your ChatGPT plan isn't allowed for Read Cite + Agents. Sign out and continue with ChatGPT again, and allow plan usage.", "no_plan_usage");
    if (Date.now() < session.expiresAt - 120000) return session.accessToken;
    if (!this.refreshing) this.refreshing = this.refresh(record).finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  async refresh(record) {
    const response = await this.fetch(CHATGPT_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form({ grant_type: "refresh_token", client_id: record.clientId, refresh_token: record.session.refreshToken, resource: OPENAI_API })
    });
    const token = await response.json().catch(() => ({}));
    if (!response.ok) {
      const code = token.error?.code || token.error || "";
      if (ENDED.has(code)) {
        await this.save({ hostId: record.hostId, clientId: record.clientId, account: record.account });
        throw chatGptError("Your ChatGPT sign-in has ended. Continue with ChatGPT again in Settings → Read Cite + Agents → AI.", "signed_out");
      }
      throw chatGptError(`Could not renew the ChatGPT sign-in: ${token.error_description || code || `HTTP ${response.status}`}.`, code || "refresh_failed");
    }
    const session = sessionFrom(token, record.session);
    await this.save({ ...record, session });
    return session.accessToken;
  }

  // The models this account may use, in OpenAI's order: [{ id, name }].
  async models() {
    const response = await this.fetch(`${OPENAI_API}/models`, { headers: { Authorization: `Bearer ${await this.accessToken()}` } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw await responseError(response, data);
    return (data.models || data.data || [])
      .filter((model) => !model.visibility || model.visibility === "list")
      .map((model) => ({ id: model.slug || model.id, name: model.display_name || model.slug || model.id }));
  }
}

// An API key for OpenAI or OpenRouter (API_KEY_SERVICES): the same requests as the ChatGPT plan,
// paid per use on the user's account there.
export class ApiKeyAccount {
  // service: an API_KEY_SERVICES entry. fetchImpl: the fallback for a streamed request that fails
  // (chatGptRespond).
  constructor({ service, store, fetchImpl = null }) {
    this.service = service;
    this.label = service.label;
    this.apiBase = service.apiBase;
    this.webTool = service.webTool;
    this.store = store;
    this.fetch = fetchImpl;
  }

  async key() {
    return String((await this.store.load())?.apiKey || "");
  }

  // → { keyEnd } (the key's last four characters) once a key is saved, else null.
  async status() {
    const key = await this.key();
    return key ? { keyEnd: key.slice(-4) } : null;
  }

  // Keeps a key, after a light check of its shape (OpenAI's and OpenRouter's keys start with "sk-").
  async setKey(value) {
    const key = String(value || "").trim();
    if (!/^sk-[A-Za-z0-9_-]{8,}$/.test(key)) throw new Error(`That doesn't look like an ${this.label} API key. Keys start with "sk-"; create one at ${this.service.keysUrl.replace(/^https:\/\//, "")}.`);
    await this.store.save({ apiKey: key });
  }

  async removeKey() {
    await this.store.save({});
  }

  // The models this service offers that the plugin can use, by ID: [{ id, name }]. Empty without a
  // key where the list needs one.
  async models() {
    const key = await this.key();
    if (!this.fetch || (!key && !this.service.publicModels)) return [];
    const response = await this.fetch(`${this.apiBase}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw await responseError(response, data, this.label);
    return (data.data || [])
      .filter(this.service.usableModel)
      .map((model) => ({ id: model.id, name: model.name || model.id }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  async accessToken() {
    const key = await this.key();
    if (!key) throw chatGptError(`No ${this.label} API key yet. Enter one in Settings → Read Cite + Agents → AI.`, "no_api_key");
    return key;
  }
}

// Listens on 127.0.0.1 (1455 when free, else any port) for the browser's return.
function listen() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    const ready = () => resolve({ server, redirectUri: `http://127.0.0.1:${server.address().port}${CALLBACK_PATH}` });
    server.once("error", (error) => {
      if (error.code !== "EADDRINUSE") return reject(error);
      server.once("error", reject);
      server.listen(0, "127.0.0.1", ready);
    });
    server.listen(PREFERRED_PORT, "127.0.0.1", ready);
  });
}

const PAGE = (message) => `<!doctype html><meta charset="utf-8"><title>Read Cite + Agents</title><body style="font-family:system-ui;margin:3em"><p>${message}</p></body>`;

function waitForCallback(server, signal) {
  return new Promise((resolve, reject) => {
    const finish = (settle, value) => {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      settle(value);
    };
    const onAbort = () => finish(reject, new DOMException("Sign-in cancelled", "AbortError"));
    const timer = window.setTimeout(() => finish(reject, new Error("Sign-in timed out. Try again.")), SIGN_IN_TIMEOUT);
    signal?.addEventListener("abort", onAbort, { once: true });
    server.on("request", (request, response) => {
      const url = new URL(request.url, "http://127.0.0.1");
      if (url.pathname !== CALLBACK_PATH) {
        response.writeHead(404).end();
        return;
      }
      const params = Object.fromEntries(url.searchParams);
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE(params.error ? "Sign-in didn't finish. You can close this tab." : "Signed in to Read Cite + Agents. You can close this tab and go back to Obsidian."));
      finish(resolve, params);
    });
  });
}

// --- requests ------------------------------------------------------------------------------------

function chatGptError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

// What OpenAI's error codes for plan usage, and for API keys, mean to the user. `label` names the
// AI in the words: "ChatGPT" (the plan) or "OpenAI" (an API key).
export function describeChatGptError(code, detail = "", label = "ChatGPT") {
  const service = Object.values(API_KEY_SERVICES).find((entry) => entry.label === label) || API_KEY_SERVICES.openai;
  switch (code) {
    case "invalid_api_key":
    case 401:
      return `${service.label} didn't accept the API key. Check it in Settings → Read Cite + Agents → AI.`;
    case "insufficient_quota":
    case 402:
      return `Your ${service.label} account is out of credit or over its spending limit. Billing: ${service.billingUrl}`;
    case "rate_limit_exceeded":
    case 429:
      return `${service.label}'s rate limit for your account was reached. Try again in a minute.`;
    case "model_not_found":
      return `${label}: ${detail || "this model isn't available"}. Choose another model in Settings → Read Cite + Agents → AI.`;
    case "subscription_sharing_usage_limit_exceeded":
      return `You've reached your ChatGPT plan's limit for Read Cite + Agents. Manage usage: ${MANAGE_USAGE_URL}`;
    case "subscription_sharing_user_not_eligible":
      return "Your ChatGPT plan can't be used in other apps. A Plus or Pro plan can.";
    case "subscription_sharing_usage_unavailable":
    case "subscription_sharing_user_unavailable":
      return "ChatGPT plan usage is unavailable right now. Try again in a few minutes.";
    case "subscription_sharing_invalid_user":
      return "ChatGPT no longer accepts this sign-in. Sign out and continue with ChatGPT again in the settings.";
    case "subscription_sharing_unsupported_capability":
      return `ChatGPT plan usage doesn't support part of this request${detail ? ` (${detail})` : ""}. Choose another model in the settings.`;
    default:
      return detail ? `${label}: ${detail}` : `${label} failed.`;
  }
}

// An error's words, with the part of the request it is about.
function errorDetail(error, fallback = "") {
  const message = error?.message || fallback;
  return error?.param && !String(message).includes(error.param) ? `${message} (${error.param})` : message;
}

async function responseError(response, data = null, label = "ChatGPT") {
  const body = data || (await response.json().catch(() => ({})));
  const error = body.error || {};
  const detail = error.message || body.detail || `HTTP ${response.status}`;
  // OpenRouter's error codes are the HTTP status, as numbers.
  if (label !== "ChatGPT" && [401, 402].includes(response.status)) return chatGptError(describeChatGptError(response.status, detail, label), response.status === 401 ? "unauthorized" : "no_credit");
  if (response.status === 401 && !error.code) return chatGptError("ChatGPT didn't accept the sign-in. Sign out and continue with ChatGPT again in the settings.", "unauthorized");
  return chatGptError(describeChatGptError(error.code, errorDetail(error, detail), label), error.code || `http_${response.status}`);
}

// Server-sent events → { result, usage, error }, calling onText with the text so far and onTool when
// a web search starts (the text before it is dropped, as with Claude Code's stream).
export function createEventReader({ onText = null, onTool = null, label = "ChatGPT" } = {}) {
  let buffer = "";
  let text = "";
  let usage = null;
  let error = null;
  let completed = false;
  const handle = (event) => {
    if (event.type === "response.output_text.delta") {
      text += event.delta || "";
      onText?.(text);
    } else if (event.type === "response.web_search_call.in_progress") {
      text = "";
      onTool?.("WebSearch");
    } else if (event.type === "response.completed") {
      completed = true;
      usage = event.response?.usage || null;
    } else if (event.type === "response.failed" || event.type === "error") {
      const failure = event.response?.error || event.error || event;
      error = chatGptError(describeChatGptError(failure.code, errorDetail(failure), label), failure.code || "failed");
    } else if (event.type === "response.incomplete") {
      error = chatGptError(`${label} stopped before it finished its answer (${event.response?.incomplete_details?.reason || "incomplete"}). Try again.`, "incomplete");
    }
  };
  return {
    push(chunk) {
      buffer += chunk;
      let cut;
      while ((cut = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(buffer.slice(cut).match(/^\r?\n\r?\n/)[0].length + cut);
        const data = block.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
        if (!data || data === "[DONE]") continue;
        try {
          handle(JSON.parse(data));
        } catch {
          // A malformed event: skip it.
        }
      }
    },
    finish() {
      if (error) throw error;
      if (!completed) throw chatGptError(`The connection to ${label} ended before the answer was complete. Try again.`, "interrupted");
      return { result: text, usage };
    }
  };
}

// Whether OpenAI's strict structured output takes a schema: every object lists all its properties
// as required and allows no others. The Agent's and the profiles' schemas are written that way; the
// reference AI's isn't (its form fields are optional), so it goes as a guide (strict: false) and its
// answer is read leniently, as Claude Code's are.
export function isStrictSchema(schema) {
  if (!schema || typeof schema !== "object") return true;
  if (Array.isArray(schema)) return schema.every(isStrictSchema);
  const types = [].concat(schema.type || []);
  if (types.includes("object") || schema.properties) {
    const keys = Object.keys(schema.properties || {});
    const required = new Set(schema.required || []);
    if (schema.additionalProperties !== false || keys.some((key) => !required.has(key))) return false;
  }
  return Object.entries(schema).every(([key, value]) => key === "enum" || key === "required" || isStrictSchema(value));
}

// requestUrl can't be cancelled: when stopped, the wait ends at once and its late answer is dropped.
function untilAborted(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Cancelled", "AbortError"));
    if (signal.aborted) onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

// One request on the user's ChatGPT plan, or with their API key (ApiKeyAccount) → { result,
// structured_output, usage } like the CLIs give. fetchImpl is the browser's fetch: only it streams
// the answer as it is written (Obsidian's requestUrl returns it whole); when it fails, the account's
// own fetch asks again.
export async function chatGptRespond(account, { prompt, model, effort = "", schema = null, web = false, onText = null, onTool = null, signal = null, fetchImpl = fetch }) {
  const body = {
    model,
    store: false,
    stream: true,
    input: [{ role: "user", content: prompt }],
    ...(effort ? { reasoning: { effort } } : {}),
    ...(schema ? { text: { format: { type: "json_schema", name: "answer", strict: isStrictSchema(schema), schema } } } : {}),
    ...(web ? { tools: [account.webTool || { type: "web_search" }] } : {})
  };
  const url = `${account.apiBase || OPENAI_API}/responses`;
  const request = { method: "POST", headers: { Authorization: `Bearer ${await account.accessToken()}`, "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const label = account.label || "ChatGPT";
  const reader = createEventReader({ onText, onTool, label });
  let response;
  try {
    response = await fetchImpl(url, { ...request, signal });
  } catch (error) {
    if (error?.name === "AbortError" || !account.fetch || account.fetch === fetchImpl) throw error;
    // Obsidian's browser fetch can fail ("Failed to fetch") where the account's own fetch
    // (requestUrl, main.js) gets through. Ask again that way: the answer then comes whole at the
    // end instead of as it is written.
    console.warn(`Read Cite + Agents: the streamed ${label} request failed; asking again without streaming.`, error);
    let whole;
    try {
      whole = await untilAborted(account.fetch(url, request), signal);
    } catch (again) {
      if (again?.name === "AbortError") throw again;
      throw chatGptError(`Could not reach ${label} (${again?.message || again}; streamed: ${error?.message || error}). Check your internet connection or proxy.`, "network");
    }
    if (!whole.ok) throw await responseError(whole, null, label);
    reader.push(`${await whole.text()}\n\n`);
  }
  if (response) {
    if (!response.ok) throw await responseError(response, null, label);
    const decoder = new TextDecoder();
    for await (const chunk of response.body) reader.push(decoder.decode(chunk, { stream: true }));
  }
  const { result, usage } = reader.finish();
  const payload = { result, usage: usage ? { input_tokens: Number(usage.input_tokens || 0), output_tokens: Number(usage.output_tokens || 0) } : undefined };
  if (schema) {
    try {
      payload.structured_output = JSON.parse(result);
    } catch {
      // Left to the caller's lenient parsing.
    }
  }
  return payload;
}
