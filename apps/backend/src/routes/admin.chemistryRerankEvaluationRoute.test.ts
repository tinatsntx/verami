import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { buildChemistryRerankEvaluationMock } = vi.hoisted(() => ({
  buildChemistryRerankEvaluationMock: vi.fn(),
}));

vi.mock("../services/chemistryRerankEvaluation", () => ({
  buildChemistryRerankEvaluation: buildChemistryRerankEvaluationMock,
}));

import { authMiddleware } from "../middleware/auth";
import { prisma } from "../db/prisma";
import { errorHandler } from "../middleware/errors";
import { adminRouter } from "./admin";

const JWT_SECRET = "test-jwt-secret";
const ADMIN_ID = "50000000-0000-0000-0000-000000000001";
const MEMBER_ID = "50000000-0000-0000-0000-000000000002";
const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");

process.env.JWT_SECRET = JWT_SECRET;

function createAdminRouteApp() {
  const app = express();
  app.use("/api/admin", authMiddleware(), adminRouter);
  app.use(errorHandler({ error: vi.fn() }));
  return app;
}

function tokenFor(userId: string, roles: string[] = []) {
  return jwt.sign({ sub: userId, roles }, JWT_SECRET);
}

const populatedEvaluation = {
  key: "chemistry_rerank_v1",
  featureEnabled: true,
  experiment: {
    id: "experiment-chemistry",
    key: "chemistry_rerank_v1",
    active: true,
    startAt: "2026-04-20T00:00:00.000Z",
    endAt: null,
    variants: ["control", "assist"],
  },
  tuning: {
    topWindowSize: 4,
    scoreDeltaWindow: 0.08,
    staleAfterDays: 45,
    minConfidenceForRerank: 0.72,
    highConfidenceThreshold: 0.88,
    smallBoostScoreThreshold: 0.72,
    mediumBoostScoreThreshold: 0.88,
    smallBoost: 0.015,
    mediumBoost: 0.03,
  },
  slateSummary: {
    totalSlates: 2,
    totalCandidates: 4,
    summarizedCandidates: 3,
    missingCandidateSummaries: 1,
    eligible: 2,
    applied: 1,
    suppressed: 1,
    inactive: 1,
    applicationRateWithinEligible: 50,
    states: [
      { key: "inactive", count: 1, percentage: 33.33 },
      { key: "eligible", count: 1, percentage: 33.33 },
      { key: "applied", count: 1, percentage: 33.33 },
    ],
    reasons: [
      { key: "not_available", count: 1, percentage: 33.33 },
      { key: "control", count: 1, percentage: 33.33 },
      { key: "applied", count: 1, percentage: 33.33 },
    ],
    confidenceBuckets: [
      { key: "medium", count: 1, percentage: 33.33 },
      { key: "high", count: 1, percentage: 33.33 },
      { key: "not_surfaced", count: 1, percentage: 33.33 },
    ],
    boostBands: [
      { key: "none", count: 2, percentage: 66.67 },
      { key: "small", count: 1, percentage: 33.33 },
      { key: "medium", count: 0, percentage: 0 },
    ],
  },
  variants: [
    {
      variant: "control",
      assignments: 5,
      exposures: 4,
      outcomes: [{ type: "chemistry_rerank.chat_started", count: 1 }],
    },
    {
      variant: "assist",
      assignments: 6,
      exposures: 5,
      outcomes: [{ type: "chemistry_rerank.chat_started", count: 2 }],
    },
  ],
};

const emptyEvaluation = {
  ...populatedEvaluation,
  featureEnabled: false,
  experiment: null,
  slateSummary: {
    ...populatedEvaluation.slateSummary,
    totalSlates: 0,
    totalCandidates: 0,
    summarizedCandidates: 0,
    missingCandidateSummaries: 0,
    eligible: 0,
    applied: 0,
    suppressed: 0,
    inactive: 0,
    applicationRateWithinEligible: null,
    states: populatedEvaluation.slateSummary.states.map((entry) => ({
      ...entry,
      count: 0,
      percentage: null,
    })),
    reasons: populatedEvaluation.slateSummary.reasons.map((entry) => ({
      ...entry,
      count: 0,
      percentage: null,
    })),
    confidenceBuckets: populatedEvaluation.slateSummary.confidenceBuckets.map((entry) => ({
      ...entry,
      count: 0,
      percentage: null,
    })),
    boostBands: populatedEvaluation.slateSummary.boostBands.map((entry) => ({
      ...entry,
      count: 0,
      percentage: null,
    })),
  },
  variants: populatedEvaluation.variants.map((variant) => ({
    ...variant,
    assignments: 0,
    exposures: 0,
    outcomes: variant.outcomes.map((outcome) => ({ ...outcome, count: 0 })),
  })),
};

