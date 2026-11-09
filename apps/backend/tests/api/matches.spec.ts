import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/services/userActivity", () => ({
  recordUserActivity: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/services/referralProgram", () => ({
  maybeHandleAcceptedUser: vi.fn().mockResolvedValue(undefined),
}));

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
const matchSlateFindUniqueMock = vi.spyOn(prisma.matchSlate, "findUnique");
const matchSlateUpsertMock = vi.spyOn(prisma.matchSlate, "upsert");
const memberBlocksMock = vi.spyOn(prisma.memberBlock, "findMany");
const loadSnapshotsMock = vi.spyOn(candidateRepository, "loadCandidateSnapshots");

describe("matches API", () => {
  beforeEach(() => {
    memberBlocksMock.mockReset().mockResolvedValue([]);
    userUpsertMock.mockReset();
    userFindUniqueMock.mockReset();
    userFindManyMock.mockReset();
    matchFindManyMock.mockReset();
    matchFindFirstMock.mockReset();
    matchCreateMock.mockReset();
    matchUpdateMock.mockReset();
    matchSlateFindUniqueMock.mockReset();
    matchSlateUpsertMock.mockReset();
    loadSnapshotsMock.mockReset();

    userUpsertMock.mockResolvedValue({ id: "seeker-1" } as any);
    matchFindManyMock.mockResolvedValue([]);
    userFindManyMock.mockResolvedValue([]);
    matchSlateFindUniqueMock.mockResolvedValue(null);
    matchSlateUpsertMock.mockResolvedValue({
      id: "slate-1",
      userId: "seeker-1",
      generatedAt: new Date(),
      nextDropAt: new Date(Date.now() + 60 * 60 * 1000),
      tier: "FREE_CORE",
      slateSize: 5,
      data: { ok: true, items: [] },
    } as any);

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

    userFindUniqueMock.mockResolvedValueOnce({ id: "seeker-1" } as any);
    userFindUniqueMock.mockResolvedValueOnce({
      id: "seeker-1",
      email,
      intakeComplete: false,
      valuesMap: { map: {} },
      phoneVerified: true,
      phoneVerifiedAt: new Date("2026-08-07T12:00:00.000Z"),
      phoneVerification: null,
      selfieStatus: "approved",
    } as any);
    const transactionMock = vi.spyOn(prisma, "$transaction").mockImplementationOnce(async (callback: any) => callback({
      $queryRaw: vi.fn().mockResolvedValue([{ id: "seeker-1" }]),
      profile: { findUnique: vi.fn().mockResolvedValue({ photos: [] }) },
      user: { findUnique: vi.fn().mockResolvedValue({ id: "seeker-1", email, intakeComplete: false, valuesMap: { map: {} } }), update: vi.fn().mockResolvedValue({ id: "seeker-1" }) },
      intakeDraft: { upsert: vi.fn().mockResolvedValue({}) },
    }));
    const submitRes = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${token}`)
      .send(intakePayload)
      .expect(200);
    transactionMock.mockRestore();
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

    userFindUniqueMock.mockResolvedValueOnce({ id: "seeker-1" } as any);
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

  it("returns cached match drop slate until nextDropAt", async () => {
    const email = `cached-drop-${Date.now()}@example.com`;
    const token = jwt.sign({ sub: "seeker-1" }, JWT_SECRET);
    const now = Date.now();

    userFindUniqueMock.mockResolvedValueOnce({ id: "seeker-1" } as any);
    userFindUniqueMock.mockResolvedValueOnce({
      id: "seeker-1",
      planStatus: "inactive",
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
      valuesMap: { map: {} },
      planStatus: "inactive",
      membershipActiveUntil: null,
      membershipSource: null,
      paypalSubscriptionId: null,
    } as any);

    matchSlateFindUniqueMock.mockResolvedValueOnce({
      id: "slate-1",
      userId: "seeker-1",
      generatedAt: new Date(now - 5 * 60 * 1000),
      nextDropAt: new Date(now + 4 * 60 * 60 * 1000),
      tier: "FREE_CORE",
      slateSize: 5,
      data: {
        ok: true,
        items: [
          {
            id: "cached-candidate-1",
            score: 88,
            scoreBreakdown: { baseScore: 80, rcfaBoost: 8 },
            reasons: ["Cached slate result"],
            conflicts: [],
            safeProfileSummary: { displayName: "Jordan", city: "Austin", photoVerified: false, verifiedLane: false },
            chemistryRerank: {
              eligible: true,
              applied: true,
              state: "applied",
              reason: "applied",
              confidenceBucket: "high",
              boostBand: "small",
            },
            explanations: {},
            compatibility: {
              vector: [],
              foundationalFit: { mismatches: [], notes: [] },
              rankValue: 8.5,
              eligibleForRanking: true,
            },
            chat: null,
          },
        ],
      },
    } as any);

    const matchesRes = await request(app)
      .get("/v1/matches")
      .set("Authorization", `Bearer ${token}`)
      .query({ email, force: "1" })
      .expect(200);

    expect(matchesRes.body.ok).toBe(true);
    expect(matchesRes.body.items).toHaveLength(1);
    expect(matchesRes.body.items[0]?.id).toBe("cached-candidate-1");
    expect(matchesRes.body.items[0]).not.toHaveProperty("score");
    expect(matchesRes.body.items[0]).not.toHaveProperty("scoreBreakdown");
    expect(matchesRes.body.items[0]?.compatibility).not.toHaveProperty("rankValue");
    expect(matchesRes.body.items[0]?.compatibility).not.toHaveProperty("eligibleForRanking");
    expect(matchesRes.body.items[0]?.chemistryRerank).toEqual({
      eligible: true,
      applied: true,
      state: "applied",
      reason: "applied",
      confidenceBucket: "high",
      boostBand: "small",
    });
    expect(matchesRes.body.meta?.cached).toBe(true);
    expect(typeof matchesRes.body.meta?.nextDropAt).toBe("string");
    expect(loadSnapshotsMock).not.toHaveBeenCalled();
    expect(matchSlateUpsertMock).not.toHaveBeenCalled();
  });

  it("fails open when match drop persistence is unavailable", async () => {
    const email = `drop-fail-open-${Date.now()}@example.com`;
    const token = jwt.sign({ sub: "seeker-1" }, JWT_SECRET);

    userFindUniqueMock.mockResolvedValueOnce({ id: "seeker-1" } as any);
    userFindUniqueMock.mockResolvedValueOnce({
      id: "seeker-1",
      planStatus: "inactive",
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
      valuesMap: { map: {} },
      planStatus: "inactive",
      membershipActiveUntil: null,
      membershipSource: null,
      paypalSubscriptionId: null,
    } as any);

    matchSlateFindUniqueMock.mockRejectedValueOnce({
      code: "P2021",
      meta: { table: "match_slates" },
      message: "The table `match_slates` does not exist.",
    });
    matchSlateUpsertMock.mockRejectedValueOnce({
      code: "P2021",
      meta: { table: "match_slates" },
      message: "The table `match_slates` does not exist.",
    });

    loadSnapshotsMock.mockResolvedValueOnce([
      {
        id: "candidate-1",
        name: "Jordan",
        displayName: "Jordan",
        city: "Austin",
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
    expect(matchesRes.body.items).toHaveLength(1);
    expect(matchesRes.body.meta?.cached).toBe(false);
  });

  it("does not return the requester as a match candidate", async () => {
    const email = `self-filter-${Date.now()}@example.com`;
    const token = jwt.sign({ sub: "seeker-1" }, JWT_SECRET);

    userFindUniqueMock.mockResolvedValueOnce({ id: "seeker-1" } as any);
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
