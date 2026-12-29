import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { AI_PROVIDERS, aiProvider, providerConfig } from "../src/ai/providers.js";
import { API_KEY_SERVICES, ApiKeyAccount, ChatGptAccount, PLAN_SCOPE, chatGptRespond, createEventReader, describeChatGptError, fetchVia, verifyIdToken } from "../src/ai/chatgpt.js";

const memoryStore = (record = null) => ({ record, async load() { return this.record; }, async save(next) { this.record = next; } });
const json = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const session = (overrides = {}) => ({ idToken: "id", accessToken: "access-1", refreshToken: "refresh-1", expiresAt: Date.now() + 3600000, scopes: ["openid", PLAN_SCOPE], ...overrides });

test("ChatGPT is a provider with its own models and no command", () => {
  assert.equal(aiProvider({ aiProvider: "chatgpt" }).id, "chatgpt");
  assert.equal(aiProvider({}).id, "chatgpt", "the default");
  assert.deepEqual(providerConfig({ aiProvider: "chatgpt" }), { command: "", model: "gpt-6.2-sol", effort: "medium" });
  assert.deepEqual(providerConfig({ aiProvider: "chatgpt", chatgptFastModel: "gpt-5.6-luna", chatgptFastEffort: "low" }, AI_PROVIDERS.chatgpt, { role: "fast" }), { command: "", model: "gpt-5.6-luna", effort: "low" });
  assert.equal(providerConfig({ aiProvider: "chatgpt", claudeModel: "opus" }).model, "gpt-6.2-sol", "each provider keeps its own models");
});

