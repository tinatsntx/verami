import request from "supertest";
import { expect, it, beforeAll, afterAll } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { resetOtpGuards } from "../services/otpService";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

process.env.JWT_SECRET = "test-jwt-secret";
process.env.OTP_TEST_MODE = "false";

describeDb("OTP rate limiting and lockout", () => {
  const app = createApp();
  const email = "otp@example.com";

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.otpToken.deleteMany({ where: { email } });
    resetOtpGuards();
  });

  afterAll(async () => {
    await prisma.otpToken.deleteMany({ where: { email } });
  });

  it("does not leak codes when OTP_TEST_MODE is false", async () => {
    const res = await request(app).post("/v1/auth/request-otp").send({ email }).expect(200);
    expect(res.body.debugCode).toBeUndefined();
  });

  it("returns code only when OTP_TEST_MODE is true", async () => {
    process.env.OTP_TEST_MODE = "true";
    resetOtpGuards();
    const res = await request(app).post("/v1/auth/request-otp").send({ email: "testmode@example.com" }).expect(200);
    expect(res.body.debugCode).toBeDefined();
    process.env.OTP_TEST_MODE = "false";
  });

  it("locks after repeated invalid attempts", async () => {
    resetOtpGuards();
    const sendRes = await request(app).post("/v1/auth/request-otp").send({ email }).expect(200);
    expect(sendRes.body.ok).toBe(true);

    for (let i = 0; i < 5; i++) {
      await request(app)
        .post("/v1/auth/verify-otp")
        .send({ email, code: "000000" })
        .expect(i < 4 ? 400 : 429);
    }
  });

  it("rate limits sends", async () => {
    resetOtpGuards();
    for (let i = 0; i < 5; i++) {
      await request(app).post("/v1/auth/request-otp").send({ email }).expect(200);
    }
    await request(app).post("/v1/auth/request-otp").send({ email }).expect(429);
  });
});

