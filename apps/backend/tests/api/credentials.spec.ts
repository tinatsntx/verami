import request from "supertest";
import jwt from "jsonwebtoken";
import sgMail from "@sendgrid/mail";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import { hashToken } from "../../src/services/credentialClaims";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;
process.env.CREDENTIALS_ENABLED = "1";
process.env.SENDGRID_API_KEY = "test-sendgrid";
process.env.CREDENTIALS_VERIFY_REDIRECT_BASE_URL = "https://example.test";

const app = createApp();

const setApiKeyMock = vi.spyOn(sgMail, "setApiKey").mockImplementation(() => undefined);
const sendEmailMock = vi.spyOn(sgMail, "send").mockResolvedValue([{} as any, {} as any] as any);

const credentialCreateMock = vi.spyOn(prisma.credentialClaim, "create");
const credentialFindManyMock = vi.spyOn(prisma.credentialClaim, "findMany");
const credentialFindUniqueMock = vi.spyOn(prisma.credentialClaim, "findUnique");
const credentialFindFirstMock = vi.spyOn(prisma.credentialClaim, "findFirst");
const credentialUpdateMock = vi.spyOn(prisma.credentialClaim, "updateMany");
const transactionMock = vi.spyOn(prisma, "$transaction");
const credentialDeleteManyMock = vi.spyOn(prisma.credentialClaim, "deleteMany");
const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const userUpdateMock = vi.spyOn(prisma.user, "update");
const userActivityCreateManyMock = vi.spyOn(prisma.userActivityDay, "createMany");

const userId = "00000000-0000-0000-0000-000000000001";
const authToken = jwt.sign({ sub: userId }, JWT_SECRET);

describe("credentials API", () => {
  beforeEach(() => {
    transactionMock.mockImplementation(async (callback: any) => callback({
      credentialClaim: { create: credentialCreateMock, updateMany: credentialUpdateMock, deleteMany: credentialDeleteManyMock },
      adminAudit: { create: vi.fn().mockResolvedValue({ id: "audit" }) },
    }));
    setApiKeyMock.mockClear();
    sendEmailMock.mockClear();
    credentialCreateMock.mockReset();
    credentialFindManyMock.mockReset();
    credentialFindUniqueMock.mockReset();
    credentialFindFirstMock.mockReset();
    credentialUpdateMock.mockReset();
    credentialDeleteManyMock.mockReset();
    userFindUniqueMock.mockReset().mockResolvedValue({ id: userId } as never);
    userUpdateMock.mockReset();
    userActivityCreateManyMock.mockReset();
    userActivityCreateManyMock.mockResolvedValue({ count: 1 } as any);
    userUpdateMock.mockResolvedValue({} as any);
  });

  it("creates a credential claim", async () => {
    const now = new Date("2026-01-20T00:00:00Z");
    credentialCreateMock.mockResolvedValue({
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
      updatedAt: now,
    } as any);

    const res = await request(app)
      .post("/v1/credentials")
      .set("Authorization", `Bearer ${authToken}`)
      .send({
        type: "education",
        label: "UT Austin",
        domain: "utexas.edu",
        method: "domain_email",
      })
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(res.body.claim).toMatchObject({
      id: "claim-1",
      type: "education",
      label: "UT Austin",
      domain: "utexas.edu",
      status: "unverified",
      method: "domain_email",
    });
  });

  it("rejects public email domains for verification", async () => {
    const claimId = "00000000-0000-0000-0000-000000000002";
    credentialFindUniqueMock.mockResolvedValue({
      id: claimId,
      userId,
      label: "Acme Corp",
      domain: null,
      method: "domain_email",
      status: "unverified",
      verificationEmailSentAt: null,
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
    credentialFindFirstMock.mockResolvedValue({
      id: "claim-3",
      userId,
      method: "domain_email",
      status: "pending",
      verificationTokenHash: tokenHash,
      verificationTokenExpiresAt: new Date(Date.now() + 60_000),
    } as any);
    credentialUpdateMock.mockResolvedValue({ count: 1 });

    const res = await request(app).get(`/v1/credentials/verify?token=${token}`).expect(302);

    expect(res.header.location).toContain("verified=1");
    expect(credentialUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "claim-3", verificationTokenHash: tokenHash }),
        data: expect.objectContaining({ status: "verified" }),
      }),
    );
  });

  it("rejects expired tokens", async () => {
    const token = "expired-token";
    const tokenHash = hashToken(token);
    credentialFindFirstMock.mockResolvedValue({
      id: "claim-4",
      userId,
      method: "domain_email",
      status: "pending",
      verificationTokenHash: tokenHash,
      verificationTokenExpiresAt: new Date(Date.now() - 60_000),
    } as any);

    const res = await request(app).get(`/v1/credentials/verify?token=${token}`).expect(302);

    expect(res.header.location).toContain("verified=0");
    expect(credentialUpdateMock).not.toHaveBeenCalled();
  });
});
