import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";
const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("../src/lib/logger", () => ({ createLogger: () => logger }));
vi.mock("../src/featureFlags/sdk", () => ({ featureFlags: { isEnabled: vi.fn().mockResolvedValue(true) } }));
vi.mock("../src/services/sessionRegistry", () => ({ ensureSessionActive: vi.fn().mockResolvedValue(undefined) }));
import { requestLogger } from "../src/middleware/requestLogger";
import { sloMiddleware, sloMonitor } from "../src/middleware/slo";
import { createApp } from "../src/app";
import { env } from "../src/config/env";
import { prisma } from "../src/lib/prisma";
const secret = "synthetic-export-capability";
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(sloMonitor, "shouldAlert").mockReturnValue(true);
});
describe("private export capability logs", () => {
  it.each(["/v1/account/deletion-export/download/", "/v1/account/DELETION-EXPORT/DOWNLOAD/"])(
    "redacts unmatched paths from request and SLO logs: %s", async (prefix) => {
      const app = express(); app.use(requestLogger()); app.use(sloMiddleware);
      await request(app).get(`${prefix}${secret}/unmatched?token=synthetic-query`).expect(404);
      expect(logger.info).toHaveBeenCalled(); expect(logger.warn).toHaveBeenCalled();
      const output = JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls]);
      expect(output).not.toContain(secret); expect(output).not.toContain("synthetic-query");
      expect(output).toContain("[redacted]");
    },
  );
  it("redacts malformed-token error text in the assembled legacy app", async () => {
    const app = createApp();
    await request(app).get(`/v1/account/deletion-export/download/${secret}%E0%A4%A`)
      .set("Authorization", `Bearer ${jwt.sign({ sub: "synthetic-owner" }, env.JWT_SECRETS[0])}`).expect(500);
    expect(logger.error).toHaveBeenCalled();
    const output = JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls, logger.error.mock.calls]);
    expect(output).not.toContain(secret); expect(output).toContain("[redacted]");
    expect(prisma.dataExportJob.findFirst).not.toHaveBeenCalled();
  });
});
