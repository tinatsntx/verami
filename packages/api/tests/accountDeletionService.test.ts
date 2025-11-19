import { beforeEach, describe, expect, test, vi } from "vitest";
import { claimDueDeletionRequests, runAccountDeletionEraser } from "../src/services/accountDeletionService";

const prismaMocks = vi.hoisted(() => ({
  accountDeletionRequest: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn()
  },
  user: {
    findUnique: vi.fn(),
    update: vi.fn()
  },
  deletionAuditLog: {
    findFirst: vi.fn(),
    create: vi.fn()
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
  inboundMessage: { deleteMany: vi.fn() },
  $transaction: vi.fn()
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: prismaMocks
}));

describe("account deletion service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.ACCOUNT_DELETION_KILL_SWITCH;
  });

  test("claimDueDeletionRequests marks requests in progress and schedules jobs", async () => {
    prismaMocks.accountDeletionRequest.findMany.mockResolvedValue([
      { id: "req_1", userId: "user_a" },
      { id: "req_2", userId: "user_b" }
    ]);
    prismaMocks.accountDeletionRequest.updateMany.mockResolvedValue({ count: 1 });
    prismaMocks.deletionAuditLog.findFirst.mockResolvedValue(null);
    prismaMocks.deletionAuditLog.create.mockResolvedValue({});

    const claimed = await claimDueDeletionRequests(10);

    expect(claimed).toEqual(["req_1", "req_2"]);
    expect(prismaMocks.accountDeletionRequest.updateMany).toHaveBeenCalledTimes(2);
  });

  test("runAccountDeletionEraser completes request and scrubs data", async () => {
    prismaMocks.accountDeletionRequest.findUnique.mockResolvedValue({
      id: "req_100",
      userId: "user_1",
      status: "in_progress"
    });
    prismaMocks.$transaction.mockImplementation(async (cb) => {
      const tx = {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            phoneNumber: "+15551234567",
            accountStatus: "pending_deletion",
            deletionRequestedAt: new Date(),
            deletionExecutableAt: new Date()
          }),
          update: vi.fn()
        },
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
  });

  test("runAccountDeletionEraser marks blocked when transaction fails", async () => {
    prismaMocks.accountDeletionRequest.findUnique.mockResolvedValue({
      id: "req_200",
      userId: "user_2",
      status: "in_progress"
    });
    prismaMocks.$transaction.mockImplementation(async () => {
      throw new Error("boom");
    });
    prismaMocks.deletionAuditLog.findFirst.mockResolvedValue(null);
    prismaMocks.deletionAuditLog.create.mockResolvedValue({});
    prismaMocks.accountDeletionRequest.update.mockResolvedValue({});

    const result = await runAccountDeletionEraser("req_200");

    expect(result).toBe("blocked");
    expect(prismaMocks.accountDeletionRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "req_200" },
        data: expect.objectContaining({ status: "blocked" })
      })
    );
  });
});
