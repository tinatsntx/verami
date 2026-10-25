import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
const { find } = vi.hoisted(() => ({ find: vi.fn() }));
vi.mock("../db/prisma", () => ({ prisma: { accountDataExportJob: { findUnique: find } } }));
import { accountDeletionRouter } from "./accountDeletion";
import { fetchExportDownloadPayload } from "../services/accountDeletionService";
import { errorHandler } from "../middleware/errors";
import { requestLogger } from "../middleware/requestLogger";
const owner = "synthetic-owner";
const token = "synthetic-export-capability";
let job: any;
const logged: unknown[] = [];
function appFor(userId: string | null = owner) {
  const app = express();
  app.use(requestLogger());
  app.use((req, _res, next) => { if (userId) (req as any).user = { id: userId }; next(); });
  app.use("/v1/account", accountDeletionRouter);
  app.use(errorHandler({ error: (value) => logged.push(value) }));
  return app;
}
beforeEach(() => {
  vi.clearAllMocks(); logged.length = 0;
  vi.spyOn(console, "log").mockImplementation((value) => logged.push(JSON.parse(value)));
  job = { userId: owner, status: "ready", expiresAt: new Date(Date.now() + 60_000), payload: { synthetic: "private archive" } };
  find.mockImplementation(async ({ where }) => where.downloadToken === token ? job : null);
});

describe("canonical export download owner and logging boundary", () => {
  it("requires a subject even when the router is mounted without an outer guard", async () => {
    await request(appFor(null)).get(`/v1/account/deletion-export/download/${token}`).expect(401);
    expect(find).not.toHaveBeenCalled();
  });
  it("rejects another account with the same download token", async () => {
    await request(appFor("synthetic-other")).get(`/v1/account/deletion-export/download/${token}`).expect(404);
    expect(await fetchExportDownloadPayload("synthetic-other", token)).toBeNull();
  });
  it("preserves repeat owner downloads and JSON format with private cache controls", async () => {
    for (let index = 0; index < 2; index++) {
      const response = await request(appFor()).get(`/v1/account/deletion-export/download/${token}`).expect(200);
      expect(response.body).toEqual({ synthetic: "private archive" });
      expect(response.headers["content-type"]).toContain("application/json");
      expect(response.headers["cache-control"]).toBe("no-store");
    }
    expect(JSON.stringify(logged)).not.toContain(token);
  });
  it.each(["pending", "expired", "past-expiry", "unknown-token"])('keeps unavailable exports private: %s', async (state) => {
    if (state === "past-expiry") job.expiresAt = new Date(Date.now() - 1);
    else job.status = state;
    await request(appFor()).get(`/v1/account/deletion-export/download/${token}`).expect(404);
  });
  it.each([token, `${token}%E0%A4%A`, `${token}/unmatched`])("redacts success, malformed and unmatched download paths: %s", async (value) => {
    await request(appFor()).get(`/v1/account/DELETION-EXPORT/DOWNLOAD/${value}?email=synthetic-query`);
    expect(JSON.stringify(logged)).not.toContain(token);
    expect(JSON.stringify(logged)).not.toContain("synthetic-query");
    expect(JSON.stringify(logged)).toContain("[redacted]");
  });
  it("does not put raw database error text containing a capability in logs", async () => {
    find.mockRejectedValueOnce(new Error(`lookup failed for ${token}`));
    await request(appFor()).get(`/v1/account/deletion-export/download/${token}`).expect(500);
    expect(JSON.stringify(logged)).not.toContain(token);
  });
});