test("the event stream gives the text as it grows, the usage, and errors in words", () => {
  const seen = [];
  const tools = [];
  const reader = createEventReader({ onText: (text) => seen.push(text), onTool: (name) => tools.push(name) });
  const event = (data) => `event: x\ndata: ${JSON.stringify(data)}\n\n`;
  reader.push(event({ type: "response.output_text.delta", delta: "Let me search" }));
  reader.push(event({ type: "response.web_search_call.in_progress" }));
  const two = event({ type: "response.output_text.delta", delta: "Hel" }) + event({ type: "response.output_text.delta", delta: "lo" });
  reader.push(two.slice(0, 20));
  reader.push(two.slice(20));
  reader.push(event({ type: "response.completed", response: { usage: { input_tokens: 10, output_tokens: 2 } } }));
  assert.deepEqual(reader.finish(), { result: "Hello", usage: { input_tokens: 10, output_tokens: 2 } }, "text before a web search is dropped");
  assert.deepEqual(tools, ["WebSearch"]);
  assert.equal(seen.at(-1), "Hello");

  const limit = createEventReader();
  limit.push(event({ type: "response.output_text.delta", delta: "Part" }) + event({ type: "response.failed", response: { error: { code: "subscription_sharing_usage_limit_exceeded" } } }));
  assert.throws(() => limit.finish(), /reached your ChatGPT plan's limit.*chatgpt\.com\/settings\/usage/);
  const cut = createEventReader();
  cut.push(event({ type: "response.output_text.delta", delta: "Part" }));
  assert.throws(() => cut.finish(), /ended before the answer was complete/);
  assert.match(describeChatGptError("subscription_sharing_user_not_eligible"), /Plus or Pro/);
});

test("a request: store off, streamed, JSON schema, effort and web search; the answer parsed", async () => {
  const account = new ChatGptAccount({ store: memoryStore({ clientId: "oaiapp_1", session: session() }), openUrl: () => {} });
  let sent = null;
  const body = [
    `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "{\"word\":" })}\n\n`,
    `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "\"OK\"}" })}\n\n`,
    `data: ${JSON.stringify({ type: "response.completed", response: { usage: { input_tokens: 40, output_tokens: 6 } } })}\n\n`
  ].map((chunk) => new TextEncoder().encode(chunk));
  const fetchImpl = async (url, options) => {
    sent = { url, headers: options.headers, body: JSON.parse(options.body) };
    return { ok: true, status: 200, body: (async function* () { yield* body; })() };
  };
  const schema = { type: "object", properties: { word: { type: "string" } }, required: ["word"], additionalProperties: false };
  const payload = await chatGptRespond(account, { prompt: "Say OK", model: "gpt-6.2-sol", effort: "high", schema, web: true, fetchImpl });
  assert.equal(sent.url, "https://api.openai.com/v1/responses");
  assert.equal(sent.headers.Authorization, "Bearer access-1");
  assert.equal(sent.body.store, false);
  assert.equal(sent.body.stream, true);
  assert.deepEqual(sent.body.input, [{ role: "user", content: "Say OK" }]);
  assert.deepEqual(sent.body.reasoning, { effort: "high" });
  assert.equal(sent.body.text.format.type, "json_schema");
  assert.equal(sent.body.text.format.strict, true);
  assert.deepEqual(sent.body.tools, [{ type: "web_search" }]);
  assert.deepEqual(payload, { result: "{\"word\":\"OK\"}", usage: { input_tokens: 40, output_tokens: 6 }, structured_output: { word: "OK" } });
});

test("the access token is refreshed before it expires, once at a time, and a dead sign-in signs out", async () => {
  const store = memoryStore({ hostId: "urn:uuid:h", clientId: "oaiapp_1", account: { email: "a@example.com" }, session: session({ expiresAt: Date.now() + 1000 }) });
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push(Object.fromEntries(new URLSearchParams(options.body)));
    return json(200, { access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600 });
  };
  const account = new ChatGptAccount({ store, openUrl: () => {}, fetchImpl });
  const [one, two] = await Promise.all([account.accessToken(), account.accessToken()]);
  assert.equal(one, "access-2");
  assert.equal(two, "access-2");
  assert.equal(calls.length, 1, "one refresh for both");
  assert.deepEqual(calls[0], { grant_type: "refresh_token", client_id: "oaiapp_1", refresh_token: "refresh-1", resource: "https://api.openai.com/v1" });
  assert.equal(store.record.session.refreshToken, "refresh-2", "the rotated refresh token is kept");
  assert.deepEqual(store.record.session.scopes, ["openid", PLAN_SCOPE], "scopes stay when the refresh doesn't repeat them");

  store.record.session.expiresAt = 0;
  const ended = new ChatGptAccount({ store, openUrl: () => {}, fetchImpl: async () => json(400, { error: "refresh_token_reused" }) });
  await assert.rejects(ended.accessToken(), /sign-in has ended/);
  assert.equal(store.record.session, undefined);
  assert.equal(store.record.clientId, "oaiapp_1", "the registration stays for the next sign-in");
  assert.equal(await ended.status(), null);

  const noPlan = new ChatGptAccount({ store: memoryStore({ clientId: "c", session: session({ scopes: ["openid"] }) }), openUrl: () => {} });
  await assert.rejects(noPlan.accessToken(), /plan isn't allowed/);
  assert.deepEqual(await noPlan.status(), { email: "", planUsage: false });
});

test("signing out revokes the refresh token and keeps the registration", async () => {
  const store = memoryStore({ hostId: "urn:uuid:h", clientId: "oaiapp_1", account: { email: "a@example.com" }, session: session() });
  let revoke = null;
  const account = new ChatGptAccount({ store, openUrl: () => {}, fetchImpl: async (url, options) => {
    revoke = { url, body: Object.fromEntries(new URLSearchParams(options.body)) };
    return json(200, {});
  } });
  assert.deepEqual(await account.signOut(), { revoked: true });
  assert.equal(revoke.url, "https://auth.openai.com/api/accounts/oauth/revoke");
  assert.deepEqual(revoke.body, { token: "refresh-1", token_type_hint: "refresh_token", client_id: "oaiapp_1" });
  assert.deepEqual(store.record, { hostId: "urn:uuid:h", clientId: "oaiapp_1", account: { email: "a@example.com" } });
  const offline = new ChatGptAccount({ store: memoryStore({ clientId: "c", session: session() }), openUrl: () => {}, fetchImpl: async () => { throw new Error("offline"); } });
  assert.deepEqual(await offline.signOut(), { revoked: false });
});

test("the ID token is checked: OpenAI's signature, issuer, audience, expiry and nonce", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1" };
  const fetchImpl = async () => json(200, { keys: [jwk] });
  const token = (claims, kid = "k1") => {
    const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const signed = `${part({ alg: "RS256", kid })}.${part(claims)}`;
    return `${signed}.${sign("RSA-SHA256", Buffer.from(signed), privateKey).toString("base64url")}`;
  };
  const good = { iss: "https://auth.openai.com", aud: "oaiapp_1", exp: Math.floor(Date.now() / 1000) + 600, nonce: "n", sub: "user-1", email: "a@example.com" };
  assert.equal((await verifyIdToken(token(good), { clientId: "oaiapp_1", nonce: "n", fetchImpl })).sub, "user-1");
  await assert.rejects(verifyIdToken(token({ ...good, aud: "other" }), { clientId: "oaiapp_1", nonce: "n", fetchImpl }), /another app/);
  await assert.rejects(verifyIdToken(token({ ...good, nonce: "x" }), { clientId: "oaiapp_1", nonce: "n", fetchImpl }), /didn't match/);
  await assert.rejects(verifyIdToken(token({ ...good, iss: "https://evil.example" }), { clientId: "oaiapp_1", nonce: "n", fetchImpl }), /issuer/);
  const forged = token(good).replace(/\.[^.]+$/, `.${Buffer.from("bad").toString("base64url")}`);
  await assert.rejects(verifyIdToken(forged, { clientId: "oaiapp_1", nonce: "n", fetchImpl }), /signature/);
});

test("the account's requests go through requestUrl, shaped like fetch", async () => {
  const calls = [];
  const requestUrl = async (request) => {
    calls.push(request);
    return request.url.endsWith("/missing") ? { status: 404, text: "{\"error\":\"nope\"}" } : { status: 200, text: "{\"keys\":[]}" };
  };
  const fetchImpl = fetchVia(requestUrl);
  const ok = await fetchImpl("https://auth.openai.com/.well-known/jwks.json");
  assert.equal(ok.ok, true);
  assert.deepEqual(await ok.json(), { keys: [] });
  const posted = await fetchImpl("https://auth.openai.com/missing", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ a: "1 2" }) });
  assert.equal(posted.ok, false);
  assert.equal(posted.status, 404);
  assert.deepEqual(calls[1], { url: "https://auth.openai.com/missing", method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "a=1+2", throw: false });
  assert.equal(calls[0].throw, false, "an HTTP error comes back as a status, not a throw");
});

