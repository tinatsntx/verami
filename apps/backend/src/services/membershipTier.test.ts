import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  getFoundingSeatCap,
  resolveMembershipSourceFromPlan,
  resolveMembershipTier,
  resolveTierFromPlanId,
} from "./membershipTier";

describe("membership tier resolution", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.PAYPAL_PLAN_ID_FOUNDING_VERIFIED = "P-FOUNDING123";
    process.env.PAYPAL_PLAN_ID_VERAMI_MONTHLY = "P-VERIFIED456";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("maps configured founding plan ID to FOUNDING_VERIFIED", () => {
    expect(resolveTierFromPlanId("P-FOUNDING123")).toBe("FOUNDING_VERIFIED");
  });

  it("returns FREE for inactive users", () => {
    const tier = resolveMembershipTier({
      planStatus: "inactive",
      membershipActiveUntil: null,
      membershipSource: null,
      paypalPlanId: null,
    });
    expect(tier).toBe("FREE");
  });

  it("returns FOUNDING_VERIFIED for active founding users", () => {
    const tier = resolveMembershipTier({
      planStatus: "active_paid",
      membershipActiveUntil: null,
      membershipSource: "FOUNDING",
      paypalPlanId: "P-FOUNDING123",
    });
    expect(tier).toBe("FOUNDING_VERIFIED");
  });

  it("returns VERIFIED for active paid users on standard plan", () => {
    const tier = resolveMembershipTier({
      planStatus: "active_trial",
      membershipActiveUntil: null,
      membershipSource: "PAYPAL",
      paypalPlanId: "P-VERIFIED456",
    });
    expect(tier).toBe("VERIFIED");
  });

  it("returns null membership source when status is inactive", () => {
    expect(resolveMembershipSourceFromPlan("P-FOUNDING123", "inactive")).toBeNull();
  });

  it("defaults founding seat cap to 500 when unset", () => {
    delete process.env.FOUNDING_VERIFIED_SEAT_CAP;
    delete process.env.FOUNDING_SEAT_CAP;
    expect(getFoundingSeatCap()).toBe(500);
  });

  it("respects founding seat cap env override", () => {
    process.env.FOUNDING_VERIFIED_SEAT_CAP = "300";
    expect(getFoundingSeatCap()).toBe(300);
  });
});
