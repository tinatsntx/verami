import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import * as ipGeoService from "../../src/services/ipGeo";

const app = createApp();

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

  it("returns validation error details for invalid geo payloads", async () => {
    const res = await request(app).post("/v1/launch/geo-check").send({ lat: "nope" }).expect(400);

    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details?.fields?.lat?.length).toBeGreaterThan(0);
  });

  it("persists waitlist entries with truncated coordinates", async () => {
    lookupIpGeoMock.mockReturnValue({
      ip: "8.8.4.4",
      country: "US",
      region: "TX",
      city: "Dallas",
      latitude: 32.7777,
      longitude: -96.7999,
    });

    const res = await request(app)
      .post("/v1/launch/waitlist")
      .send({
        email: "waitlist@example.com",
        lat: 32.77678,
        lng: -96.79765,
        zip: "75001",
        source: "app",
        intent: "serious_partnership",
        emailConsent: true,
      })
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(waitlistCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "waitlist@example.com",
        latTrunc: 32.777,
        lngTrunc: -96.798,
        zip: "75001",
        source: "app",
      }),
    });
  });
});