test("when the browser's fetch fails, the request is asked again through the account's fetch, whole", async () => {
  const stream = [
    `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "Hello" })}\n\n`,
    `data: ${JSON.stringify({ type: "response.completed", response: { usage: { input_tokens: 3, output_tokens: 1 } } })}`
  ].join("");
  let retried = null;
  const accountFetch = async (url, options) => {
    if (url.endsWith("/responses")) {
      retried = { url, method: options.method, signal: options.signal, body: JSON.parse(options.body) };
      return { ok: true, status: 200, json: async () => ({}), text: async () => stream };
    }
    throw new Error(`unexpected ${url}`);
  };
  const account = new ChatGptAccount({ store: memoryStore({ clientId: "oaiapp_1", session: session() }), openUrl: () => {}, fetchImpl: accountFetch });
  const failing = async () => {
    throw new TypeError("Failed to fetch");
  };
  const texts = [];
  const payload = await chatGptRespond(account, { prompt: "Hi", model: "gpt-6.2-sol", fetchImpl: failing, onText: (text) => texts.push(text) });
  assert.deepEqual(payload, { result: "Hello", usage: { input_tokens: 3, output_tokens: 1 } });
  assert.equal(retried.method, "POST");
  assert.equal(retried.signal, undefined);
  assert.equal(retried.body.stream, true);
  assert.deepEqual(texts, ["Hello"]);
  const stopped = new AbortController();
  stopped.abort();
  const aborting = async () => {
    throw new DOMException("Cancelled", "AbortError");
  };
  await assert.rejects(chatGptRespond(account, { prompt: "Hi", model: "m", fetchImpl: aborting, signal: stopped.signal }), { name: "AbortError" });
});

