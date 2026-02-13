#!/usr/bin/env node

const DEFAULT_API_URL = "https://duet-concierge.onrender.com";
const DEFAULT_WEB_URL = "https://verami-intake-web-node.onrender.com";
const REQUEST_TIMEOUT_MS = Number.parseInt(process.env.LIVE_SMOKE_TIMEOUT_MS ?? "15000", 10);

const apiBaseUrl = (process.env.VERAMI_API_URL ?? DEFAULT_API_URL).replace(/\/+$/, "");
const webBaseUrl = (process.env.VERAMI_WEB_URL ?? DEFAULT_WEB_URL).replace(/\/+$/, "");

function withTimeout(timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    clear() {
      clearTimeout(timer);
    },
  };
}

async function fetchJson(url, name) {
  const timeout = withTimeout(REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: timeout.signal,
    });
    const raw = await response.text();
    let parsed = null;
    try {
      parsed = raw.length ? JSON.parse(raw) : null;
    } catch {
      throw new Error(`[${name}] Expected JSON but got non-JSON payload (${response.status}).`);
    }
    return { response, body: parsed };
  } finally {
    timeout.clear();
  }
}

async function fetchText(url, name) {
  const timeout = withTimeout(REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      signal: timeout.signal,
    });
    const body = await response.text();
    return { response, body };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`[${name}] Request timed out after ${REQUEST_TIMEOUT_MS}ms.`);
    }
    throw error;
  } finally {
    timeout.clear();
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function checkApi() {
  const checks = [];

  const health = await fetchJson(`${apiBaseUrl}/health`, "api-health");
  assert(health.response.ok, `[api-health] Expected 2xx, received ${health.response.status}.`);
  assert(health.body?.ok === true, "[api-health] Missing ok=true.");
  checks.push(`api /health -> ${health.response.status}`);

  const meta = await fetchJson(`${apiBaseUrl}/v1/meta`, "api-meta");
  assert(meta.response.ok, `[api-meta] Expected 2xx, received ${meta.response.status}.`);
  assert(meta.body?.ok === true, "[api-meta] Missing ok=true.");
  checks.push(`api /v1/meta -> ${meta.response.status}`);

  const root = await fetchJson(`${apiBaseUrl}/`, "api-root");
  assert(root.response.ok, `[api-root] Expected 2xx, received ${root.response.status}.`);
  assert(root.body?.readiness === true, "[api-root] Missing readiness=true.");
  checks.push(`api / -> ${root.response.status}`);

  return checks;
}

async function checkWeb() {
  const checks = [];

  const health = await fetchJson(`${webBaseUrl}/health`, "web-health");
  assert(health.response.ok, `[web-health] Expected 2xx, received ${health.response.status}.`);
  assert(health.body?.ok === true, "[web-health] Missing ok=true.");
  checks.push(`web /health -> ${health.response.status}`);

  const providers = await fetchJson(`${webBaseUrl}/api/auth/providers`, "web-auth-providers");
  assert(providers.response.ok, `[web-auth-providers] Expected 2xx, received ${providers.response.status}.`);
  assert(providers.body && typeof providers.body === "object", "[web-auth-providers] Expected object payload.");
  checks.push(`web /api/auth/providers -> ${providers.response.status}`);

  const session = await fetchJson(`${webBaseUrl}/api/auth/session`, "web-auth-session");
  assert(session.response.ok, `[web-auth-session] Expected 2xx, received ${session.response.status}.`);
  assert(
    session.body === null || typeof session.body === "object",
    "[web-auth-session] Expected object or null payload.",
  );
  checks.push(`web /api/auth/session -> ${session.response.status}`);

  const launchGate = await fetchText(`${webBaseUrl}/launch-gate`, "web-launch-gate");
  assert(launchGate.response.ok, `[web-launch-gate] Expected 2xx, received ${launchGate.response.status}.`);
  assert(
    launchGate.body.includes("Verami"),
    "[web-launch-gate] HTML does not include expected Verami marker.",
  );
  checks.push(`web /launch-gate -> ${launchGate.response.status}`);

  return checks;
}

async function main() {
  const start = Date.now();
  const checks = [];

  checks.push(...(await checkApi()));
  checks.push(...(await checkWeb()));

  const elapsedMs = Date.now() - start;
  console.log("[live-smoke] PASS");
  for (const check of checks) {
    console.log(` - ${check}`);
  }
  console.log(` - durationMs=${elapsedMs}`);
}

main().catch((error) => {
  console.error("[live-smoke] FAIL");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
