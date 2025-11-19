import { beforeEach, describe, expect, test, vi } from "vitest";
import { executeDueAccountDeletions } from "../src/services/accountDeletionService";

const prismaMocks = vi.hoisted(() => ({
  accountDeletionRequest: {
    create: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn()
  },
  deletionAuditLog: {
    findFirst: vi.fn(),
    create: vi.fn()
  },
  user: {
    findUnique: vi.fn(),
    update: vi.fn()
  },
  $transaction: vi.fn()
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: prismaMocks
}));

function createDeleteManyMock() {
  return vi.fn().mockResolvedValue({ count: 0 });
}

function createTxMocks() {
  return {
    user: {
      findUnique: vi.fn(),
      update: vi.fn()
    },
    userContactPref: { deleteMany: createDeleteManyMock() },
    conciergeOptIn: { deleteMany: createDeleteManyMock() },
    conciergeMessageLog: { deleteMany: createDeleteManyMock() },
    smsSendQuota: { deleteMany: createDeleteManyMock() },
    dataDeletionRequest: { deleteMany: createDeleteManyMock() },
    consent: { deleteMany: createDeleteManyMock() },
    verificationSession: { deleteMany: createDeleteManyMock() },
    experimentAssignment: { deleteMany: createDeleteManyMock() },
    riskScore: { deleteMany: createDeleteManyMock() },
    userLike: { deleteMany: createDeleteManyMock() },
    report: { deleteMany: createDeleteManyMock() },
    moderationEvent: { deleteMany: createDeleteManyMock() },
    inboundMessage: { deleteMany: createDeleteManyMock() },
    accountDeletionRequest: {
      update: vi.fn()
    },
    deletionAuditLog: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({})
    }
  };
}

describe("executeDueAccountDeletions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.ACCOUNT_DELETION_KILL_SWITCH;
  });

  test("scrubs data and completes due requests", async () => {
    const tx = createTxMocks();
    tx.user.findUnique.mockResolvedValue({
      phoneNumber: "+15551234567",
      accountStatus: "pending_deletion"
    });
    tx.accountDeletionRequest.update.mockResolvedValue({
      userId: "user_1",
      requestedAt: new Date(Date.now() - 5 * 60 * 1000)
    });
    prismaMocks.accountDeletionRequest.findMany.mockResolvedValue([{ id: "req_1", userId: "user_1" }]);
    prismaMocks.$transaction.mockImplementation(async (cb) => cb(tx));

    const processed = await executeDueAccountDeletions();

    expect(processed).toBe(1);
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: expect.stringContaining("deleted+user_1@"),
          accountStatus: "deleted"
        })
      })
    );
    expect(tx.accountDeletionRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "completed" })
      })
    );
  });

  test("marks request blocked when execution fails", async () => {
    prismaMocks.accountDeletionRequest.findMany.mockResolvedValue([{ id: "req_2", userId: "user_2" }]);
    prismaMocks.$transaction.mockImplementation(async () => {
      throw new Error("boom");
    });
    prismaMocks.accountDeletionRequest.update.mockResolvedValue({});
    prismaMocks.deletionAuditLog.findFirst.mockResolvedValue(null);
    prismaMocks.deletionAuditLog.create.mockResolvedValue({});

    const processed = await executeDueAccountDeletions();

    expect(processed).toBe(0);
    expect(prismaMocks.accountDeletionRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "req_2" },
        data: expect.objectContaining({ status: "blocked" })
      })
    );
  });
});
