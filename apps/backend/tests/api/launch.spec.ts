import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import * as ipGeoService from "../../src/services/ipGeo";

const app = createApp();

const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const userCountMock = vi.spyOn(prisma.user, "count");
const userUpdateMock = vi.spyOn(prisma.user, "update");
const waitlistCreateMock = vi.spyOn(prisma.waitlistEntry, "create");
const waitlistFindFirstMock = vi.spyOn(prisma.waitlistEntry, "findFirst");
const regionFindManyMock = vi.spyOn(prisma.regionLaunchConfig, "findMany");
const regionFindUniqueMock = vi.spyOn(prisma.regionLaunchConfig, "findUnique");
const regionCreateMock = vi.spyOn(prisma.regionLaunchConfig, "create");
const lookupIpGeoMock = vi.spyOn(ipGeoService, "lookupIpGeo");

describe("launch gate API", () => {
  beforeEach(() => {
    lookupIpGeoMock.mockReset();
    userFindUniqueMock.mockReset();
    userCountMock.mockReset();
    userCountMock.mockResolvedValue(0);
    userUpdateMock.mockReset();
    waitlistCreateMock.mockReset();
    waitlistFindFirstMock.mockReset();
    regionFindManyMock.mockReset();
    regionFindUniqueMock.mockReset();
    regionCreateMock.mockReset();

    const defaultRegion = {
      regionKey: "dfw",
      name: "Dallas-Fort Worth",
      centerLat: 32.7767,
      centerLng: -96.797,
      radiusMiles: 40,
      mode: "PUBLIC",
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
      newMemberDailyCap: null,
      activeMemberCap: null,
      fallbackMessage: null,
      updatedAt: new Date(),
      updatedByAdminId: null,
      autoPromoteEnabled: false,
      promoteCriteriaJson: null,
      zipPrefixesJson: ["750", "751", "752"],
      pilotCitiesJson: ["dallas", "fort worth"],
    } as any;

    regionFindManyMock.mockResolvedValue([defaultRegion]);
    regionFindUniqueMock.mockResolvedValue(defaultRegion);
    waitlistFindFirstMock.mockResolvedValue(null);
  });

  it("returns IN_PILOT for GPS in pilot radius", async () => {
    lookupIpGeoMock.mockReturnValue({
      ip: "8.8.8.8",
      country: "US",
      region: "TX",
      city: "Dallas",
      latitude: 32.7767,
      longitude: -96.797,
    });

    const res = await request(app)
      .post("/v1/launch/geo-check")
      .send({ lat: 32.7767, lng: -96.797, accuracyMeters: 50 })
      .expect(200);

    expect(res.body.allowed).toBe(true);
    expect(res.body.mode).toBe("IN_PILOT");
    expect(res.body.reasonCodes).toContain("GPS_IN_PILOT");
  });

  it("returns IN_PILOT for accurate GPS anywhere in Texas", async () => {
    lookupIpGeoMock.mockReturnValue(null);

    const res = await request(app)
      .post("/v1/launch/geo-check")
      .send({ lat: 29.7604, lng: -95.3698, accuracyMeters: 50 })
      .expect(200);

    expect(res.body.allowed).toBe(true);
    expect(res.body.mode).toBe("IN_PILOT");
    expect(res.body.reasonCodes).toContain("GPS_IN_TEXAS");
    expect(res.body.pilotRegionKey).toBe("texas");
    expect(res.body.coverage).toBe("STATEWIDE");
  });

  it("does not downgrade an admitted member after an out-of-state geo check", async () => {
    const userId = "00000000-0000-4000-8000-000000000003";
    const token = jwt.sign({ sub: userId }, "test-jwt-secret");
    userFindUniqueMock.mockResolvedValueOnce({ id: userId } as any);
    userFindUniqueMock.mockResolvedValueOnce({ valuesMap: null } as any);
    userFindUniqueMock.mockResolvedValueOnce({ launchMode: "IN_PILOT" } as any);
    userUpdateMock.mockResolvedValue({} as any);
    lookupIpGeoMock.mockReturnValue(null);

    const res = await request(app)
      .post("/v1/launch/geo-check")
      .set("Authorization", `Bearer ${token}`)
      .send({ lat: 35.4676, lng: -97.5164, accuracyMeters: 25 })
      .expect(200);

    expect(res.body.allowed).toBe(false);
    expect(res.body.mode).toBe("OUT_OF_PILOT");
    expect(userUpdateMock).toHaveBeenCalledWith({
      where: { id: userId },
      data: expect.objectContaining({
        launchMode: "IN_PILOT",
        launchRegionKey: "texas",
      }),
    });
  });

  it("returns validation error details for invalid geo payloads", async () => {
    const res = await request(app).post("/v1/launch/geo-check").send({ lat: "nope" }).expect(400);

    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details?.fields?.lat?.length).toBeGreaterThan(0);
  });

  it("persists waitlist entries with truncated coordinates", async () => {
    lookupIpGeoMock.mockReturnValue({
      ip: "8.8.4.4",
      country: "US",
      region: "NY",
      city: "New York",
      latitude: 40.7128,
      longitude: -74.006,
    });

    const res = await request(app)
      .post("/v1/launch/waitlist")
      .send({
        email: "waitlist@example.com",
        lat: 40.71278,
        lng: -74.00605,
        zip: "10001",
        source: "app",
        intent: "serious_partnership",
        emailConsent: true,
      })
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(waitlistCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "waitlist@example.com",
        latTrunc: 40.713,
        lngTrunc: -74.006,
        zip: "10001",
        source: "app",
      }),
    });
  });

  it.each([
    ["Austin", "78701", "198.51.100.21"],
    ["Houston", "77001", "198.51.100.22"],
    ["El Paso", "79901", "198.51.100.23"],
  ])("returns an explicit live-Texas handoff for %s without creating a waitlist row", async (_city, zip, ip) => {
    lookupIpGeoMock.mockReturnValue(null);

    const res = await request(app)
      .post("/v1/launch/waitlist")
      .set("X-Forwarded-For", ip)
      .send({
        email: `${zip}@example.com`,
        zip,
        intent: "serious_partnership",
        emailConsent: true,
      })
      .expect(409);

    expect(res.body.error.code).toBe("TEXAS_ALREADY_LIVE");
    expect(res.body.error.details).toMatchObject({
      reason: "TEXAS_ELIGIBLE",
      eligible: true,
      allowed: true,
      needsWaitlist: false,
    });
    expect(waitlistFindFirstMock).not.toHaveBeenCalled();
    expect(waitlistCreateMock).not.toHaveBeenCalled();
  });

  it("keeps an admitted member allowed after the launch-state TTL and without new geo input", async () => {
    const userId = "00000000-0000-4000-8000-000000000001";
    const token = jwt.sign({ sub: userId }, "test-jwt-secret");
    userFindUniqueMock.mockResolvedValueOnce({ id: userId } as any);
    userFindUniqueMock.mockResolvedValue({
      valuesMap: null,
      launchMode: "IN_PILOT",
      launchCheckedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      inviteConsumedAt: null,
      inviteId: null,
    } as any);

    const res = await request(app)
      .post("/v1/launch/status")
      .set("Authorization", `Bearer ${token}`)
      .send({})
      .expect(200);

    expect(res.body.allowed).toBe(true);
    expect(res.body.mode).toBe("IN_PILOT");
    expect(res.body.needsWaitlist).toBe(false);
    expect(res.body.reason).toBe("EXISTING_PILOT");
    expect(res.body.reasonCodes).toContain("EXISTING_PILOT");
    expect(userCountMock).not.toHaveBeenCalled();
  });

  it("does not re-route an admitted member when new admissions are paused", async () => {
    const userId = "00000000-0000-4000-8000-000000000002";
    const token = jwt.sign({ sub: userId }, "test-jwt-secret");
    const pausedRegion = {
      regionKey: "dfw",
      name: "Dallas-Fort Worth",
      centerLat: 32.7767,
      centerLng: -96.797,
      radiusMiles: 40,
      mode: "PUBLIC",
      regionEnabled: true,
      admitsPaused: true,
      invitesPaused: true,
      newMemberDailyCap: 1,
      activeMemberCap: 1,
      fallbackMessage: "Admissions are paused",
      updatedAt: new Date(),
      updatedByAdminId: null,
      autoPromoteEnabled: false,
      promoteCriteriaJson: null,
      zipPrefixesJson: ["750", "751", "752"],
      pilotCitiesJson: ["dallas", "fort worth"],
    } as any;
    regionFindManyMock.mockResolvedValue([pausedRegion]);
    regionFindUniqueMock.mockResolvedValue(pausedRegion);
    userFindUniqueMock.mockResolvedValueOnce({ id: userId } as any);
    userFindUniqueMock.mockResolvedValue({
      valuesMap: null,
      launchMode: "IN_PILOT",
      launchCheckedAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
      inviteConsumedAt: null,
      inviteId: null,
    } as any);

    const res = await request(app)
      .post("/v1/launch/status")
      .set("Authorization", `Bearer ${token}`)
      .send({})
      .expect(200);

    expect(res.body.allowed).toBe(true);
    expect(res.body.needsWaitlist).toBe(false);
    expect(res.body.reason).toBe("EXISTING_PILOT");
    expect(userCountMock).not.toHaveBeenCalled();
  });

  it("allows a statewide Texas ZIP through the status admission path", async () => {
    lookupIpGeoMock.mockReturnValue(null);

    const res = await request(app)
      .post("/v1/launch/status")
      .send({ zip: "77001" })
      .expect(200);

    expect(res.body.allowed).toBe(true);
    expect(res.body.mode).toBe("IN_PILOT");
    expect(res.body.needsWaitlist).toBe(false);
    expect(res.body.reason).toBe("IN_PILOT");
  });

  it.each([
    ["waitlist-only mode", { mode: "WAITLIST_ONLY" }],
    ["invite-only mode", { mode: "INVITE_ONLY" }],
    ["a disabled region", { regionEnabled: false }],
    ["paused admits", { admitsPaused: true }],
    ["paused invites", { invitesPaused: true }],
    ["a reached daily cap", { newMemberDailyCap: 1 }],
    ["a reached active cap", { activeMemberCap: 1 }],
  ])("keeps Texas registration open despite %s", async (_label, controls) => {
    lookupIpGeoMock.mockReturnValue(null);
    const region = {
      regionKey: "dfw",
      name: "Dallas-Fort Worth",
      centerLat: 32.7767,
      centerLng: -96.797,
      radiusMiles: 40,
      mode: "PUBLIC",
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
      newMemberDailyCap: null,
      activeMemberCap: null,
      fallbackMessage: "Admissions are closed",
      updatedAt: new Date(),
      updatedByAdminId: null,
      autoPromoteEnabled: false,
      promoteCriteriaJson: null,
      zipPrefixesJson: ["750", "751", "752"],
      pilotCitiesJson: ["dallas", "fort worth"],
      ...controls,
    } as any;
    regionFindManyMock.mockResolvedValue([region]);
    regionFindUniqueMock.mockResolvedValue(region);
    userCountMock.mockResolvedValue(1);

    const res = await request(app)
      .post("/v1/launch/status")
      .send({ zip: "77001" })
      .expect(200);

    expect(res.body).toMatchObject({
      allowed: true,
      mode: "IN_PILOT",
      needsWaitlist: false,
      reason: "IN_PILOT",
      recommendedNextStep: "CONTINUE",
    });
  });

  it("reports the effective statewide Texas controls to member-facing status", async () => {
    const region = {
      regionKey: "dfw",
      name: "Dallas-Fort Worth",
      centerLat: 32.7767,
      centerLng: -96.797,
      radiusMiles: 40,
      mode: "WAITLIST_ONLY",
      regionEnabled: false,
      admitsPaused: true,
      invitesPaused: true,
      newMemberDailyCap: 1,
      activeMemberCap: 1,
      fallbackMessage: "Admissions are closed",
      updatedAt: new Date(),
      updatedByAdminId: null,
      autoPromoteEnabled: false,
      promoteCriteriaJson: null,
      zipPrefixesJson: ["750", "751", "752"],
      pilotCitiesJson: ["dallas", "fort worth"],
    } as any;
    regionFindUniqueMock.mockResolvedValue(region);

    const res = await request(app).get("/v1/launch/status?region=dfw").expect(200);

    expect(res.body).toMatchObject({
      regionKey: "texas",
      name: "Texas",
      mode: "PUBLIC",
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
      newMemberDailyCap: null,
      activeMemberCap: null,
      fallbackMessage: null,
      inviteRequired: false,
      coverage: "STATEWIDE",
    });
  });
});
