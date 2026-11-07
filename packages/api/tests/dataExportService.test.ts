import { beforeEach, describe, expect, test, vi } from "vitest";
import { getExportDownload, requestUserDataExport } from "../src/services/dataExportService";
import { prisma } from "../src/lib/prisma";

describe("data export service", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(prisma.user, "findUnique").mockResolvedValue({
      id: "user_1",
      email: "user@example.com",
      contactPrefs: null,
      conciergeMessages: [],
      dataDeletionRequests: []
    } as any);
    vi.spyOn(prisma.match, "findMany").mockResolvedValue([]);
    vi.spyOn(prisma.conciergeMessageLog, "findMany").mockResolvedValue([]);
    vi.spyOn(prisma.inboundMessage, "findMany").mockResolvedValue([]);
    vi.spyOn(prisma.dataExportJob, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.dataExportJob, "create").mockResolvedValue({
      id: "job_1",
      status: "ready",
      expiresAt: new Date(Date.now() + 3600 * 1000),
      downloadToken: "token_123"
    } as any);
    vi.spyOn(prisma.dataExportJob, "update").mockResolvedValue({} as any);
  });

  test("requestUserDataExport creates a ready job", async () => {
    const summary = await requestUserDataExport("user_1");
    expect(summary.status).toBe("ready");
    expect(summary.downloadToken).toBe("token_123");
    expect(prisma.dataExportJob.create).toHaveBeenCalled();
  });

  test("getExportDownload returns buffer when token valid", async () => {
    vi.spyOn(prisma.dataExportJob, "findFirst").mockResolvedValueOnce({
      id: "job_2",
      status: "ready",
      userId: "user_1",
      expiresAt: new Date(Date.now() + 3600 * 1000),
      payload: Buffer.from("export"),
      downloadToken: "token_abc"
    } as any);
    const file = await getExportDownload("user_1", "token_abc");
    expect(file?.filename).toContain("user_1");
    expect(file?.buffer).toBeInstanceOf(Buffer);
  });
});
