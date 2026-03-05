import { describe, expect, it } from "vitest";
import cors from "cors";
import request from "supertest";
import express from "express";

import { buildCorsOptions } from "../config/cors";

function makeApp(origin?: string, nodeEnv = "production") {
  process.env.NODE_ENV = nodeEnv;
  if (origin !== undefined) {
    process.env.ALLOWED_ORIGINS = origin;
  } else {
    delete process.env.ALLOWED_ORIGINS;
  }
  const app = express();
  const opts = buildCorsOptions();
  app.use(cors(opts));
  app.get("/test", (_req, res) => res.json({ ok: true }));
  return app;
}

describe("CORS config", () => {
  it("blocks when no origins in production", async () => {
    const app = makeApp("", "production");
    await request(app)
      .get("/test")
      .set("Origin", "https://evil.com")
      .expect(500); // cors error bubbles to generic 500
  });

  it("allows listed origin", async () => {
    const app = makeApp("https://ok.com", "production");
    await request(app)
      .get("/test")
      .set("Origin", "https://ok.com")
      .expect(200);
  });

  it("allows turnstile header in preflight", async () => {
    const app = makeApp("https://intake.verami.app", "production");
    const response = await request(app)
      .options("/test")
      .set("Origin", "https://intake.verami.app")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type,x-turnstile-token")
      .expect(204);

    expect(response.headers["access-control-allow-headers"]).toContain("X-Turnstile-Token");
  });
});
