import { beforeEach, describe, expect, test, vi } from "vitest";
import { computeMrzChecksum } from "@verami/idv";
import { featureFlags } from "../src/featureFlags/sdk";
import { createVerificationSession, completeVerificationSession } from "../src/services/verificationService";

vi.mock("@prisma/client", () => ({
  VerificationStatus: {
    pending: "pending",
    approved: "approved",
    rejected: "rejected"
  }
}));

vi.mock("../src/lib/prisma", () => {
  const consent = { findFirst: vi.fn(), create: vi.fn() };
  const verificationSession = {
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    findUnique: vi.fn(),
  };
  const user = { update: vi.fn() };
  return { prisma: { consent, verificationSession, user } };
});

import { prisma } from "../src/lib/prisma";

const DOC_NUMBER = "B98765432";
const DOC_CHECK = computeMrzChecksum(DOC_NUMBER).toString();
const BIRTH = "720101";
const BIRTH_CHECK = computeMrzChecksum(BIRTH).toString();
const EXPIRY = "310101";
const EXPIRY_CHECK = computeMrzChecksum(EXPIRY).toString();
const VALID_MRZ = `P<GBRVERAMI<<FLOW<<<<<<<<<<<<<<<<<<<<<<
${DOC_NUMBER}${DOC_CHECK}GBR${BIRTH}${BIRTH_CHECK}M${EXPIRY}${EXPIRY_CHECK}<<<<<<<<<<<<<<<<<`;

describe("verification flow e2e", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(featureFlags, "isEnabled").mockImplementation(async (flag) => flag === "ai_only_idv_v1");
  });

  test("approved session applies verified badge", async () => {
    prisma.consent.findFirst.mockResolvedValue(null as any);
    prisma.consent.create.mockResolvedValue({ id: "consent_2" } as any);
    prisma.verificationSession.count.mockResolvedValue(0);
    prisma.verificationSession.create.mockResolvedValue({
      id: "vs_1",
      userId: "user_a",
      attempt: 1
    } as any);
    prisma.verificationSession.update.mockResolvedValue({
      id: "vs_1",
      userId: "user_a",
      status: "pending",
      regionCode: "US"
    } as any);

    await createVerificationSession({ userId: "user_a", regionCode: "US", consentVersion: "v2" });

    prisma.verificationSession.findUnique.mockResolvedValue({
      id: "vs_1",
      userId: "user_a",
      status: "pending",
      regionCode: "US"
    } as any);
    prisma.verificationSession.update.mockResolvedValue({
      id: "vs_1",
      status: "approved"
    } as any);

    const updateSpy = prisma.user.update.mockResolvedValue({
      id: "user_a",
      verifiedAt: new Date()
    } as any);

    const result = await completeVerificationSession({
      sessionId: "vs_1",
      userId: "user_a",
      payload: {
        document: {
          mrz: VALID_MRZ,
          frontQuality: 0.95,
          backQuality: 0.96,
          screenshotConfidence: 0.02,
          printScanConfidence: 0.02,
          docEmbedding: [0.6, 0.1, 0.2, 0.3, 0.7, 0.5, 0.3, 0.2]
        },
        selfie: {
          embedding: [0.6, 0.1, 0.2, 0.3, 0.7, 0.5, 0.3, 0.2],
          passiveLiveness: 0.92,
          activeLiveness: 0.91
        },
        challengeResponses: ["blink", "say Verami"]
      }
    });

    expect(result.status).toBe("approved");
    expect(updateSpy).toHaveBeenCalled();
  });

  test("region gated locales require human review", async () => {
    prisma.consent.findFirst.mockResolvedValue(null as any);
    prisma.consent.create.mockResolvedValue({ id: "consent_3" } as any);
    prisma.verificationSession.count.mockResolvedValue(0);
    prisma.verificationSession.create.mockResolvedValue({
      id: "vs_2",
      userId: "user_b",
      attempt: 1
    } as any);
    prisma.verificationSession.update.mockResolvedValue({
      id: "vs_2",
      userId: "user_b",
      status: "pending",
      regionCode: "IL"
    } as any);

    const session = await createVerificationSession({ userId: "user_b", regionCode: "IL", consentVersion: "v2" });
    expect(session.requiresHumanReview).toBe(true);
  });
});
