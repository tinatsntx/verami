import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/prisma", () => {
  const user = {
    upsert: vi.fn(),
    findUnique: vi.fn(),
  };
  const verificationStatus = {
    upsert: vi.fn(),
    findFirst: vi.fn(),
  };
  return { prisma: { user, verificationStatus } };
});

vi.mock("../../src/verify", () => {
  return {
    startDocumentCheck: vi.fn(),
    getDocumentStatus: vi.fn(),
    verificationProvider: {
      startCheck: vi.fn(),
    },
  };
});

import { prisma } from "../../src/db/prisma";
import { startDocumentCheck } from "../../src/verify";
import { createApp } from "../../src/app";

const app = createApp();
const prismaMock = vi.mocked(prisma, true);
const startDocumentCheckMock = vi.mocked(startDocumentCheck);

describe("intake submission", () => {
  beforeEach(() => {
    prismaMock.user.upsert.mockResolvedValue({ id: "user-1" } as any);
  });

  it("strips optional intake fields and keeps them absent in the submission payload", async () => {
    const email = `no-phantom-${Date.now()}@example.com`;
    const payload = {
      account: {
        email,
        phone: "+1 212 555 1010",
        otpConsent: true,
      },
      basics: {
        displayName: "Jordan",
        birthdate: "1990-05-17",
        pronouns: "they/them",
        relationshipIntent: "long_term",
      },
      location: {
        city: "Dallas",
        coordinates: { latitude: 32.7767, longitude: -96.797 },
        willingToTravelKm: 30,
        availability: {
          timezone: "America/Chicago",
          // omit typicalWeek on purpose to ensure it stays absent
        },
      },
      preferences: {
        ageMin: 28,
        ageMax: 38,
        values: ["Kindness"],
        // omit interests entirely to ensure they are not injected later
      },
      dealbreakers: {
        mustNot: ["Smoking"],
        lifestyle: {
          smoking: "no",
          drinking: "no",
          wantsKids: "open",
        },
        safety: [],
      },
      media: {
        photos: [],
        selfieVerified: false,
      },
      review: {
        matchmakingConsent: true,
        verificationConsent: true,
        notesForMatchmaker: "",
      },
    };

    const res = await request(app).post("/v1/intake/submit").send(payload).expect(200);

    expect(res.body.ok).toBe(true);
    expect(res.body.submission.location.availability).toEqual({ timezone: "America/Chicago" });
    expect(res.body.submission.preferences).not.toHaveProperty("interests");
  });
});

describe("verification document flow", () => {
  beforeEach(() => {
    prismaMock.user.findUnique.mockReset();
    startDocumentCheckMock.mockClear();
  });

  it("rejects document verification when consent is missing", async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: "user-403",
      profile: { consentVerification: false },
    } as any);

    const res = await request(app)
      .post("/v1/verification/document/start")
      .send({ email: "noconset@example.com", documentType: "passport" })
      .expect(403);

    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(res.body.error.details?.reason).toBe("verification_consent_required");
    expect(startDocumentCheckMock).not.toHaveBeenCalled();
  });
});
