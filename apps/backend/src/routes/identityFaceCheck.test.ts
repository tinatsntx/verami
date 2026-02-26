import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import * as faceCheckService from "../services/faceCheck";
import * as faceCheckQueue from "../services/faceCheckQueue";
import * as trustMediaStorage from "../services/trustMediaStorage";

const app = createApp();
const userId = "11111111-1111-4111-8111-111111111111";

const createFaceCheckAttemptMock = vi.spyOn(faceCheckService, "createFaceCheckAttempt");
const faceCheckEnabledMock = vi.spyOn(faceCheckService, "faceCheckEnabled");
const getFaceCheckStateMock = vi.spyOn(faceCheckService, "getFaceCheckState");
const saveFaceCheckStepKeyMock = vi.spyOn(faceCheckService, "saveFaceCheckStepKey");
const enqueueFaceCheckAttemptMock = vi.spyOn(faceCheckQueue, "enqueueFaceCheckAttempt");
const uploadFaceCheckMediaMock = vi.spyOn(trustMediaStorage, "uploadFaceCheckMedia");
const faceCheckAttemptFindUniqueMock = vi.spyOn(prisma.faceCheckAttempt, "findUnique");

function authHeader() {
  process.env.JWT_SECRET = "test-jwt-secret";
  const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET);
  return `Bearer ${token}`;
}

describe("facecheck identity routes", () => {
  beforeEach(() => {
    process.env.FACE_CHECK_MODE = "optional";
    createFaceCheckAttemptMock.mockReset();
    faceCheckEnabledMock.mockReset();
    getFaceCheckStateMock.mockReset();
    saveFaceCheckStepKeyMock.mockReset();
    enqueueFaceCheckAttemptMock.mockReset();
    uploadFaceCheckMediaMock.mockReset();
    faceCheckAttemptFindUniqueMock.mockReset();

    faceCheckEnabledMock.mockReturnValue(true);
  });

  it("creates a facecheck attempt and returns upload URLs", async () => {
    createFaceCheckAttemptMock.mockResolvedValue({
      attemptId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      requiredSteps: ["front", "left", "right"],
      optionalSteps: ["smile"],
    });

    const response = await request(app).post("/api/identity/facecheck/attempt").set("Authorization", authHeader()).send({}).expect(201);

    expect(response.body.ok).toBe(true);
    expect(response.body.requiredSteps).toEqual(["front", "left", "right"]);
    expect(response.body.uploadUrls.front).toContain("/api/identity/facecheck/attempt/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/upload");
  });

  it("uploads a facecheck step and saves the storage key", async () => {
    const attemptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    faceCheckAttemptFindUniqueMock.mockResolvedValue({
      id: attemptId,
      userId,
      status: "pending",
    } as never);
    uploadFaceCheckMediaMock.mockResolvedValue(`verification/facecheck/${userId}/${attemptId}/front.jpg`);
    saveFaceCheckStepKeyMock.mockResolvedValue(undefined);

    const response = await request(app)
      .post(`/api/identity/facecheck/attempt/${attemptId}/upload?step=front`)
      .set("Authorization", authHeader())
      .attach("file", Buffer.from("front-image"), { filename: "front.jpg", contentType: "image/jpeg" })
      .expect(200);

    expect(response.body).toMatchObject({
      ok: true,
      attemptId,
      step: "front",
      uploaded: true,
    });
    expect(uploadFaceCheckMediaMock).toHaveBeenCalledTimes(1);
    expect(saveFaceCheckStepKeyMock).toHaveBeenCalledWith(
      attemptId,
      "front",
      `verification/facecheck/${userId}/${attemptId}/front.jpg`,
    );
  });

  it("queues a submitted facecheck attempt", async () => {
    const attemptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    faceCheckAttemptFindUniqueMock.mockResolvedValue({
      id: attemptId,
      userId,
    } as never);

    const response = await request(app)
      .post(`/api/identity/facecheck/attempt/${attemptId}/submit`)
      .set("Authorization", authHeader())
      .send({})
      .expect(202);

    expect(response.body).toMatchObject({ ok: true, queued: true, attemptId });
    expect(enqueueFaceCheckAttemptMock).toHaveBeenCalledWith(attemptId);
  });

  it("returns facecheck status payload", async () => {
    getFaceCheckStateMock.mockResolvedValue({
      enabled: true,
      mode: "optional",
      status: "passed",
      lastReason: null,
      passedAt: new Date().toISOString(),
      duplicateRiskScore: 0.12,
      latestAttemptId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      nextAction: "complete",
    });

    const response = await request(app).get("/api/identity/facecheck/status").set("Authorization", authHeader()).expect(200);

    expect(response.body.ok).toBe(true);
    expect(response.body.status).toBe("passed");
    expect(response.body.nextAction).toBe("complete");
  });
});
