import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const loggerMock = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
}));

vi.mock("../src/lib/logger", () => ({
  createLogger: () => loggerMock
}));

import { requestLogger } from "../src/middleware/requestLogger";

describe("requestLogger", () => {
  beforeEach(() => {
    loggerMock.info.mockClear();
  });

  it("logs request paths without query parameters", async () => {
    const app = express();

    app.use(requestLogger());
    app.get("/profiles", (_req, res) => {
      res.json({ ok: true });
    });

    await request(app).get("/profiles?email=tina@example.com&token=secret").expect(200);

    expect(loggerMock.info).toHaveBeenCalledTimes(1);
    const [metadata, message] = loggerMock.info.mock.calls[0] ?? [];
    expect(message).toBe("http_request");
    expect(metadata).toEqual(expect.objectContaining({ path: "/profiles" }));
    expect(JSON.stringify(metadata)).not.toContain("tina@example.com");
    expect(JSON.stringify(metadata)).not.toContain("secret");
  });
});
