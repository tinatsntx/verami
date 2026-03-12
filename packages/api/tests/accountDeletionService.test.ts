import { beforeEach, describe, expect, test, vi } from "vitest";
import { claimDueDeletionRequests, runAccountDeletionEraser } from "../src/services/accountDeletionService";
import { prisma } from "../src/lib/prisma";
import * as deletionExternal from "../src/services/deletionExternal";
import * as providerScrubbers from "../src/services/providerScrubbers";
import * as emailService from "../src/services/emailService";

describe("account deletion service", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    delete process.env.ACCOUNT_DELETION_KILL_SWITCH;

    vi.spyOn(deletionExternal, "deleteStorageObjects").mockResolvedValue({ deleted: [] });
    vi.spyOn(deletionExternal, "purgeSearchProviders").mockResolvedValue({});
    vi.spyOn(deletionExternal, "purgeCachesAndQueues").mockResolvedValue({ cacheKeysDeleted: 0, queueRemoved: 0 });

    vi.spyOn(providerScrubbers, "scrubTwilioResources").mockResolvedValue({});
    vi.spyOn(providerScrubbers, "scrubEmailProviders").mockResolvedValue({});
    vi.spyOn(providerScrubbers, "scrubAnalyticsProviders").mockResolvedValue({});
    vi.spyOn(providerScrubbers, "scrubCrmRecords").mockResolvedValue({});
    vi.spyOn(providerScrubbers, "purgeWarehouseRecords").mockResolvedValue({});
    vi.spyOn(providerScrubbers, "closeBillingAccount").mockResolvedValue({});

    vi.spyOn(emailService, "sendDeletionStatusEmail").mockResolvedValue(undefined);
  });

  test("claimDueDeletionRequests marks requests in progress and schedules jobs", async () => {
    vi.spyOn(prisma.accountDeletionRequest, "findMany").mockResolvedValue([
      { id: "req_1", userId: "user_a" },
      { id: "req_2", userId: "user_b" }
    ] as any);
    vi.spyOn(prisma.user, "findUnique")
      .mockResolvedValueOnce({ deletionHold: false, billingStatus: "paid" } as any)
      .mockResolvedValueOnce({ deletionHold: false, billingStatus: "paid" } as any);
    vi.spyOn(prisma.accountDeletionRequest, "updateMany").mockResolvedValue({ count: 1 } as any);
    vi.spyOn(prisma.deletionAuditLog, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.deletionAuditLog, "create").mockResolvedValue({} as any);

    const claimed = await claimDueDeletionRequests(10);

    expect(claimed).toEqual(["req_1", "req_2"]);
    expect(prisma.accountDeletionRequest.updateMany).toHaveBeenCalledTimes(2);
  });

  test("runAccountDeletionEraser completes request and scrubs data", async () => {
    vi.spyOn(prisma.accountDeletionRequest, "findUnique").mockResolvedValue({
      id: "req_100",
      userId: "user_1",
      status: "in_progress"
    } as any);
    vi.spyOn(prisma.user, "findUnique").mockResolvedValueOnce({
      email: "user@example.com",
      deletionHold: false,
      billingStatus: "paid"
    } as any);
    vi.spyOn(prisma.deletionAuditLog, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.deletionAuditLog, "create").mockResolvedValue({} as any);
    vi.spyOn(prisma, "$transaction").mockImplementation(async (cb: any) => {
      const tx = {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            email: "user@example.com",
            phoneNumber: "+15551234567",
            accountStatus: "pending_deletion",
            deletionRequestedAt: new Date(),
            deletionExecutableAt: new Date()
          }),
          update: vi.fn()
        },
        profile: {
          findUnique: vi.fn().mockResolvedValue({ photos: ["users/u1/photo.jpg"] }),
          deleteMany: vi.fn()
        },
        profileEmbedding: { deleteMany: vi.fn() },
        valuesMap: { deleteMany: vi.fn() },
        preferences: { deleteMany: vi.fn() },
        accountDeletionRequest: {
          update: vi.fn().mockResolvedValue({ userId: "user_1", requestedAt: new Date() })
        },
        deletionAuditLog: {
          findFirst: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({})
        },
        userContactPref: { deleteMany: vi.fn() },
        conciergeOptIn: { deleteMany: vi.fn() },
        conciergeMessageLog: { deleteMany: vi.fn() },
        smsSendQuota: { deleteMany: vi.fn() },
        dataDeletionRequest: { deleteMany: vi.fn() },
        consent: { deleteMany: vi.fn() },
        verificationSession: { deleteMany: vi.fn() },
        experimentAssignment: { deleteMany: vi.fn() },
        riskScore: { deleteMany: vi.fn() },
        userLike: { deleteMany: vi.fn() },
        report: { deleteMany: vi.fn() },
        moderationEvent: { deleteMany: vi.fn() },
        inboundMessage: { deleteMany: vi.fn() }
      };
      return cb(tx as any);
    });

    const result = await runAccountDeletionEraser("req_100");

    expect(result).toBe("completed");
    expect(deletionExternal.deleteStorageObjects).toHaveBeenCalled();
    expect(deletionExternal.purgeSearchProviders).toHaveBeenCalled();
    expect(deletionExternal.purgeCachesAndQueues).toHaveBeenCalled();
    expect(providerScrubbers.scrubTwilioResources).toHaveBeenCalled();
    expect(providerScrubbers.scrubEmailProviders).toHaveBeenCalled();
    expect(providerScrubbers.scrubAnalyticsProviders).toHaveBeenCalled();
    expect(providerScrubbers.scrubCrmRecords).toHaveBeenCalled();
    expect(providerScrubbers.purgeWarehouseRecords).toHaveBeenCalled();
    expect(providerScrubbers.closeBillingAccount).toHaveBeenCalled();
    expect(emailService.sendDeletionStatusEmail).toHaveBeenCalledWith("user@example.com", "completed");
  });

  test("runAccountDeletionEraser marks blocked when transaction fails", async () => {
    vi.spyOn(prisma.accountDeletionRequest, "findUnique").mockResolvedValue({
      id: "req_200",
      userId: "user_2",
      status: "in_progress"
    } as any);
    vi.spyOn(prisma.user, "findUnique").mockResolvedValueOnce({
      email: null,
      deletionHold: false,
      billingStatus: "paid"
    } as any);
    vi.spyOn(prisma, "$transaction").mockImplementation(async () => {
      throw new Error("boom");
    });
    vi.spyOn(prisma.deletionAuditLog, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.deletionAuditLog, "create").mockResolvedValue({} as any);
    vi.spyOn(prisma.accountDeletionRequest, "update").mockResolvedValue({} as any);

    const result = await runAccountDeletionEraser("req_200");

    expect(result).toBe("blocked");
    expect(prisma.accountDeletionRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "req_200" },
        data: expect.objectContaining({ status: "blocked" })
      })
    );
    expect(emailService.sendDeletionStatusEmail).not.toHaveBeenCalled();
  });
});
