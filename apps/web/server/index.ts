import express from "express";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ExpressAuth } from "@auth/express";

import { createAuthConfig, createBackendToken } from "./auth.js";

const app = express();

app.set("trust proxy", 1);

type DevAuthSession = {
  user: {
    id: string;
    name: string;
    email: string;
  };
  backendToken: string;
};

const devSessionCookieName = "verami_dev_session";
const devAuthEnabled = process.env.NODE_ENV !== "production" && process.env.DEV_AUTH_ENABLED === "true";
const devSessions = new Map<string, DevAuthSession>();

const parseCookies = (cookieHeader: string | undefined): Record<string, string> => {
  if (!cookieHeader) {
    return {};
  }
  return cookieHeader.split(";").reduce<Record<string, string>>((cookies, part) => {
    const [rawName, ...rawValueParts] = part.split("=");
    const name = rawName?.trim();
    if (!name) {
      return cookies;
    }
    cookies[name] = decodeURIComponent(rawValueParts.join("=").trim());
    return cookies;
  }, {});
};

const setDevSessionCookie = (res: express.Response, sessionId: string): void => {
  res.cookie(devSessionCookieName, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  });
};

const clearDevSessionCookie = (res: express.Response): void => {
  res.clearCookie(devSessionCookieName, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
  });
};

if (devAuthEnabled) {
  app.use(express.json({ limit: "16kb" }));

  app.get("/api/dev-auth/session", (req, res) => {
    const sessionId = parseCookies(req.headers.cookie)[devSessionCookieName];
    const session = sessionId ? devSessions.get(sessionId) : null;
    if (!session) {
      res.status(200).json({});
      return;
    }
    res.status(200).json(session);
  });

  app.post("/api/dev-auth/login", (req, res) => {
    const requestedEmail =
      typeof req.body?.email === "string" ? req.body.email : process.env.DEV_AUTH_EMAIL ?? "browser-audit@example.com";
    const normalizedEmail = requestedEmail.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
      res.status(400).json({ error: "A valid dev auth email is required." });
      return;
    }

    const backendToken = createBackendToken(normalizedEmail);
    if (!backendToken) {
      res.status(500).json({ error: "JWT_ACCESS_SECRET or JWT_SECRET is required for dev auth." });
      return;
    }

    const sessionId = randomUUID();
    const session: DevAuthSession = {
      user: {
        id: normalizedEmail,
        name: process.env.DEV_AUTH_NAME ?? "Browser Audit",
        email: normalizedEmail,
      },
      backendToken,
    };
    devSessions.set(sessionId, session);
    setDevSessionCookie(res, sessionId);
    res.status(200).json(session);
  });

  app.post("/api/dev-auth/logout", (req, res) => {
    const sessionId = parseCookies(req.headers.cookie)[devSessionCookieName];
    if (sessionId) {
      devSessions.delete(sessionId);
    }
    clearDevSessionCookie(res);
    res.status(200).json({ ok: true });
  });
}

app.use("/api/auth/*", (req, res, next) => ExpressAuth(createAuthConfig())(req, res, next));

app.get("/health", (_req, res) => {
  res.status(200).json({
    ok: true,
    service: "duet-web",
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, "../dist");

app.use(express.static(distPath, { index: false }));

app.get("*", (_req, res) => {
  res.sendFile(path.join(distPath, "index.html"));
});

const port = Number.parseInt(process.env.PORT ?? "3000", 10);

app.listen(port, process.env.HOST ?? "0.0.0.0", () => {
  console.log(`[web] server listening on ${port}`);
});
