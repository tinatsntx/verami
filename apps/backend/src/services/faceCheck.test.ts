import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../db/prisma";
import * as domainEvents from "./domainEvents";
import * as faceCheck from "./faceCheck";
import * as referralProgram from "./referralProgram";
import * as trustMediaStorage from "./trustMediaStorage";
import * as shared from "@duet/shared";
import * as selfieVerification from "./selfieVerification";

const attemptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userId = "11111111-1111-4111-8111-111111111111";

function buildDetection(noseX: number) {
  return {
    faceCount: 1,
    confidence: 0.98,
    box: { x: 0.2, y: 0.2, width: 0.4, height: 0.5 },
    landmarks: {
      leftEye: { x: 10, y: 20 },
      rightEye: { x: 20, y: 20 },
      nose: { x: noseX, y: 28 },
      mouthLeft: { x: 12, y: 34 },
      mouthRight: { x: 18, y: 34 },
    },
  };
}

describe("faceCheck processing", () => {
  const faceCheckCountMock = vi.spyOn(prisma.faceCheckAttempt, "count");
  const faceCheckCreateMock = vi.spyOn(prisma.faceCheckAttempt, "create");
  const faceCheckUpdateManyMock = vi.spyOn(prisma.faceCheckAttempt, "updateMany");
  const faceCheckFindUniqueMock = vi.spyOn(prisma.faceCheckAttempt, "findUnique");
  const userFindManyMock = vi.spyOn(prisma.user, "findMany");
  const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
  const userUpdateMock = vi.spyOn(prisma.user, "update");
  const transactionMock = vi.spyOn(prisma, "$transaction");
  const queryRawMock = vi.spyOn(prisma, "$queryRaw");
  const downloadTrustMediaMock = vi.spyOn(trustMediaStorage, "downloadTrustMedia");
  const verifySelfieMock = vi.spyOn(selfieVerification, "verifySelfie");
  const detectFaceAndLandmarksMock = vi.spyOn(shared, "detectFaceAndLandmarks");
  const computeFaceEmbeddingMock = vi.spyOn(shared, "computeFaceEmbedding");
  const maybeHandleAcceptedUserMock = vi.spyOn(referralProgram, "maybeHandleAcceptedUser");
  const emitUserVerificationUpdatedMock = vi.spyOn(domainEvents, "emitUserVerificationUpdated");
  const recordDomainEventMock = vi.spyOn(domainEvents, "recordDomainEvent");

  beforeAll(() => {
    process.env.NODE_ENV = "test";
  });

  beforeEach(() => {
    process.env.FACE_CHECK_ENABLE_DUPLICATE_SCAN = "false";
    process.env.FACE_CHECK_STORE_RAW_IMAGES = "true";

    faceCheckCountMock.mockReset();
    faceCheckCreateMock.mockReset();
    faceCheckUpdateManyMock.mockReset();
    faceCheckFindUniqueMock.mockReset();
    userFindManyMock.mockReset();
    userFindUniqueMock.mockReset();
    userUpdateMock.mockReset();
    transactionMock.mockReset();
    transactionMock.mockImplementation(async (callback: any) => callback(prisma) as never);
    queryRawMock.mockReset();
    queryRawMock.mockResolvedValue([{ id: userId }] as never);
    downloadTrustMediaMock.mockReset();
    verifySelfieMock.mockReset();
    detectFaceAndLandmarksMock.mockReset();
    computeFaceEmbeddingMock.mockReset();
    maybeHandleAcceptedUserMock.mockReset();
    emitUserVerificationUpdatedMock.mockReset();
    recordDomainEventMock.mockReset();

    userFindManyMock.mockResolvedValue([]);
    faceCheckUpdateManyMock.mockResolvedValue({ count: 0 });
    maybeHandleAcceptedUserMock.mockResolvedValue(undefined as never);
    emitUserVerificationUpdatedMock.mockResolvedValue(undefined as never);
    recordDomainEventMock.mockResolvedValue(undefined as never);
  });

  it("does not enforce the daily retry cap for first-time users without reference photos", async () => {
    faceCheckCountMock.mockResolvedValue(999 as never);
    faceCheckCreateMock.mockResolvedValue({
      id: attemptId,
    } as never);
    userFindUniqueMock.mockResolvedValueOnce({
      selfieUrl: null,
      profile: { photos: [] },
    } as never);
    userUpdateMock.mockResolvedValue(undefined as never);

    const result = await faceCheck.createFaceCheckAttempt(userId);

    expect(result.attemptId).toBe(attemptId);
    expect(result.challengeSteps).toHaveLength(3);
    expect(faceCheckCountMock).not.toHaveBeenCalled();
    expect(queryRawMock).toHaveBeenCalledOnce();
    expect(faceCheckUpdateManyMock).toHaveBeenCalledWith({
      where: {
        userId,
        status: { in: ["pending", "processing"] },
      },
      data: {
        status: "needs_retry",
        reasonCodes: ["facecheck_superseded"],
        processingError: null,
      },
    });
    expect(queryRawMock.mock.invocationCallOrder[0]).toBeLessThan(
      faceCheckCreateMock.mock.invocationCallOrder[0],
    );
    expect(faceCheckUpdateManyMock.mock.invocationCallOrder[0]).toBeLessThan(
      faceCheckCreateMock.mock.invocationCallOrder[0],
    );
    expect(userUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: userId },
        data: expect.objectContaining({
          faceCheckStatus: "pending",
        }),
      }),
    );
  });

  it("refuses to process an attempt that was not atomically claimed", async () => {
    faceCheckFindUniqueMock.mockResolvedValueOnce({
      id: attemptId,
      userId,
      challengeSteps: ["front", "left", "right"],
      selfieKeys: {},
      stepCapturedAt: {},
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      status: "pending",
    } as never);

    await expect(faceCheck.processFaceCheckAttempt(attemptId)).rejects.toThrow(
      "facecheck_attempt_not_claimed",
    );
    expect(downloadTrustMediaMock).not.toHaveBeenCalled();
  });

  it("expires a claimed attempt without running image inference", async () => {
    faceCheckFindUniqueMock.mockResolvedValueOnce({
      id: attemptId,
      userId,
      challengeSteps: ["front", "left", "right"],
      selfieKeys: {},
      stepCapturedAt: {},
      createdAt: new Date(Date.now() - 120_000),
      expiresAt: new Date(Date.now() - 60_000),
      status: "processing",
    } as never);
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: userId }]),
      faceCheckAttempt: {
        findUnique: vi.fn().mockResolvedValue({
          id: attemptId,
          userId,
          selfieKeys: {},
          status: "processing",
        }),
        findFirst: vi.fn().mockResolvedValue({ id: attemptId }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        update: vi.fn().mockResolvedValue(undefined),
      },
    };
    transactionMock.mockImplementation(async (callback: any) => callback(tx) as never);

    const result = await faceCheck.processFaceCheckAttempt(attemptId);

    expect(result).toMatchObject({
      status: "needs_retry",
      reasonCodes: ["facecheck_attempt_expired"],
    });
    expect(downloadTrustMediaMock).not.toHaveBeenCalled();
    expect(tx.faceCheckAttempt.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: attemptId, status: "processing" } }),
    );
  });

  it("passes a first-time face check without requiring a prior profile photo baseline", async () => {
    faceCheckFindUniqueMock.mockResolvedValueOnce({
      id: attemptId,
      userId,
      challengeSteps: ["front", "left", "right"],
      selfieKeys: {
        front: "facecheck/front.jpg",
        left: "facecheck/left.jpg",
        right: "facecheck/right.jpg",
      },
      stepCapturedAt: {
        front: "2026-03-05T12:00:01.000Z",
        left: "2026-03-05T12:00:02.000Z",
        right: "2026-03-05T12:00:03.000Z",
      },
      createdAt: new Date("2026-03-05T12:00:00.000Z"),
      status: "processing",
      expiresAt: new Date(Date.now() + 60_000),
    } as never);
    userFindUniqueMock.mockResolvedValueOnce({
      selfieUrl: null,
      profile: { photos: [] },
    } as never);
    downloadTrustMediaMock.mockResolvedValue(Buffer.from("image") as never);
    verifySelfieMock.mockResolvedValue({
      decision: "approve",
      reason: "auto_approved",
    } as never);
    detectFaceAndLandmarksMock
      .mockResolvedValueOnce(buildDetection(15) as never)
      .mockResolvedValueOnce(buildDetection(13) as never)
      .mockResolvedValueOnce(buildDetection(17) as never);
    computeFaceEmbeddingMock
      .mockResolvedValueOnce([1, 0, 0] as never)
      .mockResolvedValueOnce([0.99, 0.03, 0] as never)
      .mockResolvedValueOnce([0.98, 0.06, 0] as never);

    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: userId }]),
      faceCheckAttempt: {
        findFirst: vi.fn().mockResolvedValue({ id: attemptId }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({
          selfieStatus: "none",
          phoneVerified: false,
        }),
        update: vi.fn().mockResolvedValue(undefined),
      },
    };
    transactionMock.mockImplementation(async (callback: any) => callback(tx) as never);

    const result = await faceCheck.processFaceCheckAttempt(attemptId);

    expect(result.status).toBe("passed");
    expect(result.reasonCodes).toEqual([]);
    expect(result.profileMatchScore).toBe(0);
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.faceCheckAttempt.findFirst.mock.invocationCallOrder[0],
    );
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: userId },
        data: expect.objectContaining({
          faceCheckStatus: "passed",
          selfieStatus: "approved",
        }),
      }),
    );
    expect(maybeHandleAcceptedUserMock).not.toHaveBeenCalled();
  });

  it("does not fail an intake face check on heuristic pose-only reasons", async () => {
    faceCheckFindUniqueMock.mockResolvedValueOnce({
      id: attemptId,
      userId,
      challengeSteps: ["front", "left", "smile"],
      selfieKeys: {
        front: "facecheck/front.jpg",
        left: "facecheck/left.jpg",
        smile: "facecheck/smile.jpg",
      },
      stepCapturedAt: {
        front: "2026-03-05T12:00:01.000Z",
        left: "2026-03-05T12:00:02.000Z",
        smile: "2026-03-05T12:00:03.000Z",
      },
      createdAt: new Date("2026-03-05T12:00:00.000Z"),
      status: "processing",
      expiresAt: new Date(Date.now() + 60_000),
    } as never);
    userFindUniqueMock.mockResolvedValueOnce({
      selfieUrl: null,
      profile: { photos: [] },
    } as never);
    downloadTrustMediaMock.mockResolvedValue(Buffer.from("image") as never);
    verifySelfieMock.mockResolvedValue({
      decision: "approve",
      reason: "auto_approved",
    } as never);
    detectFaceAndLandmarksMock
      .mockResolvedValueOnce(buildDetection(15) as never)
      .mockResolvedValueOnce(buildDetection(15) as never)
      .mockResolvedValueOnce(buildDetection(15) as never);
    computeFaceEmbeddingMock
      .mockResolvedValueOnce([1, 0, 0] as never)
      .mockResolvedValueOnce([0.99, 0.03, 0] as never)
      .mockResolvedValueOnce([0.98, 0.06, 0] as never);

    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: userId }]),
      faceCheckAttempt: {
        findFirst: vi.fn().mockResolvedValue({ id: attemptId }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({
          selfieStatus: "none",
          phoneVerified: false,
        }),
        update: vi.fn().mockResolvedValue(undefined),
      },
    };
    transactionMock.mockImplementation(async (callback: any) => callback(tx) as never);

    const result = await faceCheck.processFaceCheckAttempt(attemptId);

    expect(result.status).toBe("passed");
    expect(result.reasonCodes).toEqual([]);
    expect(result.liveness.reasonCodes).toContain("left_pose_change_too_small");
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: userId },
        data: expect.objectContaining({
          faceCheckStatus: "passed",
        }),
      }),
    );
  });
});
