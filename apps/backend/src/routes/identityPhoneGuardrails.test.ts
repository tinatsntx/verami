import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  userFindFirstMock,
  userFindUniqueMock,
  userUpdateMock,
  transactionMock,
  txUserFindFirstMock,
  txUserFindUniqueMock,
  txUserUpdateMock,
  startPhoneVerificationMock,
  checkPhoneVerificationMock,
  emitUserVerificationUpdatedMock,
  verifyTurnstileTokenMock,
} = vi.hoisted(() => ({
  userFindFirstMock: vi.fn(),
  userFindUniqueMock: vi.fn(),
  userUpdateMock: vi.fn(),
  transactionMock: vi.fn(),
  txUserFindFirstMock: vi.fn(),
  txUserFindUniqueMock: vi.fn(),
  txUserUpdateMock: vi.fn(),
  startPhoneVerificationMock: vi.fn(),
  checkPhoneVerificationMock: vi.fn(),
  emitUserVerificationUpdatedMock: vi.fn(),
  verifyTurnstileTokenMock: vi.fn(),
}));

vi.mock("../db/prisma", () => ({
  prisma: {
    user: {
      findFirst: userFindFirstMock,
      findUnique: userFindUniqueMock,
      update: userUpdateMock,
    },
    $transaction: transactionMock,
  },
}));

vi.mock("../services/phoneVerificationService", () => ({
  startPhoneVerification: startPhoneVerificationMock,
  checkPhoneVerification: checkPhoneVerificationMock,
}));

vi.mock("../services/twilioVerify", () => ({
  normalizePhoneNumber: (input: string) => (/^\+[1-9]\d{7,14}$/.test(input) ? input : null),
  sendVerificationCode: vi.fn().mockResolvedValue(undefined),
  checkVerificationCode: vi.fn().mockResolvedValue(true),
}));

vi.mock("../services/turnstile", () => ({
  verifyTurnstileToken: verifyTurnstileTokenMock,
}));

vi.mock("../services/domainEvents", () => ({
  emitUserVerificationUpdated: emitUserVerificationUpdatedMock,
}));

import { errorHandler } from "../middleware/errors";
import { resetPhoneVerificationGuards } from "../services/phoneVerificationGuard";
import { router as identityRouter } from "./identity";

const userId = "21000000-0000-0000-0000-000000000010";
const email = "identity-route@example.com";
const phone = "+12125550123";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).user = { id: userId };
    next();
  });
  app.use("/api/identity", identityRouter);
  app.use(errorHandler({ error: vi.fn() }));
  return app;
}

function phoneServiceError(code: string, retryAfterSeconds?: number): Error {
  return Object.assign(new Error(code), {
    code,
    ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
  });
}

