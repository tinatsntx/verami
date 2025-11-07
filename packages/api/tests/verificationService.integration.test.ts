import { beforeEach, describe, expect, test, vi } from "vitest";
import { createVerificationSession, completeVerificationSession, pruneExpiredVerificationCaptures } from "../src/services/verificationService";
import { prisma } from "../src/lib/prisma";
import { featureFlags } from "../src/featureFlags/sdk";
import { computeMrzChecksum } from "@verami/idv";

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
    vi.spyOn(prisma.consent, "findFirst").mockResolvedValue(null as any);
    vi.spyOn(prisma.consent, "create").mockResolvedValue({ id: "consent_1" } as any);
    vi.spyOn(prisma.verificationSession, "count").mockResolvedValue(0);
    vi.spyOn(prisma.verificationSession, "create").mockResolvedValue({
      id: "session_1",
      userId,
      attempt: 1
    } as any);
    vi.spyOn(prisma.verificationSession, "update").mockResolvedValue({
      id: "session_1",
      userId,
      status: "pending",
      regionCode: "US"
    } as any);

    const session = await createVerificationSession({ userId, regionCode: "US", consentVersion: "v1" });
    expect(session.sessionId).toBe("session_1");

    vi.spyOn(prisma.verificationSession, "findUnique").mockResolvedValue({
      id: "session_1",
      userId,
      status: "pending",
      regionCode: "US"
    } as any);
    vi.spyOn(prisma.verificationSession, "update").mockResolvedValue({
      id: "session_1",
      status: "approved"
    } as any);
    const userUpdate = vi.spyOn(prisma.user, "update").mockResolvedValue({ id: userId } as any);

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
    vi.spyOn(prisma.verificationSession, "updateMany").mockResolvedValue({ count: 2 });
    const count = await pruneExpiredVerificationCaptures();
    expect(count).toBe(2);
  });
});
