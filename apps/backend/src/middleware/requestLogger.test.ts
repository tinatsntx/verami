import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { requestLogger } from "./requestLogger";

describe("requestLogger", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs request paths without query parameters", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const app = express();

    app.use(requestLogger());
    app.get("/lookup", (_req, res) => {
      res.json({ ok: true });
    });

    await request(app).get("/lookup?email=tina@example.com&token=secret").expect(200);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(String(logSpy.mock.calls[0]?.[0]));
    expect(entry.path).toBe("/lookup");
    expect(JSON.stringify(entry)).not.toContain("tina@example.com");
    expect(JSON.stringify(entry)).not.toContain("secret");
  });
});
