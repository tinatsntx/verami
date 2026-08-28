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
  const faceCheckFindUniqueMock = vi.spyOn(prisma.faceCheckAttempt, "findUnique");
  const userFindManyMock = vi.spyOn(prisma.user, "findMany");
  const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
  const userUpdateMock = vi.spyOn(prisma.user, "update");
  const transactionMock = vi.spyOn(prisma, "$transaction");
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
    faceCheckFindUniqueMock.mockReset();
    userFindManyMock.mockReset();
    userFindUniqueMock.mockReset();
    userUpdateMock.mockReset();
    transactionMock.mockReset();
    downloadTrustMediaMock.mockReset();
    verifySelfieMock.mockReset();
    detectFaceAndLandmarksMock.mockReset();
    computeFaceEmbeddingMock.mockReset();
    maybeHandleAcceptedUserMock.mockReset();
    emitUserVerificationUpdatedMock.mockReset();
    recordDomainEventMock.mockReset();

    userFindManyMock.mockResolvedValue([]);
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
    expect(userUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: userId },
        data: expect.objectContaining({
          faceCheckStatus: "pending",
        }),
      }),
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
      status: "pending",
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
      faceCheckAttempt: {
        update: vi.fn().mockResolvedValue(undefined),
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
      status: "pending",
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
      faceCheckAttempt: {
        update: vi.fn().mockResolvedValue(undefined),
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