test("Stop ends the wait at once when the request was asked again without streaming", async () => {
  const controller = new AbortController();
  let asked = false;
  const account = { accessToken: async () => "t", fetch: () => { asked = true; return new Promise(() => {}); } };
  const failing = async () => { throw new TypeError("Failed to fetch"); };
  const answer = chatGptRespond(account, { prompt: "Hi", model: "m", fetchImpl: failing, signal: controller.signal });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(asked);
  controller.abort();
  await assert.rejects(answer, { name: "AbortError" });
});

test("strict structured output only for schemas written for it; others go as a guide", async () => {
  const { isStrictSchema } = await import("../src/ai/chatgpt.js");
  const { agentSchema } = await import("../src/literature/aiReference.js");
  const { READ_SCHEMA, SCREEN_SCHEMA } = await import("../src/agent/recall.js");
  const { CHECK_SCHEMA, TASK_SCHEMA } = await import("../src/agent/citationCheck.js");
  const { PROFILE_SCHEMA } = await import("../src/literature/searchProfile.js");
  assert.ok(isStrictSchema(READ_SCHEMA));
  assert.ok(isStrictSchema(SCREEN_SCHEMA));
  assert.ok(isStrictSchema(CHECK_SCHEMA));
  assert.ok(isStrictSchema(TASK_SCHEMA));
  assert.ok(isStrictSchema(PROFILE_SCHEMA));
  assert.ok(!isStrictSchema(agentSchema()), "the reference AI's form fields are optional");
  assert.ok(!isStrictSchema({ type: "object", properties: { a: { type: "string" } }, required: ["a"] }), "extra properties must be ruled out");
  assert.ok(isStrictSchema({ type: "object", properties: { a: { type: "array", items: { type: "string", enum: ["x"] } } }, required: ["a"], additionalProperties: false }));
});

test("a first sign-in keeps the registration's client id even when the rest of it fails", async () => {
  const store = memoryStore(null);
  let opened = null;
  const account = new ChatGptAccount({
    store,
    openUrl: (url) => { opened = new URL(url); },
    fetchImpl: async () => json(400, { error: "invalid_grant" })
  });
  const signingIn = account.signIn();
  while (!opened) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(opened.searchParams.get("client_id"), "dynamic_agent_client");
  const callback = new URL(opened.searchParams.get("redirect_uri"));
  callback.search = new URLSearchParams({ code: "c", state: opened.searchParams.get("state"), client_id: "oaiapp_new" }).toString();
  const failed = assert.rejects(signingIn, /Sign-in failed: invalid_grant/);
  await fetch(callback);
  await failed;
  assert.equal(store.record.clientId, "oaiapp_new", "kept for the next sign-in");
  assert.equal(store.record.hostId, opened.searchParams.get("ext_agent_host_id"));
  assert.equal(await account.status(), null, "still signed out");
});

test("the OpenAI API is a provider of its own, with its own models", () => {
  assert.equal(aiProvider({ aiProvider: "openai" }).id, "openai");
  assert.deepEqual(providerConfig({ aiProvider: "openai" }), { command: "", model: "gpt-6.2-sol", effort: "medium" });
  assert.equal(providerConfig({ aiProvider: "openai", openaiModel: "gpt-x", chatgptModel: "gpt-y" }).model, "gpt-x", "not ChatGPT's models");
});

