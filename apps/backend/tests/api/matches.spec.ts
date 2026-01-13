import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/prisma", () => {
  const user = {
    upsert: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
  };
  const verificationStatus = {
    upsert: vi.fn(),
    findFirst: vi.fn(),
  };
  const match = {
    findMany: vi.fn().mockResolvedValue([]),
    findFirst: vi.fn(),
    create: vi.fn(),
  };
  const experiment = {
    findUnique: vi.fn(),
  };
  const experimentAssignment = {
    findUnique: vi.fn(),
    create: vi.fn(),
  };
  const experimentExposure = {
    create: vi.fn(),
  };
  return { prisma: { user, verificationStatus, match, experiment, experimentAssignment, experimentExposure } };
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

vi.mock("../../src/match/candidateRepository", () => {
  return {
    loadCandidateSnapshots: vi.fn(),
  };
});

import { prisma } from "../../src/db/prisma";
import { loadCandidateSnapshots } from "../../src/match/candidateRepository";
import { createApp } from "../../src/app";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const app = createApp();
const prismaMock = vi.mocked(prisma);
const loadSnapshotsMock = vi.mocked(loadCandidateSnapshots);

describe("matches API", () => {
  beforeEach(() => {
    prismaMock.user.upsert.mockResolvedValue({ id: "seeker-1" } as any);
    prismaMock.match.findMany.mockReset();
    prismaMock.match.findMany.mockResolvedValue([]);
    prismaMock.match.findFirst.mockReset();
    prismaMock.match.create.mockReset();
    prismaMock.user.findMany.mockReset();
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.experiment.findUnique.mockReset();
    prismaMock.experimentAssignment.findUnique.mockReset();
    prismaMock.experimentAssignment.create.mockReset();
    prismaMock.experimentExposure.create.mockReset();
    loadSnapshotsMock.mockReset();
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
          // intentionally omit typicalWeek so availability remains empty downstream
        },
      },
      preferences: {
        ageMin: 30,
        ageMax: 40,
        values: ["Curiosity"],
        // omit interests entirely to prove they are not inferred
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

    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: "seeker-1",
      planStatus: "active_paid",
    } as any);

    prismaMock.user.findUnique.mockResolvedValueOnce({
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

  it("records experiment exposure when enabled", async () => {
    process.env.EXPERIMENTS_ENABLED = "1";
    process.env.MATCH_RANKING_EXPERIMENT_KEY = "match_ranker_v1";

    const email = `experiment-${Date.now()}@example.com`;
    const token = jwt.sign({ sub: "seeker-1" }, JWT_SECRET);

    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: "seeker-1",
      planStatus: "active_paid",
      membershipActiveUntil: null,
    } as any);
    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: "seeker-1",
      profile: { displayName: "Casey" },
      preferences: {
        ageMin: 30,
        ageMax: 40,
        maxDistanceKm: 25,
        dealbreakers: [],
      },
      valuesMap: { map: { values: ["Curiosity"], availability: [], lifestyle: { smoking: "no" } } },
      planStatus: "active_paid",
      membershipActiveUntil: null,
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

    prismaMock.experiment.findUnique.mockResolvedValueOnce({
      id: "exp-1",
      key: "match_ranker_v1",
      active: true,
      startAt: null,
      endAt: null,
      allocation: { control: 1 },
    } as any);
    prismaMock.experimentAssignment.findUnique.mockResolvedValueOnce(null);
    prismaMock.experimentAssignment.create.mockResolvedValueOnce({
      id: "assign-1",
      experimentId: "exp-1",
      userId: "seeker-1",
      variant: "control",
      reason: "auto",
    } as any);
    prismaMock.experimentExposure.create.mockResolvedValueOnce({ id: "expo-1" } as any);

    const matchesRes = await request(app)
      .get("/v1/matches")
      .set("Authorization", `Bearer ${token}`)
      .query({ email })
      .expect(200);

    expect(matchesRes.body.ok).toBe(true);
    expect(prismaMock.experimentExposure.create).toHaveBeenCalledTimes(1);
  });

  it("skips experiment writes when disabled", async () => {
    process.env.EXPERIMENTS_ENABLED = "0";

    const email = `disabled-${Date.now()}@example.com`;
    const token = jwt.sign({ sub: "seeker-1" }, JWT_SECRET);

    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: "seeker-1",
      planStatus: "active_paid",
      membershipActiveUntil: null,
    } as any);
    prismaMock.user.findUnique.mockResolvedValueOnce({
      id: "seeker-1",
      profile: { displayName: "Casey" },
      preferences: {
        ageMin: 30,
        ageMax: 40,
        maxDistanceKm: 25,
        dealbreakers: [],
      },
      valuesMap: { map: { values: ["Curiosity"] } },
      planStatus: "active_paid",
      membershipActiveUntil: null,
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
    expect(prismaMock.experiment.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.experimentExposure.create).not.toHaveBeenCalled();
  });
});
