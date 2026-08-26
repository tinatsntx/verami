#!/usr/bin/env node

const DEFAULT_API_URL = "https://duet-concierge.onrender.com";
const DEFAULT_WEB_URL = "https://verami-intake-web-node.onrender.com";
const REQUEST_TIMEOUT_MS = Number.parseInt(process.env.LIVE_SMOKE_TIMEOUT_MS ?? "15000", 10);

const apiBaseUrl = (process.env.VERAMI_API_URL ?? DEFAULT_API_URL).replace(/\/+$/, "");
const webBaseUrl = (process.env.VERAMI_WEB_URL ?? DEFAULT_WEB_URL).replace(/\/+$/, "");

const TEXAS_LAUNCH_ZIPS = [
  ["Austin", "78701"],
  ["Houston", "77002"],
  ["El Paso", "79901"],
  ["Brownsville", "78520"],
  ["Amarillo", "79101"],
  ["Texarkana", "75501"],
];
const TEXAS_GPS_LOCATIONS = [
  ["Galveston", 29.3013, -94.7977],
  ["Laredo", 27.5306, -99.4803],
  ["Eagle Pass", 28.7091, -100.4995],
  ["Presidio", 29.5607, -104.3721],
  ["El Paso", 31.7619, -106.485],
  ["Brownsville", 25.9017, -97.4975],
];
const OUT_OF_STATE_CONTROL = {
  // Precise coordinates keep this control deterministic even when the smoke
  // runner's own IP geolocation happens to resolve to Texas.
  lat: 33.749,
  lng: -84.388,
  accuracyMeters: 100,
  state: "GA",
  zip: "30301",
};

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

async function postJson(url, payload, name) {
  const timeout = withTimeout(REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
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
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`[${name}] Request timed out after ${REQUEST_TIMEOUT_MS}ms.`);
    }
    throw error;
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

  const launchStatus = await fetchJson(
    `${apiBaseUrl}/v1/launch/status?region=texas`,
    "api-launch-status-texas",
  );
  assert(
    launchStatus.response.ok,
    `[api-launch-status-texas] Expected 2xx, received ${launchStatus.response.status}.`,
  );
  assert(launchStatus.body?.regionKey === "texas", "[api-launch-status-texas] Region is not canonical Texas.");
  assert(launchStatus.body?.name === "Texas", "[api-launch-status-texas] Region name is not Texas.");
  assert(launchStatus.body?.coverage === "STATEWIDE", "[api-launch-status-texas] Coverage is not STATEWIDE.");
  assert(launchStatus.body?.mode === "PUBLIC", "[api-launch-status-texas] Launch mode is not PUBLIC.");
  assert(launchStatus.body?.regionEnabled === true, "[api-launch-status-texas] Texas region is disabled.");
  assert(launchStatus.body?.admitsPaused === false, "[api-launch-status-texas] Texas admissions are paused.");
  assert(launchStatus.body?.invitesPaused === false, "[api-launch-status-texas] Texas invites are paused.");
  assert(launchStatus.body?.inviteRequired === false, "[api-launch-status-texas] Texas still requires an invite.");
  assert(launchStatus.body?.newMemberDailyCap == null, "[api-launch-status-texas] Texas has a daily admission cap.");
  assert(launchStatus.body?.activeMemberCap == null, "[api-launch-status-texas] Texas has an active-member cap.");
  checks.push("api /v1/launch/status?region=texas -> PUBLIC STATEWIDE unpaused uncapped");

  // Geo-check is intentionally unauthenticated and does not create a member
  // or waitlist row, so these coverage assertions remain read-only.
  for (const [city, zip] of TEXAS_LAUNCH_ZIPS) {
    const launch = await postJson(
      `${apiBaseUrl}/v1/launch/geo-check`,
      { zip },
      `api-launch-${zip}`,
    );
    assert(
      launch.response.ok,
      `[api-launch-${zip}] Expected 2xx, received ${launch.response.status}.`,
    );
    assert(launch.body?.ok === true, `[api-launch-${zip}] Missing ok=true.`);
    assert(
      launch.body?.allowed === true && launch.body?.mode === "IN_PILOT",
      `[api-launch-${zip}] ${city} (${zip}) was not admitted to the Texas beta.`,
    );
    assert(
      launch.body?.recommendedNextStep === "CONTINUE",
      `[api-launch-${zip}] ${city} (${zip}) was routed away from CONTINUE (${String(
        launch.body?.recommendedNextStep ?? "missing",
      )}).`,
    );
    checks.push(`api /v1/launch/geo-check ${city} ${zip} -> CONTINUE`);
  }

  for (const [city, lat, lng] of TEXAS_GPS_LOCATIONS) {
    const launch = await postJson(
      `${apiBaseUrl}/v1/launch/geo-check`,
      { lat, lng, accuracyMeters: 25 },
      `api-launch-gps-${city.toLowerCase().replace(/\s+/g, "-")}`,
    );
    assert(launch.response.ok, `[api-launch-gps] ${city} returned ${launch.response.status}.`);
    assert(
      launch.body?.allowed === true && launch.body?.mode === "IN_PILOT",
      `[api-launch-gps] ${city} precise GPS was not admitted to the Texas beta.`,
    );
    assert(
      launch.body?.recommendedNextStep === "CONTINUE",
      `[api-launch-gps] ${city} precise GPS was routed away from CONTINUE.`,
    );
    checks.push(`api /v1/launch/geo-check ${city} GPS -> CONTINUE`);
  }

  const control = await postJson(
    `${apiBaseUrl}/v1/launch/geo-check`,
    OUT_OF_STATE_CONTROL,
    "api-launch-out-of-state",
  );
  assert(
    control.response.ok,
    `[api-launch-out-of-state] Expected 2xx, received ${control.response.status}.`,
  );
  assert(control.body?.ok === true, "[api-launch-out-of-state] Missing ok=true.");
  assert(
    control.body?.allowed !== true && control.body?.recommendedNextStep !== "CONTINUE",
    "[api-launch-out-of-state] Out-of-state control was unexpectedly admitted.",
  );
  checks.push(
    `api /v1/launch/geo-check Atlanta ${OUT_OF_STATE_CONTROL.zip} -> ${
      control.body?.recommendedNextStep ?? "blocked"
    }`,
  );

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
