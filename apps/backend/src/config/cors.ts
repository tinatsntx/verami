import { type CorsOptions } from "cors";

const DEV_DEFAULTS = [
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "http://127.0.0.1:4173",
  "http://localhost:4173",
  "http://127.0.0.1:3000",
  "http://localhost:3000"
];

function parseOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  const urlMatches = raw.match(/https?:\/\/[^,\s]+?(?=https?:\/\/|,|\s|$)/gi);
  if (urlMatches?.length) {
    return urlMatches.map((value) => value.trim()).filter((value) => value.length > 0);
  }
  return raw
    .split(/[,\s]+/)
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
}

function normalizeOrigin(origin: string): string {
  const trimmed = origin.trim().replace(/\/+$/, "");
  try {
    const url = new URL(trimmed);
    const protocol = url.protocol.toLowerCase();
    const hostname = url.hostname.toLowerCase();
    const port = url.port && !["80", "443"].includes(url.port) ? `:${url.port}` : "";
    return `${protocol}//${hostname}${port}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

function extractHostname(origin: string): string | null {
  try {
    const url = new URL(origin);
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isAllowedHost(host: string, allowlistHosts: Set<string>, suffixes: Set<string>): boolean {
  if (allowlistHosts.has(host)) {
    return true;
  }
  for (const suffix of suffixes) {
    if (host === suffix || host.endsWith(`.${suffix}`)) {
      return true;
    }
  }
  return false;
}

export function buildCorsOptions(): CorsOptions {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  const allowedEnv = parseOrigins(process.env.ALLOWED_ORIGINS ?? process.env.FRONTEND_ORIGIN);
  const extraAllowed = [
    "https://duet-concierge-web.onrender.com",
    "https://verami.app",
    "https://www.verami.app",
    "https://intake.verami.app",
    "https://verami-landing.onrender.com",
    "https://verami-intake-web-node.onrender.com"
  ];

  const allowlist = new Set<string>([...allowedEnv, ...extraAllowed].map(normalizeOrigin));
  const allowlistHosts = new Set<string>(
    [...allowlist]
      .map((origin) => extractHostname(origin))
      .filter((host): host is string => Boolean(host)),
  );
  const allowedHostSuffixes = new Set(["verami.app"]);

  if (nodeEnv === "development" || nodeEnv === "test") {
    DEV_DEFAULTS.forEach((o) => allowlist.add(normalizeOrigin(o)));
  }

  const failClosed = nodeEnv === "production" && allowlist.size === 0;

  const opts: CorsOptions = {
    origin(origin, callback) {
      if (!origin) {
        // same-origin or server-to-server
        return callback(null, true);
      }
      const normalized = normalizeOrigin(origin);
      if (failClosed) {
        return callback(new Error("CORS_BLOCKED"));
      }
      if (allowlist.has(normalized)) {
        return callback(null, true);
      }
      const host = extractHostname(normalized);
      if (host && isAllowedHost(host, allowlistHosts, allowedHostSuffixes)) {
        return callback(null, true);
      }
      console.warn("[cors] blocked origin", { origin, normalized });
      callback(new Error("CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "X-CSRF-Token",
      "Authorization",
      "X-Turnstile-Token",
      "X-Invite-Token",
      "X-Requested-With",
      "X-Admin-Token",
    ],
    optionsSuccessStatus: 204
  };

  if (failClosed) {
    console.error("[cors] No ALLOWED_ORIGINS configured in production. All cross-origin requests blocked.");
  } else {
    console.log("[cors] allowlist:", Array.from(allowlist));
  }

  return opts;
}
