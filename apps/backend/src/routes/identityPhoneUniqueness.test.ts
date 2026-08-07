import type { Express } from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

describeDb("identity phone uniqueness", () => {
  let app: Express;
  const primaryUserId = "21000000-0000-0000-0000-000000000001";
  const uniquePhoneOwnerId = "21000000-0000-0000-0000-000000000002";
  const legacyPhoneOwnerId = "21000000-0000-0000-0000-000000000003";

  const tokenFor = (userId: string) => jwt.sign({ sub: userId }, JWT_SECRET);

  const originalPhoneProvider = process.env.PHONE_VERIFICATION_PROVIDER;

  beforeAll(async () => {
    process.env.PHONE_VERIFICATION_PROVIDER = "mock";
    const { createApp } = await import("../app.js");
    app = createApp();
    await ensureDatabaseReady();
  });

  beforeEach(async () => {
    await prisma.user.deleteMany({
      where: {
        id: { in: [primaryUserId, uniquePhoneOwnerId, legacyPhoneOwnerId] },
      },
    });

    await prisma.user.create({
      data: {
        id: primaryUserId,
        email: "identity-primary@example.com",
        phone: null,
        phoneNumber: null,
        phoneVerified: false,
        phoneVerifiedAt: null,
      },
    });
    await prisma.user.create({
      data: {
        id: uniquePhoneOwnerId,
        email: "identity-unique-owner@example.com",
        phone: "+12125550100",
        phoneNumber: "+12125550100",
        phoneVerified: true,
        phoneVerifiedAt: new Date(),
      },
    });
    await prisma.user.create({
      data: {
        id: legacyPhoneOwnerId,
        email: "identity-legacy-owner@example.com",
        phone: null,
        phoneNumber: "+12125550101",
        phoneVerified: true,
        phoneVerifiedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: {
        id: { in: [primaryUserId, uniquePhoneOwnerId, legacyPhoneOwnerId] },
      },
    });
    if (originalPhoneProvider === undefined) {
      delete process.env.PHONE_VERIFICATION_PROVIDER;
    } else {
      process.env.PHONE_VERIFICATION_PROVIDER = originalPhoneProvider;
    }
  });

  it("blocks /api/identity/phone/start when phone belongs to another account", async () => {
    const res = await request(app)
      .post("/api/identity/phone/start")
      .set("Authorization", `Bearer ${tokenFor(primaryUserId)}`)
      .send({ phoneNumber: "+12125550100" })
      .expect(400);

    expect(res.body?.error?.code).toBe("VALIDATION_ERROR");
    expect(res.body?.error?.details?.reason).toBe("phone_already_in_use");
  });

  it("blocks /api/identity/phone/start when phone exists only in legacy verified column", async () => {
    const res = await request(app)
      .post("/api/identity/phone/start")
      .set("Authorization", `Bearer ${tokenFor(primaryUserId)}`)
      .send({ phoneNumber: "+12125550101" })
      .expect(400);

    expect(res.body?.error?.code).toBe("VALIDATION_ERROR");
    expect(res.body?.error?.details?.reason).toBe("phone_already_in_use");
  });

  it("stores verified phones in users.phone (unique canonical field)", async () => {
    await request(app)
      .post("/api/identity/phone/start")
      .set("Authorization", `Bearer ${tokenFor(primaryUserId)}`)
      .send({ phoneNumber: "+12125550109" })
      .expect(200);

    await request(app)
      .post("/api/identity/phone/check")
      .set("Authorization", `Bearer ${tokenFor(primaryUserId)}`)
      .send({ phoneNumber: "+12125550109", code: "000000" })
      .expect(200);

    const user = await prisma.user.findUnique({
      where: { id: primaryUserId },
      select: {
        phone: true,
        phoneNumber: true,
        phoneVerified: true,
        phoneVerifiedAt: true,
      },
    });

    expect(user?.phone).toBe("+12125550109");
    expect(user?.phoneNumber).toBe("+12125550109");
    expect(user?.phoneVerified).toBe(true);
    expect(user?.phoneVerifiedAt).toBeTruthy();
  });
});