test("an API key is checked for its shape, kept in the store, and shown by its last four characters", async () => {
  const store = memoryStore();
  const account = new ApiKeyAccount({ service: API_KEY_SERVICES.openai, store });
  assert.equal(await account.status(), null);
  await assert.rejects(account.accessToken(), /No OpenAI API key/);
  await assert.rejects(account.setKey("my password"), /doesn't look like an OpenAI API key/);
  await assert.rejects(account.setKey("sk-"), /doesn't look like/);
  await account.setKey("  sk-proj-test0000abcd  ");
  assert.deepEqual(store.record, { apiKey: "sk-proj-test0000abcd" });
  assert.deepEqual(await account.status(), { keyEnd: "abcd" });
  assert.equal(await account.accessToken(), "sk-proj-test0000abcd");
  await account.removeKey();
  assert.equal(await account.status(), null);
});

test("with an API key, the request is the same, sent with the key, and errors name OpenAI", async () => {
  const account = new ApiKeyAccount({ service: API_KEY_SERVICES.openai, store: memoryStore({ apiKey: "sk-test-0000wxyz" }) });
  let sent = null;
  const done = [`data: ${JSON.stringify({ type: "response.output_text.delta", delta: "OK" })}\n\n`, `data: ${JSON.stringify({ type: "response.completed", response: { usage: { input_tokens: 9, output_tokens: 1 } } })}\n\n`].map((chunk) => new TextEncoder().encode(chunk));
  const payload = await chatGptRespond(account, { prompt: "Say OK", model: "gpt-6.2-sol", fetchImpl: async (url, options) => {
    sent = { url, headers: options.headers };
    return { ok: true, status: 200, body: (async function* () { yield* done; })() };
  } });
  assert.equal(sent.url, "https://api.openai.com/v1/responses");
  assert.equal(sent.headers.Authorization, "Bearer sk-test-0000wxyz");
  assert.equal(payload.result, "OK");
  const failing = (status, error) => async () => json(status, { error });
  await assert.rejects(chatGptRespond(account, { prompt: "Hi", model: "m", fetchImpl: failing(401, { message: "Incorrect API key provided", code: "invalid_api_key" }) }), /didn't accept the API key/);
  await assert.rejects(chatGptRespond(account, { prompt: "Hi", model: "m", fetchImpl: failing(401, { message: "no code" }) }), /didn't accept the API key/);
  await assert.rejects(chatGptRespond(account, { prompt: "Hi", model: "m", fetchImpl: failing(429, { message: "quota", code: "insufficient_quota" }) }), /out of credit/);
  await assert.rejects(chatGptRespond(account, { prompt: "Hi", model: "m", fetchImpl: failing(400, { message: "Something odd" }) }), /^Error: OpenAI: Something odd/);
  assert.equal(describeChatGptError("", "Something odd"), "ChatGPT: Something odd", "the plan's errors still name ChatGPT");
});

test("OpenRouter: the same request at OpenRouter's address, with its web search tool and its errors", async () => {
  assert.equal(aiProvider({ aiProvider: "openrouter" }).id, "openrouter");
  assert.deepEqual(providerConfig({ aiProvider: "openrouter" }), { command: "", model: "openai/gpt-6.2-sol", effort: "medium" });
  assert.equal(providerConfig({ aiProvider: "openrouter", openrouterEffort: "max" }).effort, "medium", "an effort OpenRouter isn't given falls back");
  const account = new ApiKeyAccount({ service: API_KEY_SERVICES.openrouter, store: memoryStore() });
  await assert.rejects(account.setKey("abc"), /OpenRouter API key.*openrouter\.ai\/settings\/keys/);
  await account.setKey("sk-or-v1-test00000000");
  let sent = null;
  const done = [": OPENROUTER PROCESSING\n\n", `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "OK" })}\n\n`, `data: ${JSON.stringify({ type: "response.completed", response: {} })}\n\n`, "data: [DONE]\n\n"].map((chunk) => new TextEncoder().encode(chunk));
  const payload = await chatGptRespond(account, { prompt: "Say OK", model: "anthropic/claude-sonnet-5.5", web: true, fetchImpl: async (url, options) => {
    sent = { url, headers: options.headers, body: JSON.parse(options.body) };
    return { ok: true, status: 200, body: (async function* () { yield* done; })() };
  } });
  assert.equal(sent.url, "https://openrouter.ai/api/v1/responses");
  assert.equal(sent.headers.Authorization, "Bearer sk-or-v1-test00000000");
  assert.deepEqual(sent.body.tools, [{ type: "openrouter:web_search" }]);
  assert.equal(payload.result, "OK", "keep-alive comments are skipped");
  const failing = (status, error) => async () => json(status, { error });
  await assert.rejects(chatGptRespond(account, { prompt: "Hi", model: "m", fetchImpl: failing(402, { code: 402, message: "Insufficient credits" }) }), /OpenRouter account is out of credit.*openrouter\.ai\/settings\/credits/);
  await assert.rejects(chatGptRespond(account, { prompt: "Hi", model: "m", fetchImpl: failing(401, { code: 401, message: "No auth" }) }), /OpenRouter didn't accept the API key/);
  await assert.rejects(chatGptRespond(account, { prompt: "Hi", model: "m", fetchImpl: failing(400, { code: 400, message: "Model x is not a valid model ID" }) }), /^Error: OpenRouter: Model x/);
});

test("the settings group the AIs into a ChatGPT plan, an API key and a command-line tool", async () => {
  const { AI_KINDS, AI_PROVIDER_IDS, aiKind } = await import("../src/ai/providers.js");
  assert.deepEqual(AI_KINDS.flatMap((kind) => kind.providers).sort(), [...AI_PROVIDER_IDS].sort(), "every provider in exactly one kind");
  assert.equal(aiKind("openrouter").id, "key");
  assert.equal(aiKind("codex").id, "cli");
  assert.equal(aiKind("chatgpt").id, "plan");
});

test("an API key's models: OpenRouter's public list, only those that take a JSON schema; OpenAI's needs the key", async () => {
  const list = { data: [
    { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", supported_parameters: ["structured_outputs", "tools"] },
    { id: "deepseek/deepseek-v4.1-flash:batch", supported_parameters: ["structured_outputs"] },
    { id: "someone/old-model", supported_parameters: ["tools"] },
    { id: "anthropic/claude-sonnet-5.5", name: "Claude Sonnet 5.5", supported_parameters: ["structured_outputs"] }
  ] };
  const asked = [];
  const fetchImpl = async (url, options) => {
    asked.push({ url, headers: options.headers });
    return json(200, list);
  };
  const openrouter = new ApiKeyAccount({ service: API_KEY_SERVICES.openrouter, store: memoryStore(), fetchImpl });
  assert.deepEqual(await openrouter.models(), [{ id: "anthropic/claude-sonnet-5.5", name: "Claude Sonnet 5.5" }, { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash" }]);
  assert.deepEqual(asked[0], { url: "https://openrouter.ai/api/v1/models", headers: {} }, "no key needed");
  const openai = new ApiKeyAccount({ service: API_KEY_SERVICES.openai, store: memoryStore(), fetchImpl: async () => json(200, { data: [{ id: "gpt-6.2-sol" }, { id: "text-embedding-4" }, { id: "gpt-6-realtime" }, { id: "o5-mini" }] }) });
  assert.deepEqual(await openai.models(), [], "nothing without a key");
  await openai.setKey("sk-test-00000000");
  assert.deepEqual((await openai.models()).map((model) => model.id), ["gpt-6.2-sol", "o5-mini"]);
});
