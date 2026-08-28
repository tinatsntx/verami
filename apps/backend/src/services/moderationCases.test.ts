import { describe, expect, it, vi } from "vitest";

import { prisma } from "../db/prisma";
import { applyModerationCaseAction } from "./moderationCases";

describe("moderation case trust actions", () => {
  it("locks the member and supersedes active Face Check work before requiring reverification", async () => {
    const now = new Date("2026-08-28T05:00:00.000Z");
    const subjectId = "11111111-1111-4111-8111-111111111111";
    const currentCase = {
      id: "case-1",
      source: "member_report",
      severity: "HIGH",
      status: "OPEN",
      assigneeAdminId: null,
      reportId: null,
      resolutionSummary: null,
      createdAt: now,
      updatedAt: now,
      firstQueuedAt: now,
      firstAssignedAt: null,
      slaWarnAt: null,
      slaDueAt: null,
      resolvedAt: null,
      reopenedAt: null,
      metadata: null,
      evidenceJson: null,
      subjectUserId: subjectId,
    };
    const subjectBefore = {
      id: subjectId,
      moderationState: "CLEAR",
      moderationReason: null,
      moderationUpdatedAt: null,
      selfieStatus: "approved",
      faceCheckStatus: "passed",
      faceCheckPassedAt: now,
    };
    const queryRaw = vi.fn().mockResolvedValue([{ id: subjectId }]);
    const supersedeAttempts = vi.fn().mockResolvedValue({ count: 1 });
    const updateUser = vi.fn().mockResolvedValue({
      ...subjectBefore,
      moderationState: "REVERIFY_REQUIRED",
      faceCheckStatus: "needs_retry",
      faceCheckPassedAt: null,
    });
    const tx = {
      $queryRaw: queryRaw,
      moderationCase: {
        findUnique: vi.fn().mockResolvedValue(currentCase),
        update: vi.fn().mockResolvedValue({ ...currentCase, metadata: { lastAction: "reverify_user" } }),
      },
      faceCheckAttempt: { updateMany: supersedeAttempts },
      user: {
        findUnique: vi.fn().mockResolvedValue(subjectBefore),
        update: updateUser,
      },
      moderationCaseEvent: { create: vi.fn().mockResolvedValue({ id: "event-1" }) },
      adminAudit: { create: vi.fn().mockResolvedValue({ id: "audit-1" }) },
    };
    const transaction = vi.spyOn(prisma, "$transaction").mockImplementationOnce(
      async (callback: any) => callback(tx),
    );

    try {
      await applyModerationCaseAction("case-1", "admin-1", "reverify_user", "fresh check required");
    } finally {
      transaction.mockRestore();
    }

    expect(supersedeAttempts).toHaveBeenCalledWith({
      where: {
        userId: subjectId,
        status: { in: ["pending", "processing"] },
      },
      data: {
        status: "needs_retry",
        reasonCodes: ["reverify_required"],
        processingError: null,
      },
    });
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      supersedeAttempts.mock.invocationCallOrder[0],
    );
    expect(supersedeAttempts.mock.invocationCallOrder[0]).toBeLessThan(
      updateUser.mock.invocationCallOrder[0],
    );
    expect(updateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: subjectId },
        data: expect.objectContaining({
          moderationState: "REVERIFY_REQUIRED",
          faceCheckStatus: "needs_retry",
          faceCheckPassedAt: null,
        }),
      }),
    );
  });
});
