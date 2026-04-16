#!/usr/bin/env node

const {
  DEFAULT_API_URL,
  buildChecklist,
  normalizeUrl,
  validateBaseUrl,
} = require("./contract.cjs");
const { getReleasePaths, writeJsonFile, readString } = require("./shared.cjs");

const PROTECTED_ENDPOINTS = [
  {
    key: "pilotHealth",
    path: "/api/admin/pilot/health",
    expects: (body) => Boolean(body?.item?.operations?.worker && body?.item?.operations?.cron),
    describeRed: (body) =>
      body?.item?.readiness?.status === "red" || body?.item?.operations?.worker?.status === "alert"
        ? "auth_ok_health_red"
        : null,
  },
  {
    key: "latestAttestation",
    path: "/api/admin/release/attestation/latest",
    expects: (body) => body == null || Object.prototype.hasOwnProperty.call(body, "item"),
  },
  {
    key: "latestDrills",
    path: "/api/admin/release/drills",
    expects: (body) => Boolean(body?.item && typeof body.item.totalRequired === "number"),
  },
  {
    key: "latestHealthCapture",
    path: "/api/admin/release/health/latest",
    expects: (body) => body == null || Object.prototype.hasOwnProperty.call(body, "item"),
  },
  {
    key: "latestEvidence",
    path: "/api/admin/release/evidence",
    expects: (body) => Boolean(body?.item?.activationGate),
  },
];

function parseArgs(argv) {
  return {
    json: argv.includes("--json"),
  };
}

async function fetchJson(url, token) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  const raw = await response.text();
  let body = null;
  if (raw.length) {
    try {
      body = JSON.parse(raw);
    } catch {
      return {
        response,
        body: null,
        raw,
        shape: "non_json",
      };
    }
  }
  return {
    response,
    body,
    raw,
    shape: "json",
  };
}

async function runAdminAuthCheck(input = {}) {
  const failures = [];
  const warnings = [];
  const apiUrl = normalizeUrl(input.apiUrl || process.env.VERAMI_API_URL || DEFAULT_API_URL);
  const token = readString(input.adminToken || process.env.RELEASE_SIGNOFF_ADMIN_TOKEN);
  validateBaseUrl("VERAMI_API_URL", apiUrl, failures);

  if (!token) {
    failures.push("RELEASE_SIGNOFF_ADMIN_TOKEN is required.");
  }

  const endpointResults = [];
  if (!failures.length) {
    for (const endpoint of PROTECTED_ENDPOINTS) {
      const url = `${apiUrl}${endpoint.path}`;
      try {
        const result = await fetchJson(url, token);
        let classification = "ok";
        let message = `${endpoint.path} authenticated successfully.`;

        if (result.response.status === 401 || result.response.status === 403) {
          classification = "bad_token";
          message = `${endpoint.path} rejected the admin token (${result.response.status}).`;
        } else if (result.response.status === 404) {
          classification = "wrong_url";
          message = `${endpoint.path} returned 404.`;
        } else if (!result.response.ok) {
          classification = "request_failed";
          message = `${endpoint.path} returned ${result.response.status}.`;
        } else if (result.shape !== "json") {
          classification = "shape_mismatch";
          message = `${endpoint.path} returned non-JSON content.`;
        } else if (!endpoint.expects(result.body)) {
          classification = "shape_mismatch";
          message = `${endpoint.path} authenticated but the response shape was not recognized.`;
        } else if (typeof endpoint.describeRed === "function") {
          const redClassification = endpoint.describeRed(result.body);
          if (redClassification) {
            classification = redClassification;
            message = `${endpoint.path} authenticated but the protected health is red.`;
          }
        }

        endpointResults.push({
          key: endpoint.key,
          path: endpoint.path,
          url,
          status: result.response.status,
          classification,
          ok: classification === "ok",
          message,
        });
      } catch (error) {
        endpointResults.push({
          key: endpoint.key,
          path: endpoint.path,
          url,
          status: null,
          classification: "network_error",
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  const badToken = endpointResults.some((item) => item.classification === "bad_token");
  const wrongUrl = endpointResults.some((item) => item.classification === "wrong_url");
  const shapeMismatch = endpointResults.some((item) => item.classification === "shape_mismatch");
  const healthRed = endpointResults.some((item) => item.classification === "auth_ok_health_red");
  const networkError = endpointResults.some((item) => item.classification === "network_error");

  if (badToken) {
    failures.push("Protected admin endpoints rejected the release admin token.");
  }
  if (wrongUrl) {
    failures.push("At least one protected admin endpoint returned 404. Check VERAMI_API_URL.");
  }
  if (shapeMismatch) {
    failures.push("At least one protected admin endpoint returned an unexpected response shape.");
  }
  if (networkError) {
    failures.push("At least one protected admin endpoint could not be reached.");
  }
  if (healthRed) {
    warnings.push("Protected admin auth succeeded, but one or more protected health surfaces are red.");
  }

  const checklist = buildChecklist([
    {
      label: "API URL is valid and points at HTTPS",
      ok: failures.every((failure) => !failure.includes("VERAMI_API_URL")),
    },
    {
      label: "Admin token authenticated to protected endpoints",
      ok: !badToken && !wrongUrl && !networkError,
    },
    {
      label: "Protected endpoint shapes matched the expected contract",
      ok: !shapeMismatch,
    },
    {
      label: "Protected health is not red",
      ok: !healthRed,
    },
  ]);

  const payload = {
    ok: failures.length === 0,
    apiUrl,
    checkedAt: new Date().toISOString(),
    failures,
    warnings,
    checklist,
    endpoints: endpointResults,
  };

  return payload;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const payload = await runAdminAuthCheck();
  const { adminAuthOutputFile } = getReleasePaths();
  writeJsonFile(adminAuthOutputFile, payload);

  if (args.json) {
    console.log(JSON.stringify(payload));
  } else {
    console.log(`[release-admin-auth] ${payload.ok ? "PASS" : "FAIL"}`);
    console.log(` - apiUrl=${payload.apiUrl}`);
    console.log(` - artifact=${adminAuthOutputFile}`);
    for (const line of payload.checklist) {
      console.log(` - ${line}`);
    }
    for (const endpoint of payload.endpoints) {
      console.log(` - ${endpoint.path}: ${endpoint.classification} (${endpoint.message})`);
    }
    for (const warning of payload.warnings) {
      console.log(` - warning: ${warning}`);
    }
    for (const failure of payload.failures) {
      console.log(` - failure: ${failure}`);
    }
  }

  if (!payload.ok) {
    process.exit(1);
  }
}

module.exports = {
  PROTECTED_ENDPOINTS,
  runAdminAuthCheck,
};

if (require.main === module) {
  main().catch((error) => {
    console.error("[release-admin-auth] FAIL");
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
