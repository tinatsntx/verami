import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import * as verifyModule from "../../src/verify";

const app = createApp();

const userUpsertMock = vi.spyOn(prisma.user, "upsert");
const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const startDocumentCheckMock = vi.spyOn(verifyModule, "startDocumentCheck");

describe("intake submission", () => {
  beforeEach(() => {
    userUpsertMock.mockReset();
    userUpsertMock.mockResolvedValue({ id: "user-1" } as any);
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
        },
      },
      preferences: {
        ageMin: 28,
        ageMax: 38,
        values: ["Kindness"],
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
    userFindUniqueMock.mockReset();
    startDocumentCheckMock.mockReset();
  });

  it("rejects document verification when consent is missing", async () => {
    userFindUniqueMock.mockResolvedValue({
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
