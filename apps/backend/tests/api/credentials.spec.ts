import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sendgrid/mail", () => ({
  default: {
    setApiKey: vi.fn(),
    send: vi.fn()
  }
}));

vi.mock("../../src/db/prisma", () => {
  const credentialClaim = {
    create: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    deleteMany: vi.fn()
  };
  const user = {
    update: vi.fn()
  };
  const userActivityDay = {
    createMany: vi.fn()
  };
  const prisma = { credentialClaim, user, userActivityDay };
  return { prisma };
});

import { prisma } from "../../src/db/prisma";
import { createApp } from "../../src/app";
import { hashToken } from "../../src/services/credentialClaims";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;
process.env.CREDENTIALS_ENABLED = "1";
process.env.SENDGRID_API_KEY = "test-sendgrid";
process.env.CREDENTIALS_VERIFY_REDIRECT_BASE_URL = "https://example.test";

const app = createApp();
const prismaMock = vi.mocked(prisma, true);

const userId = "00000000-0000-0000-0000-000000000001";
const authToken = jwt.sign({ sub: userId }, JWT_SECRET);

describe("credentials API", () => {
  beforeEach(() => {
    prismaMock.credentialClaim.create.mockReset();
    prismaMock.credentialClaim.findMany.mockReset();
    prismaMock.credentialClaim.findUnique.mockReset();
    prismaMock.credentialClaim.findFirst.mockReset();
    prismaMock.credentialClaim.update.mockReset();
    prismaMock.credentialClaim.deleteMany.mockReset();
    prismaMock.user.update.mockReset();
    prismaMock.userActivityDay.createMany.mockReset();
    prismaMock.userActivityDay.createMany.mockResolvedValue({ count: 1 } as any);
    prismaMock.user.update.mockResolvedValue({} as any);
  });

  it("creates a credential claim", async () => {
    const now = new Date("2026-01-20T00:00:00Z");
    prismaMock.credentialClaim.create.mockResolvedValue({
      id: "claim-1",
      userId,
      type: "education",
      label: "UT Austin",
      domain: "utexas.edu",
      licenseState: null,
      licenseNumber: null,
      status: "unverified",
      method: "domain_email",
      verificationEmail: null,
      verificationEmailSentAt: null,
      verifiedAt: null,
      createdAt: now,
      updatedAt: now
    } as any);

    const res = await request(app)
      .post("/v1/credentials")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        type: "education",
        label: "UT Austin",
        domain: "utexas.edu",
        method: "domain_email"
      })
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(res.body.claim).toMatchObject({
      id: "claim-1",
      type: "education",
      label: "UT Austin",
      domain: "utexas.edu",
      status: "unverified",
      method: "domain_email"
    });
  });

  it("rejects public email domains for verification", async () => {
    const claimId = "00000000-0000-0000-0000-000000000002";
    prismaMock.credentialClaim.findUnique.mockResolvedValue({
      id: claimId,
      userId,
      label: "Acme Corp",
      domain: null,
      method: "domain_email",
      status: "unverified",
      verificationEmailSentAt: null
    } as any);

    await request(app)
      .post(`/v1/credentials/${claimId}/send-verify`)
      .set("Authorization", `Bearer ${authToken}`)
      .send({ email: "user@gmail.com" })
      .expect(400);
  });

  it("marks claims verified when the token is valid", async () => {
    const token = "token-123456";
    const tokenHash = hashToken(token);
    prismaMock.credentialClaim.findFirst.mockResolvedValue({
      id: "claim-3",
      userId,
      method: "domain_email",
      status: "pending",
      verificationTokenHash: tokenHash,
      verificationTokenExpiresAt: new Date(Date.now() + 60_000)
    } as any);
    prismaMock.credentialClaim.update.mockResolvedValue({ id: "claim-3" } as any);

    const res = await request(app)
      .get(`/v1/credentials/verify?token=${token}`)
      .expect(302);

    expect(res.header.location).toContain("verified=1");
    expect(prismaMock.credentialClaim.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "claim-3" },
        data: expect.objectContaining({ status: "verified" })
      })
    );
  });

  it("rejects expired tokens", async () => {
    const token = "expired-token";
    const tokenHash = hashToken(token);
    prismaMock.credentialClaim.findFirst.mockResolvedValue({
      id: "claim-4",
      userId,
      method: "domain_email",
      status: "pending",
      verificationTokenHash: tokenHash,
      verificationTokenExpiresAt: new Date(Date.now() - 60_000)
    } as any);

    const res = await request(app)
      .get(`/v1/credentials/verify?token=${token}`)
      .expect(302);

    expect(res.header.location).toContain("verified=0");
    expect(prismaMock.credentialClaim.update).not.toHaveBeenCalled();
  });
});
