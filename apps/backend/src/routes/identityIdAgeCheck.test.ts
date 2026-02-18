import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import * as idAgeCheckProvider from "../services/idAgeCheckProvider";
import * as verificationMediaStorage from "../services/verificationMediaStorage";

const app = createApp();

const idAgeCheckSessionFindUniqueMock = vi.spyOn(prisma.idAgeCheckSession, "findUnique");
const idAgeCheckSessionUpdateMock = vi.spyOn(prisma.idAgeCheckSession, "update");
const uploadIdAgeCheckMediaMock = vi.spyOn(verificationMediaStorage, "uploadIdAgeCheckMedia");
const deleteVerificationMediaMock = vi.spyOn(verificationMediaStorage, "deleteVerificationMedia");
const getIdAgeCheckProviderMock = vi.spyOn(idAgeCheckProvider, "getIdAgeCheckProvider");

const providerVerifyMock = vi.fn();

describe("POST /api/identity/id-age-check/upload", () => {
  beforeEach(() => {
    process.env.ENABLE_ID_AGE_CHECK_FALLBACK = "1";
    idAgeCheckSessionFindUniqueMock.mockReset();
    idAgeCheckSessionUpdateMock.mockReset();
    uploadIdAgeCheckMediaMock.mockReset();
    deleteVerificationMediaMock.mockReset();
    getIdAgeCheckProviderMock.mockReset();
    providerVerifyMock.mockReset();

    getIdAgeCheckProviderMock.mockReturnValue({
      verify: providerVerifyMock,
    } as any);
  });

  it("persists coarse result fields and deletes raw verification media", async () => {
    idAgeCheckSessionFindUniqueMock.mockResolvedValue({
      token: "id-check-token",
      userId: "user-1",
      status: "active",
      expiresAt: new Date(Date.now() + 60_000),
    } as any);
    uploadIdAgeCheckMediaMock
      .mockResolvedValueOnce("verification/id-age-check/user-1/id-front.jpg")
      .mockResolvedValueOnce("verification/id-age-check/user-1/id-back.jpg")
      .mockResolvedValueOnce("verification/id-age-check/user-1/selfie.jpg");
    providerVerifyMock.mockResolvedValue({
      ageVerified: true,
      faceMatch: true,
      reasonCodes: ["stub_pass"],
      providerCheckId: "provider-check-1",
      provider: "stub",
    });
    idAgeCheckSessionUpdateMock.mockResolvedValue({ id: "session-1" } as any);
    deleteVerificationMediaMock.mockResolvedValue(undefined);

    const response = await request(app)
      .post("/api/identity/id-age-check/upload")
      .field("token", "id-check-token")
      .attach("idFront", Buffer.from("front"), { filename: "id-front.jpg", contentType: "image/jpeg" })
      .attach("idBack", Buffer.from("back"), { filename: "id-back.jpg", contentType: "image/jpeg" })
      .attach("selfie", Buffer.from("selfie"), { filename: "selfie.jpg", contentType: "image/jpeg" })
      .expect(200);

    expect(response.body.ok).toBe(true);
    expect(response.body.result).toMatchObject({
      ageVerified: true,
      faceMatch: true,
    });
    expect(idAgeCheckSessionUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { token: "id-check-token" },
        data: expect.objectContaining({
          status: "completed",
          providerCheckId: "provider-check-1",
          ageVerified: true,
          faceMatch: true,
        }),
      }),
    );
    expect(deleteVerificationMediaMock).toHaveBeenCalledTimes(3);
  });
});
