import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/userActivity", () => ({
  recordUserActivity: vi.fn().mockResolvedValue(undefined),
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";

const JWT_SECRET = "test-jwt-secret";
const USER_ID = "21111111-1111-4111-8111-111111111111";

process.env.JWT_SECRET = JWT_SECRET;

const app = createApp();
const token = jwt.sign({ sub: USER_ID }, JWT_SECRET);
const findUniqueMock = vi.spyOn(prisma.user, "findUnique");

const minimalUser = {
  id: USER_ID,
  email: "migration-fallback@example.com",
  verifiedAt: new Date("2026-08-07T12:00:00.000Z"),
  intakeComplete: true,
  phoneNumber: null,
  phone: null,
  phoneVerifiedAt: null,
  phoneVerified: false,
  phoneVerification: null,
  selfieStatus: "none",
  planStatus: "inactive",
  createdAt: new Date("2026-08-07T12:00:00.000Z"),
  verificationRefreshedAt: null,
};

describe("GET /me intake migration fallback", () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
  });

  afterAll(() => {
    findUniqueMock.mockRestore();
  });

  it.each(["P2021", "P2022"])("returns minimal session metadata after %s", async (code) => {
    findUniqueMock
      .mockResolvedValueOnce({ id: USER_ID } as never)
      .mockRejectedValueOnce({ code } as never)
      .mockResolvedValueOnce(minimalUser as never);

    const response = await request(app)
      .get("/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body?.user).toMatchObject({
      id: USER_ID,
      intakeComplete: true,
    });
    expect(response.body?.intake).toBeNull();
    expect(findUniqueMock).toHaveBeenCalledTimes(3);
  });
});