describe("identity phone verification guardrails", () => {
  const app = buildApp();

  beforeEach(() => {
    vi.clearAllMocks();
    resetPhoneVerificationGuards();
    verifyTurnstileTokenMock.mockResolvedValue({ success: true });
    userFindFirstMock.mockResolvedValue(null);
    userFindUniqueMock.mockResolvedValue({
      id: userId,
      email,
      phoneNumber: phone,
      phoneVerified: false,
      selfieStatus: "pending",
    });
    userUpdateMock.mockResolvedValue({ id: userId });
    txUserFindFirstMock.mockResolvedValue(null);
    txUserFindUniqueMock.mockResolvedValue({ phoneVerified: true, selfieStatus: "pending" });
    txUserUpdateMock.mockResolvedValue({ phoneVerified: true, selfieStatus: "pending" });
    transactionMock.mockImplementation(async (callback: unknown) => {
      if (typeof callback !== "function") {
        return Promise.all(callback as Promise<unknown>[]);
      }
      return callback({
        user: {
          findFirst: txUserFindFirstMock,
          findUnique: txUserFindUniqueMock,
          update: txUserUpdateMock,
        },
      });
    });
    startPhoneVerificationMock.mockImplementation(async (input: { phone: string }) => ({
      ok: true,
      status: "pending",
      phone: input.phone,
    }));
    checkPhoneVerificationMock.mockResolvedValue({
      ok: true,
      status: "approved",
      phone,
      verifiedAt: "2026-08-07T12:00:00.000Z",
    });
  });

  it("delegates start to the hardened service and preserves the web response contract", async () => {
    const response = await request(app)
      .post("/api/identity/phone/start")
      .set("x-device-id", "device-1")
      .send({ phoneNumber: phone })
      .expect(200);

    expect(response.body).toEqual({ ok: true });
    expect(startPhoneVerificationMock).toHaveBeenCalledWith({
      email,
      phone,
      country: "US",
    });
    expect(userUpdateMock).toHaveBeenCalledWith({
      where: { id: userId },
      data: {
        phoneNumber: phone,
        phoneVerified: false,
        phoneVerifiedAt: null,
      },
    });
  });

  it.each([
    ["phone_send_cooldown", 429, "phone_send_cooldown"],
    ["phone_already_in_use", 400, "phone_already_in_use"],
    ["phone_not_mobile", 400, "phone_not_mobile"],
  ])("maps the %s start guard without changing the envelope", async (code, status, reason) => {
    startPhoneVerificationMock.mockRejectedValueOnce(phoneServiceError(code, 45));

    const response = await request(app)
      .post("/api/identity/phone/start")
      .send({ phoneNumber: phone })
      .expect(status);

    expect(response.body?.error?.details?.reason).toBe(reason);
  });

  it("enforces the hardened per-account start rate limit on the customer route", async () => {
    for (let index = 0; index < 6; index += 1) {
      const candidate = `+12125550${(200 + index).toString()}`;
      await request(app)
        .post("/api/identity/phone/start")
        .set("x-device-id", "device-rate")
        .send({ phoneNumber: candidate })
        .expect(200);
    }

    const limited = await request(app)
      .post("/api/identity/phone/start")
      .set("x-device-id", "device-rate")
      .send({ phoneNumber: "+12125550299" })
      .expect(429);

    expect(limited.body?.error?.details).toMatchObject({
      reason: "phone_rate_limited",
      dimension: "email",
    });
    expect(startPhoneVerificationMock).toHaveBeenCalledTimes(6);
  });

  it("binds code checks to the phone persisted by start", async () => {
    const response = await request(app)
      .post("/api/identity/phone/check")
      .send({ phoneNumber: "+12125550999", code: "000000" })
      .expect(400);

    expect(response.body?.error?.details?.reason).toBe("phone_mismatch");
    expect(checkPhoneVerificationMock).not.toHaveBeenCalled();
  });

  it("maps invalid-code and lockout guards on the customer route", async () => {
    checkPhoneVerificationMock.mockRejectedValueOnce(phoneServiceError("verification_code_invalid"));
    const invalid = await request(app)
      .post("/api/identity/phone/check")
      .send({ phoneNumber: phone, code: "111111" })
      .expect(400);
    expect(invalid.body?.error?.details?.reason).toBe("invalid_code");

    checkPhoneVerificationMock.mockRejectedValueOnce(phoneServiceError("verification_code_locked", 300));
    const locked = await request(app)
      .post("/api/identity/phone/check")
      .send({ phoneNumber: phone, code: "111111" })
      .expect(429);
    expect(locked.body?.error?.details).toMatchObject({
      reason: "verification_code_locked",
      retryAfterSeconds: 300,
    });
  });

  it("enforces the hardened per-phone check rate limit on the customer route", async () => {
    userFindUniqueMock.mockResolvedValue({
      id: userId,
      email,
      phoneNumber: phone,
      phoneVerified: true,
      selfieStatus: "pending",
    });

    for (let index = 0; index < 12; index += 1) {
      await request(app)
        .post("/api/identity/phone/check")
        .set("x-device-id", "device-check-rate")
        .send({ phoneNumber: phone, code: "000000" })
        .expect(200);
    }

    const limited = await request(app)
      .post("/api/identity/phone/check")
      .set("x-device-id", "device-check-rate")
      .send({ phoneNumber: phone, code: "000000" })
      .expect(429);

    expect(limited.body?.error?.details).toMatchObject({
      reason: "phone_rate_limited",
      dimension: "phone",
    });
    expect(checkPhoneVerificationMock).toHaveBeenCalledTimes(12);
  });

  it("preserves successful check output and emits the verification transition", async () => {
    const response = await request(app)
      .post("/api/identity/phone/check")
      .send({ phoneNumber: phone, code: "000000" })
      .expect(200);

    expect(response.body).toEqual({ ok: true, phoneVerified: true });
    expect(checkPhoneVerificationMock).toHaveBeenCalledWith({
      email,
      phone,
      code: "000000",
      country: "US",
    });
    expect(emitUserVerificationUpdatedMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        userId,
        phoneVerified: true,
        source: "phone_check",
      }),
    );
  });
});
