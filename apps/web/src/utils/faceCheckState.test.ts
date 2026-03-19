import { describe, expect, it } from "vitest";

import type { IdentityStatusResponse } from "../api/identity";
import {
  faceCheckResolvedForAttempt,
  mergeIdentityStatusForActiveFaceCheck,
  withPendingFaceCheckAttempt,
} from "./faceCheckState";

function buildIdentityStatus(
  faceCheck: NonNullable<IdentityStatusResponse["faceCheck"]>,
): IdentityStatusResponse {
  return {
    phoneVerified: true,
    phoneVerifiedAt: null,
    selfieStatus: "none",
    selfieReviewReason: null,
    ageGate: {
      enabled: false,
      bucket: null,
      checkedAt: null,
      reasonCodes: [],
      retriesRemaining: 0,
      requiresIdAgeCheck: false,
      blocked: false,
    },
    idAgeCheck: {
      enabled: false,
      required: false,
      status: "not_required",
      ageVerified: null,
      faceMatch: null,
      checkedAt: null,
      reasonCodes: [],
      providerCheckId: null,
    },
    faceCheck,
  };
}

describe("faceCheckState helpers", () => {
  it("marks a fresh attempt as pending and clears the last reason", () => {
    const status = buildIdentityStatus({
      enabled: true,
      mode: "required_for_matching",
      status: "needs_retry",
      lastReason: "identity_inconsistent",
      passedAt: null,
      duplicateRiskScore: null,
      latestAttemptId: "attempt-old",
      nextAction: "retry",
    });

    const next = withPendingFaceCheckAttempt(status, "attempt-new");

    expect(next?.faceCheck).toMatchObject({
      status: "pending",
      lastReason: null,
      latestAttemptId: "attempt-new",
      nextAction: "wait",
    });
  });

  it("keeps the active attempt pending when a stale refresh returns an older attempt", () => {
    const current = buildIdentityStatus({
      enabled: true,
      mode: "required_for_matching",
      status: "pending",
      lastReason: null,
      passedAt: null,
      duplicateRiskScore: null,
      latestAttemptId: "attempt-new",
      nextAction: "wait",
    });
    const stale = buildIdentityStatus({
      enabled: true,
      mode: "required_for_matching",
      status: "needs_retry",
      lastReason: "identity_inconsistent",
      passedAt: null,
      duplicateRiskScore: null,
      latestAttemptId: "attempt-old",
      nextAction: "retry",
    });

    const merged = mergeIdentityStatusForActiveFaceCheck(current, stale, "attempt-new");

    expect(merged.faceCheck).toMatchObject({
      status: "pending",
      lastReason: null,
      latestAttemptId: "attempt-new",
      nextAction: "wait",
    });
  });

  it("accepts a resolved status once the matching attempt finishes", () => {
    const current = buildIdentityStatus({
      enabled: true,
      mode: "required_for_matching",
      status: "pending",
      lastReason: null,
      passedAt: null,
      duplicateRiskScore: null,
      latestAttemptId: "attempt-new",
      nextAction: "wait",
    });
    const resolved = buildIdentityStatus({
      enabled: true,
      mode: "required_for_matching",
      status: "passed",
      lastReason: null,
      passedAt: "2026-03-19T12:00:00.000Z",
      duplicateRiskScore: 0.02,
      latestAttemptId: "attempt-new",
      nextAction: "complete",
    });

    const merged = mergeIdentityStatusForActiveFaceCheck(current, resolved, "attempt-new");

    expect(merged.faceCheck?.status).toBe("passed");
    expect(faceCheckResolvedForAttempt(merged.faceCheck, "attempt-new")).toBe(true);
  });
});