describe("admin chemistry rerank evaluation route", () => {
  const app = createAdminRouteApp();
  const adminToken = tokenFor(ADMIN_ID, ["admin"]);
  const memberToken = tokenFor(MEMBER_ID);

  beforeEach(() => {
    buildChemistryRerankEvaluationMock.mockReset();
    userFindUniqueMock.mockReset().mockImplementation((async (args: any) => ({
      id: args.where.id,
    })) as any);
  });

  it("requires authentication before exposing the evaluation contract", async () => {
    const response = await request(app)
      .get("/api/admin/experiments/chemistry-rerank/evaluation")
      .expect(401);

    expect(response.body?.error?.code).toBe("UNAUTHORIZED");
    expect(buildChemistryRerankEvaluationMock).not.toHaveBeenCalled();
  });

  it("rejects non-admin users before calling the evaluation service", async () => {
    const response = await request(app)
      .get("/api/admin/experiments/chemistry-rerank/evaluation")
      .set("Authorization", `Bearer ${memberToken}`)
      .expect(403);

    expect(response.body?.error).toBe("admin_forbidden");
    expect(buildChemistryRerankEvaluationMock).not.toHaveBeenCalled();
  });

  it("returns the operator-only chemistry evaluation shape for admins", async () => {
    buildChemistryRerankEvaluationMock.mockResolvedValue(populatedEvaluation);

    const response = await request(app)
      .get("/api/admin/experiments/chemistry-rerank/evaluation")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(buildChemistryRerankEvaluationMock).toHaveBeenCalledTimes(1);
    expect(response.body?.ok).toBe(true);
    expect(response.body?.item).toEqual(
      expect.objectContaining({
        key: "chemistry_rerank_v1",
        featureEnabled: true,
        experiment: expect.objectContaining({
          key: "chemistry_rerank_v1",
          active: true,
          variants: ["control", "assist"],
        }),
        tuning: expect.objectContaining({
          topWindowSize: 4,
          mediumBoost: 0.03,
        }),
        slateSummary: expect.objectContaining({
          totalSlates: 2,
          totalCandidates: 4,
          summarizedCandidates: 3,
          missingCandidateSummaries: 1,
          eligible: 2,
          applied: 1,
          suppressed: 1,
          inactive: 1,
          applicationRateWithinEligible: 50,
        }),
        variants: expect.arrayContaining([
          expect.objectContaining({
            variant: "assist",
            assignments: 6,
            exposures: 5,
            outcomes: expect.arrayContaining([
              expect.objectContaining({
                type: "chemistry_rerank.chat_started",
                count: 2,
              }),
            ]),
          }),
        ]),
      }),
    );
    expect(response.body.item.slateSummary.reasons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "applied", count: 1 }),
        expect.objectContaining({ key: "control", count: 1 }),
      ]),
    );
    expect(response.body.item.slateSummary.confidenceBuckets).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: "high", count: 1 })]),
    );
    expect(response.body.item.slateSummary.boostBands).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: "small", count: 1 })]),
    );
    expect(JSON.stringify(response.body)).not.toMatch(/embedding|vector|chemistryScore|rawChemistry/i);
  });

  it("returns a safe empty state when no chemistry evaluation data exists", async () => {
    buildChemistryRerankEvaluationMock.mockResolvedValue(emptyEvaluation);

    const response = await request(app)
      .get("/api/admin/experiments/chemistry-rerank/evaluation")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.item?.featureEnabled).toBe(false);
    expect(response.body?.item?.experiment).toBeNull();
    expect(response.body?.item?.slateSummary).toEqual(
      expect.objectContaining({
        totalSlates: 0,
        totalCandidates: 0,
        summarizedCandidates: 0,
        missingCandidateSummaries: 0,
        eligible: 0,
        applied: 0,
        suppressed: 0,
        inactive: 0,
        applicationRateWithinEligible: null,
      }),
    );
    expect(response.body.item.variants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ variant: "control", assignments: 0, exposures: 0 }),
        expect.objectContaining({ variant: "assist", assignments: 0, exposures: 0 }),
      ]),
    );
  });
});
