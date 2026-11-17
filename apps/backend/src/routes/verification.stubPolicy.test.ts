import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { verificationProvider } from "../verify";

vi.mock("../db/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    verificationStatus: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

const JWT_SECRET = "test-jwt-secret";
const MEMBER = {
  id: "70000000-0000-4000-8000-00000000000a",
  email: "member@example.com",
  profile: { consentVerification: true },
  phoneVerified: true,
  phoneVerifiedAt: new Date("2026-01-01T00:00:00Z"),
  selfieStatus: "approved",
  phoneVerification: { status: "approved", verifiedAt: new Date("2026-01-01T00:00:00Z") },
};
const VERIFIED_STATUS = {
  status: "verified",
  reference: "mock_ref",
  redactedUrl: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
};

process.env.JWT_SECRET = JWT_SECRET;

const originalNodeEnv = process.env.NODE_ENV;
const originalStubOverride = process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION;

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[key];
    return;
  }
  process.env[key] = value;
}

function bearer() {
  return `Bearer ${jwt.sign({ sub: MEMBER.id }, JWT_SECRET)}`;
}

describe("document verification stub policy", () => {
  let startCheckSpy: ReturnType<typeof vi.spyOn>;
  let getStatusSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    delete process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION;
    vi.clearAllMocks();
    (prisma.user.findUnique as any).mockImplementation(async (args: any) =>
      args?.where?.id === MEMBER.id ? MEMBER : null,
    );
    (prisma.verificationStatus.findUnique as any).mockResolvedValue({ provider: "mock", status: "verified" });
    (prisma.verificationStatus.upsert as any).mockResolvedValue({});
    startCheckSpy = vi.spyOn(verificationProvider, "startCheck").mockResolvedValue(VERIFIED_STATUS as any);
    getStatusSpy = vi.spyOn(verificationProvider, "getStatus").mockResolvedValue(VERIFIED_STATUS as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreEnv("NODE_ENV", originalNodeEnv);
    restoreEnv("ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION", originalStubOverride);
  });

  function startDocument(app: ReturnType<typeof createApp>) {
    return request(app)
      .post("/v1/verification/document/start")
      .set("Authorization", bearer())
      .send({ email: MEMBER.email, documentType: "passport" });
  }

  function ownStatus(app: ReturnType<typeof createApp>) {
    return request(app)
      .get("/v1/verification/status")
      .set("Authorization", bearer())
      .query({ email: MEMBER.email });
  }

  function levelStatus(app: ReturnType<typeof createApp>) {
    return request(app).get("/v1/verification/status").set("Authorization", bearer());
  }

  describe("in production without the stub override", () => {
    it("refuses to start document verification and persists nothing", async () => {
      const app = createApp();
      process.env.NODE_ENV = "production";

      const res = await startDocument(app).expect(403);

      expect(res.body.error).toMatchObject({
        code: "FORBIDDEN",
        message: "Document verification is not available yet.",
        details: { reason: "mock_verification_disabled" },
      });
      expect(startCheckSpy).not.toHaveBeenCalled();
      expect(getStatusSpy).not.toHaveBeenCalled();
      expect(prisma.verificationStatus.upsert).not.toHaveBeenCalled();
    });

    it("keeps the sign-in and consent checks ahead of the refusal", async () => {
      const app = createApp();
      process.env.NODE_ENV = "production";

      await request(app)
        .post("/v1/verification/document/start")
        .send({ email: MEMBER.email, documentType: "passport" })
        .expect(401);

      (prisma.user.findUnique as any).mockImplementation(async (args: any) =>
        args?.where?.id === MEMBER.id ? { ...MEMBER, profile: { consentVerification: false } } : null,
      );
      const res = await startDocument(app).expect(403);
      expect(res.body.error.details?.reason).toBe("verification_consent_required");
      expect(startCheckSpy).not.toHaveBeenCalled();
    });

    it("does not count a mock-issued document result toward the verification level", async () => {
      const app = createApp();
      process.env.NODE_ENV = "production";

      const res = await levelStatus(app).expect(200);

      expect(res.body).toMatchObject({ ok: true, phoneVerified: true, selfieStatus: "approved" });
      expect(res.body.verificationLevel).toBe(2);
    });

    it("still counts a document result from a non-mock provider", async () => {
      (prisma.verificationStatus.findUnique as any).mockResolvedValue({ provider: "persona", status: "verified" });
      const app = createApp();
      process.env.NODE_ENV = "production";

      const res = await levelStatus(app).expect(200);

      expect(res.body.verificationLevel).toBe(3);
    });

    it("reports no document status for the member's own email and persists nothing", async () => {
      const app = createApp();
      process.env.NODE_ENV = "production";

      const res = await ownStatus(app).expect(200);

      expect(res.body).toEqual({ ok: true, status: null });
      expect(getStatusSpy).not.toHaveBeenCalled();
      expect(prisma.verificationStatus.upsert).not.toHaveBeenCalled();
    });
  });

  describe("in production with the stub override", () => {
    it("starts document verification and counts the mock result", async () => {
      const app = createApp();
      process.env.NODE_ENV = "production";
      process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION = "true";

      const startRes = await startDocument(app).expect(200);
      expect(startRes.body.result.status).toBe("verified");
      expect(startCheckSpy).toHaveBeenCalledTimes(1);
      expect(prisma.verificationStatus.upsert).toHaveBeenCalledTimes(1);

      const levelRes = await levelStatus(app).expect(200);
      expect(levelRes.body.verificationLevel).toBe(3);

      const statusRes = await ownStatus(app).expect(200);
      expect(statusRes.body.status).toMatchObject({ status: "verified" });
    });
  });

  describe("outside production", () => {
    it("keeps the existing mock behaviour", async () => {
      const app = createApp();

      const startRes = await startDocument(app).expect(200);
      expect(startRes.body.result.status).toBe("verified");
      expect(startCheckSpy).toHaveBeenCalledTimes(1);
      expect(prisma.verificationStatus.upsert).toHaveBeenCalledTimes(1);

      const levelRes = await levelStatus(app).expect(200);
      expect(levelRes.body.verificationLevel).toBe(3);

      const statusRes = await ownStatus(app).expect(200);
      expect(statusRes.body.status).toMatchObject({ status: "verified" });
      expect(prisma.verificationStatus.upsert).toHaveBeenCalledTimes(2);
    });
  });
});
