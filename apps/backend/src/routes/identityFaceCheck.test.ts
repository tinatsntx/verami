import jwt from "jsonwebtoken";
import request from "supertest";
import type { Express } from "express";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../db/prisma";

const userId = "11111111-1111-4111-8111-111111111111";

let app: Express;
let createFaceCheckAttemptMock: any;
let faceCheckEnabledMock: any;
let getFaceCheckStateMock: any;
let saveFaceCheckStepKeyMock: any;
let validateFaceCheckStepUploadMock: any;
let uploadFaceCheckMediaMock: any;
let deleteTrustMediaMock: any;
const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");

function authHeader() {
  process.env.JWT_SECRET = "test-jwt-secret";
  const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET);
  return `Bearer ${token}`;
}

describe("facecheck identity routes", () => {
  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.PAYPAL_CLIENT_ID = "test-paypal-client";
    process.env.PAYPAL_CLIENT_SECRET = "test-paypal-secret";
    process.env.PAYPAL_WEBHOOK_ID = "test-paypal-webhook";
    process.env.STRIPE_SECRET_KEY = "sk_test_stub";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_stub";

    const [appModule, faceCheckServiceModule, trustMediaStorageModule] =
      await Promise.all([
        import("../app.js"),
        import("../services/faceCheck.js"),
        import("../services/trustMediaStorage.js"),
      ]);

    app = appModule.createApp();

    createFaceCheckAttemptMock = vi.spyOn(faceCheckServiceModule, "createFaceCheckAttempt");
    faceCheckEnabledMock = vi.spyOn(faceCheckServiceModule, "faceCheckEnabled");
    getFaceCheckStateMock = vi.spyOn(faceCheckServiceModule, "getFaceCheckState");
    saveFaceCheckStepKeyMock = vi.spyOn(faceCheckServiceModule, "saveFaceCheckStepKey");
    validateFaceCheckStepUploadMock = vi.spyOn(faceCheckServiceModule, "validateFaceCheckStepUpload");
    uploadFaceCheckMediaMock = vi.spyOn(trustMediaStorageModule, "uploadFaceCheckMedia");
    deleteTrustMediaMock = vi.spyOn(trustMediaStorageModule, "deleteTrustMedia");
  });

  beforeEach(() => {
    process.env.FACE_CHECK_MODE = "optional";
    createFaceCheckAttemptMock.mockReset();
    faceCheckEnabledMock.mockReset();
    getFaceCheckStateMock.mockReset();
    saveFaceCheckStepKeyMock.mockReset();
    validateFaceCheckStepUploadMock.mockReset();
    uploadFaceCheckMediaMock.mockReset();
    deleteTrustMediaMock.mockReset();
    userFindUniqueMock.mockReset().mockResolvedValue({ id: userId } as any);
    faceCheckEnabledMock.mockReturnValue(true);
    validateFaceCheckStepUploadMock.mockResolvedValue(undefined);
    deleteTrustMediaMock.mockResolvedValue(undefined);
  });

  it("creates a facecheck attempt and returns challenge steps with nonces", async () => {
    createFaceCheckAttemptMock.mockResolvedValue({
      attemptId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      challengeSteps: ["front", "left", "right"],
      stepNonces: {
        front: "nonce-front",
        left: "nonce-left",
        right: "nonce-right",
      },
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });

    const response = await request(app).post("/api/identity/facecheck/attempt").set("Authorization", authHeader()).send({}).expect(201);

    expect(response.body.ok).toBe(true);
    expect(response.body.challengeSteps).toEqual(["front", "left", "right"]);
    expect(response.body.steps).toHaveLength(3);
    expect(response.body.steps[0]).toMatchObject({
      step: "front",
      nonce: "nonce-front",
    });
  });

  it("rejects upload when nonce is missing", async () => {
    const attemptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    await request(app)
      .post(`/api/identity/facecheck/attempt/${attemptId}/upload?step=front`)
      .set("Authorization", authHeader())
      .attach("file", Buffer.from("front-image"), { filename: "front.jpg", contentType: "image/jpeg" })
      .expect(400);
  });

  it("uploads a facecheck step with nonce and saves step metadata", async () => {
    const attemptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    uploadFaceCheckMediaMock.mockResolvedValue(`verification/facecheck/${userId}/${attemptId}/front.jpg`);
    saveFaceCheckStepKeyMock.mockResolvedValue({ capturedSteps: 1, totalSteps: 3 });

    const response = await request(app)
      .post(`/api/identity/facecheck/attempt/${attemptId}/upload?step=front&nonce=nonce-front`)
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
      expect.objectContaining({
        attemptId,
        userId,
        step: "front",
        nonce: "nonce-front",
      }),
    );
  });

  it("maps expired facecheck challenge uploads to 410", async () => {
    const attemptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    validateFaceCheckStepUploadMock.mockRejectedValue(new Error("facecheck_attempt_expired"));

    await request(app)
      .post(`/api/identity/facecheck/attempt/${attemptId}/upload?step=front&nonce=nonce-front`)
      .set("Authorization", authHeader())
      .attach("file", Buffer.from("front-image"), { filename: "front.jpg", contentType: "image/jpeg" })
      .expect(410);

    expect(uploadFaceCheckMediaMock).not.toHaveBeenCalled();
  });

  it("removes an uploaded object when a concurrent step save is rejected", async () => {
    const attemptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const storageKey = `verification/facecheck/${userId}/${attemptId}/front.jpg`;
    uploadFaceCheckMediaMock.mockResolvedValue(storageKey);
    saveFaceCheckStepKeyMock.mockRejectedValue(new Error("facecheck_step_already_uploaded"));

    await request(app)
      .post(`/api/identity/facecheck/attempt/${attemptId}/upload?step=front&nonce=nonce-front`)
      .set("Authorization", authHeader())
      .attach("file", Buffer.from("front-image"), { filename: "front.jpg", contentType: "image/jpeg" })
      .expect(409);

    expect(deleteTrustMediaMock).toHaveBeenCalledWith("facecheck", storageKey);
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
