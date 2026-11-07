import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";
import router from "../src/routes/accountDeletion";
import { prisma } from "../src/lib/prisma";
import { env } from "../src/config/env";
import { getExportDownload } from "../src/services/dataExportService";

vi.mock("../src/services/sessionRegistry", () => ({ ensureSessionActive: vi.fn().mockResolvedValue(undefined) }));
const owner = "synthetic-owner";
const token = "synthetic-export-capability";
let job: any;
const auth = (sub = owner) => `Bearer ${jwt.sign({ sub }, env.JWT_SECRETS[0])}`;
const app = express();
app.use(router);
app.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(500).json({ error: "Internal server error" });
});
beforeEach(() => {
  vi.clearAllMocks();
  job = { id: "synthetic-job", userId: owner, status: "ready", expiresAt: new Date(Date.now() + 60_000),
    payload: Buffer.from("synthetic private archive"), downloadToken: token };
  vi.mocked(prisma.dataExportJob.findFirst).mockImplementation(async ({ where }: any) =>
    where.downloadToken === token && (!where.userId || where.userId === owner) ? job : null);
});

describe("export download owner boundary", () => {
  it("rejects missing and invalid identity without reading the archive", async () => {
    await request(app).get(`/v1/account/deletion-export/download/${token}`).expect(401);
    await request(app).get(`/v1/account/deletion-export/download/${token}`).set("Authorization", "Bearer invalid").expect(401);
    expect(prisma.dataExportJob.findFirst).not.toHaveBeenCalled();
  });
  it("does not disclose another account's archive to a valid different account", async () => {
    const response = await request(app).get(`/v1/account/deletion-export/download/${token}`)
      .set("Authorization", auth("synthetic-other")).expect(404);
    expect(JSON.stringify(response.body)).not.toContain("private archive");
    expect(prisma.dataExportJob.update).not.toHaveBeenCalled();
  });
  it("supports repeated owner downloads until expiry with private cache controls", async () => {
    for (let index = 0; index < 2; index++) {
      const response = await request(app).get(`/v1/account/deletion-export/download/${token}`)
        .set("Authorization", auth()).buffer(true).parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
          response.on("end", () => done(null, Buffer.concat(chunks)));
        }).expect(200);
      expect(response.headers["content-type"]).toContain("application/zip");
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.body.toString()).toBe("synthetic private archive");
    }
    expect(prisma.dataExportJob.findFirst).toHaveBeenCalledWith({ where: { userId: owner, downloadToken: token } });
  });
  it.each(["pending", "expired", "missing-payload", "past-expiry", "unknown"])('keeps unavailable owner exports private: %s', async (state) => {
    if (state === "missing-payload") job.payload = null;
    else if (state === "past-expiry") job.expiresAt = new Date(Date.now() - 1000);
    else job.status = state;
    await request(app).get(`/v1/account/deletion-export/download/${token}`).set("Authorization", auth()).expect(404);
  });
  it("does not let a foreign request expire another account's job", async () => {
    job.expiresAt = new Date(Date.now() - 1000);
    expect(await getExportDownload("synthetic-other", token)).toBeNull();
    expect(prisma.dataExportJob.update).not.toHaveBeenCalled();
  });
  it("forwards archive lookup failures through the error middleware", async () => {
    vi.mocked(prisma.dataExportJob.findFirst).mockRejectedValueOnce(new Error("synthetic lookup outage"));
    await request(app).get(`/v1/account/deletion-export/download/${token}`).set("Authorization", auth()).expect(500);
  });
});
