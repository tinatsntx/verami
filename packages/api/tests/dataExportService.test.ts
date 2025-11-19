import { describe, expect, test, vi } from "vitest";
import { getExportDownload, requestUserDataExport } from "../src/services/dataExportService";

const prismaMocks = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn().mockResolvedValue({
      id: "user_1",
      email: "user@example.com",
      contactPrefs: null,
      conciergeMessages: [],
      dataDeletionRequests: []
    })
  },
  match: {
    findMany: vi.fn().mockResolvedValue([])
  },
  conciergeMessageLog: {
    findMany: vi.fn().mockResolvedValue([])
  },
  inboundMessage: {
    findMany: vi.fn().mockResolvedValue([])
  },
  dataExportJob: {
    findFirst: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockResolvedValue({
      id: "job_1",
      status: "ready",
      expiresAt: new Date(Date.now() + 3600 * 1000),
      downloadToken: "token_123"
    }),
    update: vi.fn().mockResolvedValue({})
  }
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: prismaMocks
}));

describe("data export service", () => {
  test("requestUserDataExport creates a ready job", async () => {
    const summary = await requestUserDataExport("user_1");
    expect(summary.status).toBe("ready");
    expect(summary.downloadToken).toBe("token_123");
    expect(prismaMocks.dataExportJob.create).toHaveBeenCalled();
  });

  test("getExportDownload returns buffer when token valid", async () => {
    prismaMocks.dataExportJob.findFirst.mockResolvedValueOnce({
      id: "job_2",
      status: "ready",
      userId: "user_1",
      expiresAt: new Date(Date.now() + 3600 * 1000),
      payload: Buffer.from("export"),
      downloadToken: "token_abc"
    });
    const file = await getExportDownload("token_abc");
    expect(file?.filename).toContain("user_1");
    expect(file?.buffer).toBeInstanceOf(Buffer);
  });
});
