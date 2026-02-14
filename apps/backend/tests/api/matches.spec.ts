import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import * as candidateRepository from "../../src/match/candidateRepository";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const app = createApp();

const userUpsertMock = vi.spyOn(prisma.user, "upsert");
const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const userFindManyMock = vi.spyOn(prisma.user, "findMany");
const matchFindManyMock = vi.spyOn(prisma.match, "findMany");
const matchFindFirstMock = vi.spyOn(prisma.match, "findFirst");
const matchCreateMock = vi.spyOn(prisma.match, "create");
const matchUpdateMock = vi.spyOn(prisma.match, "update");
const loadSnapshotsMock = vi.spyOn(candidateRepository, "loadCandidateSnapshots");

describe("matches API", () => {
  beforeEach(() => {
    userUpsertMock.mockReset();
    userFindUniqueMock.mockReset();
    userFindManyMock.mockReset();
    matchFindManyMock.mockReset();
    matchFindFirstMock.mockReset();
    matchCreateMock.mockReset();
    matchUpdateMock.mockReset();
    loadSnapshotsMock.mockReset();

    userUpsertMock.mockResolvedValue({ id: "seeker-1" } as any);
    matchFindManyMock.mockResolvedValue([]);
    userFindManyMock.mockResolvedValue([]);

    delete process.env.EXPERIMENTS_ENABLED;
    delete process.env.MATCH_RANKING_EXPERIMENT_KEY;
  });

  it("does not surface omitted optional intake fields in matches or explanations", async () => {
    const email = `omit-field-${Date.now()}@example.com`;
    const token = jwt.sign({ sub: "seeker-1" }, JWT_SECRET);
    const intakePayload = {
      account: {
        email,
        phone: "+1 646 555 2222",
        otpConsent: true,
      },
      basics: {
        displayName: "Casey",
        birthdate: "1989-02-14",
        pronouns: "she/her",
        relationshipIntent: "long_term",
      },
      location: {
        city: "Austin",
        coordinates: { latitude: 30.2672, longitude: -97.7431 },
        willingToTravelKm: 25,
        availability: {
          timezone: "America/Chicago",
        },
      },
      preferences: {
        ageMin: 30,
        ageMax: 40,
        values: ["Curiosity"],
      },
      dealbreakers: {
        mustNot: [],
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

    const submitRes = await request(app).post("/v1/intake/submit").send(intakePayload).expect(200);
    const sanitized = submitRes.body.submission;

    expect(sanitized.preferences).not.toHaveProperty("interests");
    expect(sanitized.location.availability).not.toHaveProperty("typicalWeek");

    const valuesMap: Record<string, unknown> = {};
    if (sanitized.location?.availability) {
      valuesMap.availability = sanitized.location.availability;
    }
    if (sanitized.location?.coordinates) {
      valuesMap.location = sanitized.location.coordinates;
    }
    if (sanitized.preferences?.values) {
      valuesMap.values = sanitized.preferences.values;
    }
    if (sanitized.dealbreakers?.lifestyle) {
      valuesMap.lifestyle = sanitized.dealbreakers.lifestyle;
    }

    userFindUniqueMock.mockResolvedValueOnce({
      id: "seeker-1",
      planStatus: "active_paid",
      launchRiskFlags: null,
      selfieStatus: null,
    } as any);

    userFindUniqueMock.mockResolvedValueOnce({
      id: "seeker-1",
      profile: { displayName: sanitized.basics.displayName },
      preferences: {
        ageMin: sanitized.preferences?.ageMin ?? null,
        ageMax: sanitized.preferences?.ageMax ?? null,
        maxDistanceKm: sanitized.location?.willingToTravelKm ?? null,
        dealbreakers: sanitized.dealbreakers?.mustNot ?? [],
      },
      valuesMap: { map: valuesMap },
      planStatus: "active_paid",
    } as any);

    loadSnapshotsMock.mockResolvedValueOnce([
      {
        id: "candidate-1",
        name: "Jordan",
        displayName: "Jordan",
        city: "Austin",
        interests: ["farmers markets"],
        availability: ["Weekends"],
        values: ["Curiosity"],
        lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "open" },
      },
    ]);

    const matchesRes = await request(app)
      .get("/v1/matches")
      .set("Authorization", `Bearer ${token}`)
      .query({ email })
      .expect(200);

    expect(matchesRes.body.ok).toBe(true);
    expect(matchesRes.body.items).toHaveLength(1);

    const [firstMatch] = matchesRes.body.items;
    const combinedReasons = firstMatch.reasons.join(" ");
    const combinedConflicts = firstMatch.conflicts.join(" ");

    expect(combinedReasons).not.toContain("Shared interests");
    expect(combinedReasons).not.toContain("Similar availability");
    expect(combinedConflicts).not.toContain("Schedules do not overlap in the stored data.");
    expect(JSON.stringify(firstMatch)).not.toContain("Shared interests");
    expect(JSON.stringify(firstMatch)).not.toContain("Similar availability");
  });

  it("does not return the requester as a match candidate", async () => {
    const email = `self-filter-${Date.now()}@example.com`;
    const token = jwt.sign({ sub: "seeker-1" }, JWT_SECRET);

    userFindUniqueMock.mockResolvedValueOnce({
      id: "seeker-1",
      planStatus: "active_paid",
      launchRiskFlags: null,
      selfieStatus: null,
    } as any);

    userFindUniqueMock.mockResolvedValueOnce({
      id: "seeker-1",
      profile: { displayName: "Casey" },
      preferences: {
        ageMin: 30,
        ageMax: 40,
        maxDistanceKm: 25,
        dealbreakers: [],
      },
      valuesMap: {
        map: {
          values: ["Curiosity"],
          lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "open" },
        },
      },
    } as any);

    loadSnapshotsMock.mockResolvedValueOnce([
      {
        id: "seeker-1",
        name: "Casey",
        displayName: "Casey",
        city: "Dallas",
        interests: ["coffee"],
        availability: ["Weekends"],
        values: ["Curiosity"],
        lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "open" },
      },
    ]);

    const matchesRes = await request(app)
      .get("/v1/matches")
      .set("Authorization", `Bearer ${token}`)
      .query({ email })
      .expect(200);

    expect(matchesRes.body.ok).toBe(true);
    const ids = matchesRes.body.items.map((entry: { id: string }) => entry.id);
    expect(ids).toHaveLength(0);
    expect(ids).not.toContain("seeker-1");
  });
});
