import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const TEST_EMAILS = [
  "phone-rate-limit@example.com",
  "phone-cooldown@example.com",
  "phone-owner@example.com",
  "phone-duplicate@example.com",
  "phone-lockout@example.com",
  "phone-velocity@example.com",
];

describeDb("phone verification guardrails", () => {
  let app: Express;
  let resetPhoneVerificationGuards: () => void;
  let resetPhoneVerificationAttemptGuards: () => void;

  beforeAll(async () => {
    process.env.JWT_SECRET = "test-jwt-secret";
    process.env.PHONE_VERIFICATION_PROVIDER = "mock";

    const [{ createApp }, guardModule, serviceModule] = await Promise.all([
      import("../app.js"),
      import("../services/phoneVerificationGuard.js"),
      import("../services/phoneVerificationService.js"),
    ]);

    app = createApp();
    resetPhoneVerificationGuards = guardModule.resetPhoneVerificationGuards;
    resetPhoneVerificationAttemptGuards = serviceModule.resetPhoneVerificationAttemptGuards;

    await ensureDatabaseReady();
  });

  beforeEach(async () => {
    resetPhoneVerificationGuards();
    resetPhoneVerificationAttemptGuards();
    await prisma.abuseSignal.deleteMany({
      where: {
        type: "signup_velocity",
        user: {
          email: { in: TEST_EMAILS },
        },
      },
    });
    await prisma.phoneVerification.deleteMany({
      where: {
        user: {
          email: { in: TEST_EMAILS },
        },
      },
    });
    await prisma.user.deleteMany({
      where: {
        email: { in: TEST_EMAILS },
      },
    });
  });

  afterAll(async () => {
    await prisma.abuseSignal.deleteMany({
      where: {
        type: "signup_velocity",
        user: {
          email: { in: TEST_EMAILS },
        },
      },
    });
    await prisma.phoneVerification.deleteMany({
      where: {
        user: {
          email: { in: TEST_EMAILS },
        },
      },
    });
    await prisma.user.deleteMany({
      where: {
        email: { in: TEST_EMAILS },
      },
    });
  });

  it("enforces per-email start rate limits", async () => {
    const email = "phone-rate-limit@example.com";
    for (let i = 0; i < 6; i++) {
      await request(app)
        .post("/v1/verification/phone/start")
        .send({
          email,
          phone: `+12125550${(100 + i).toString()}`,
          country: "US",
        })
        .expect(200);
    }

    const limited = await request(app)
      .post("/v1/verification/phone/start")
      .send({
        email,
        phone: "+12125550999",
        country: "US",
      })
      .expect(429);

    expect(limited.body?.error?.details?.reason).toBe("phone_rate_limited");
    expect(limited.body?.error?.details?.dimension).toBe("email");
  });

  it("enforces OTP send cooldown for repeated sends to the same number", async () => {
    const email = "phone-cooldown@example.com";
    const phone = "+12125550111";

    await request(app)
      .post("/v1/verification/phone/start")
      .send({ email, phone, country: "US" })
      .expect(200);

    const cooledDown = await request(app)
      .post("/v1/verification/phone/start")
      .send({ email, phone, country: "US" })
      .expect(429);

    expect(cooledDown.body?.error?.details?.reason).toBe("phone_send_cooldown");
  });

  it("blocks duplicate-account phone reuse heuristics", async () => {
    const phone = "+12125550112";
    await prisma.user.create({
      data: {
        email: "phone-owner@example.com",
        phone,
        phoneNumber: phone,
        phoneVerified: true,
        phoneVerifiedAt: new Date(),
      },
    });

    const res = await request(app)
      .post("/v1/verification/phone/start")
      .send({
        email: "phone-duplicate@example.com",
        phone,
        country: "US",
      })
      .expect(400);

    expect(res.body?.error?.details?.reason).toBe("phone_already_in_use");
  });

  it("locks verification checks after repeated invalid codes", async () => {
    const email = "phone-lockout@example.com";
    const phone = "+12125550113";

    await request(app)
      .post("/v1/verification/phone/start")
      .send({ email, phone, country: "US" })
      .expect(200);

    for (let i = 0; i < 6; i++) {
      const expectedStatus = i < 5 ? 400 : 429;
      const response = await request(app)
        .post("/v1/verification/phone/check")
        .send({
          email,
          phone,
          code: "111111",
          country: "US",
        })
        .expect(expectedStatus);

      if (i < 5) {
        expect(response.body?.error?.details?.reason).toBe("verification_code_invalid");
      } else {
        expect(response.body?.error?.details?.reason).toBe("verification_attempts_exceeded");
      }
    }

    const locked = await request(app)
      .post("/v1/verification/phone/check")
      .send({
        email,
        phone,
        code: "000000",
        country: "US",
      })
      .expect(429);

    expect(locked.body?.error?.details?.reason).toBe("verification_code_locked");
  });

  it("records signup velocity signals when start traffic spikes", async () => {
    const email = "phone-velocity@example.com";
    for (let i = 0; i < 4; i++) {
      await request(app)
        .post("/v1/verification/phone/start")
        .send({
          email,
          phone: `+12125550${(200 + i).toString()}`,
          country: "US",
        })
        .expect(200);
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    expect(user).toBeTruthy();

    const signals = await prisma.abuseSignal.findMany({
      where: {
        userId: user!.id,
        type: "signup_velocity",
      },
    });
    expect(signals.length).toBeGreaterThan(0);
  });
});
