import { beforeEach, describe, expect, test, vi } from "vitest";
import { createVerificationSession, completeVerificationSession, pruneExpiredVerificationCaptures } from "../src/services/verificationService";
import { computeMrzChecksum } from "@verami/idv";
import { featureFlags } from "../src/featureFlags/sdk";

vi.mock("@prisma/client", () => ({
  VerificationStatus: {
    pending: "pending",
    approved: "approved",
    rejected: "rejected"
  },
  Prisma: {
    DbNull: "DbNull"
  }
}));

vi.mock("../src/lib/prisma", () => {
  const consent = { findFirst: vi.fn(), create: vi.fn() };
  const verificationSession = {
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  };
  const user = { update: vi.fn() };
  return { prisma: { consent, verificationSession, user } };
});

import { prisma } from "../src/lib/prisma";

const DOC_NUMBER = "A12345678";
const DOC_CHECK = computeMrzChecksum(DOC_NUMBER).toString();
const BIRTH = "650101";
const BIRTH_CHECK = computeMrzChecksum(BIRTH).toString();
const EXPIRY = "300101";
const EXPIRY_CHECK = computeMrzChecksum(EXPIRY).toString();

const VALID_MRZ = `P<GBRVERAMI<<TEST<<<<<<<<<<<<<<<<<<<<<<
${DOC_NUMBER}${DOC_CHECK}GBR${BIRTH}${BIRTH_CHECK}M${EXPIRY}${EXPIRY_CHECK}<<<<<<<<<<<<<<<<<`;

const userId = "user_test";

describe("verification service integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
  });

  test("happy path approval", async () => {
    prisma.consent.findFirst.mockResolvedValue(null as any);
    prisma.consent.create.mockResolvedValue({ id: "consent_1" } as any);
    prisma.verificationSession.count.mockResolvedValue(0);
    prisma.verificationSession.create.mockResolvedValue({
      id: "session_1",
      userId,
      attempt: 1
    } as any);
    prisma.verificationSession.update.mockResolvedValue({
      id: "session_1",
      userId,
      status: "pending",
      regionCode: "US"
    } as any);

    const session = await createVerificationSession({ userId, regionCode: "US", consentVersion: "v1" });
    expect(session.sessionId).toBe("session_1");

    prisma.verificationSession.findUnique.mockResolvedValue({
      id: "session_1",
      userId,
      status: "pending",
      regionCode: "US"
    } as any);
    prisma.verificationSession.update.mockResolvedValue({
      id: "session_1",
      status: "approved"
    } as any);
    const userUpdate = prisma.user.update.mockResolvedValue({ id: userId } as any);

    const completion = await completeVerificationSession({
      sessionId: "session_1",
      userId,
      payload: {
        document: {
          mrz: VALID_MRZ,
          frontQuality: 0.99,
          backQuality: 0.98,
          screenshotConfidence: 0.05,
          printScanConfidence: 0.05,
          docEmbedding: [0.1, 0.2, 0.3, 0.4, 0.5, 0.2, 0.1, 0.9]
        },
        selfie: {
          embedding: [0.1, 0.2, 0.3, 0.4, 0.5, 0.2, 0.1, 0.9],
          passiveLiveness: 0.95,
          activeLiveness: 0.93
        },
        challengeResponses: ["turn_left", "smile"]
      }
    });
    expect(completion.status).toBe("approved");
    expect(userUpdate).toHaveBeenCalled();
  });

  test("prunes expired captures", async () => {
    prisma.verificationSession.updateMany.mockResolvedValue({ count: 2 });
    const count = await pruneExpiredVerificationCaptures();
    expect(count).toBe(2);
  });
});
