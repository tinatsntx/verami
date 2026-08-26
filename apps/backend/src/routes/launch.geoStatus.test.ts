import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import * as launchConfig from "../services/launchConfig";

const texasRegion = {
  regionKey: "texas",
  name: "Texas",
  centerLat: 31,
  centerLng: -99.9,
  radiusMiles: 450,
  mode: "WAITLIST_ONLY",
  regionEnabled: false,
  admitsPaused: true,
  invitesPaused: true,
  newMemberDailyCap: 1,
  activeMemberCap: 1,
  fallbackMessage: "Admissions are closed",
  autoPromoteEnabled: false,
  promoteCriteriaJson: null,
  zipPrefixesJson: [],
  pilotCitiesJson: [],
  updatedAt: new Date("2026-08-26T00:00:00.000Z"),
  updatedByAdminId: null,
} as any;

const boundaryGps = {
  lat: 31.904598,
  lng: -106.64084,
  accuracyMeters: 20,
};

const outOfStateGps = {
  lat: 35.4676,
  lng: -97.5164,
  accuracyMeters: 20,
};

describe("launch routes with precise GPS", () => {
  const app = createApp();

  beforeEach(() => {
    vi.spyOn(launchConfig, "getRegionLaunchConfig").mockResolvedValue(texasRegion);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("admits a raw-precision Texas boundary fix through geo-check", async () => {
    const response = await request(app)
      .post("/v1/launch/geo-check?region=texas")
      .send(boundaryGps)
      .expect(200);

    expect(response.body).toMatchObject({
      ok: true,
      allowed: true,
      mode: "IN_PILOT",
      recommendedNextStep: "CONTINUE",
      coverage: "STATEWIDE",
    });
    expect(response.body.reasonCodes).toContain("GPS_IN_TEXAS");
    expect(response.body.recommendedNextStep).not.toBe("JOIN_WAITLIST");
  });

  it("admits a raw-precision Texas boundary fix through status without waitlisting", async () => {
    const response = await request(app)
      .post("/v1/launch/status?region=texas")
      .send(boundaryGps)
      .expect(200);

    expect(response.body).toMatchObject({
      allowed: true,
      mode: "IN_PILOT",
      reason: "IN_PILOT",
      needsWaitlist: false,
      recommendedNextStep: "CONTINUE",
      coverage: "STATEWIDE",
    });
  });

  it("keeps an accurate out-of-state geo-check denied", async () => {
    const response = await request(app)
      .post("/v1/launch/geo-check?region=texas")
      .send(outOfStateGps)
      .expect(200);

    expect(response.body.allowed).toBe(false);
    expect(response.body.mode).toBe("OUT_OF_PILOT");
    expect(response.body.reasonCodes).toContain("GPS_OUT_OF_TEXAS");
  });

  it("keeps an accurate out-of-state status request denied and waitlist-routed", async () => {
    const response = await request(app)
      .post("/v1/launch/status?region=texas")
      .send(outOfStateGps)
      .expect(200);

    expect(response.body).toMatchObject({
      allowed: false,
      mode: "OUT_OF_PILOT",
      reason: "OUT_OF_PILOT",
      needsWaitlist: true,
      recommendedNextStep: "JOIN_WAITLIST",
    });
  });
});
