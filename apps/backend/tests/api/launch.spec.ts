import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/prisma", () => {
  const user = {
    update: vi.fn(),
    findUnique: vi.fn(),
  };
  const waitlistEntry = {
    create: vi.fn(),
  };
  const regionLaunchConfig = {
    findUnique: vi.fn(),
    create: vi.fn(),
  };
  return { prisma: { user, waitlistEntry, regionLaunchConfig } };
});

vi.mock("../../src/services/ipGeo", () => {
  return {
    lookupIpGeo: vi.fn(),
  };
});

import { prisma } from "../../src/db/prisma";
import { lookupIpGeo } from "../../src/services/ipGeo";
import { createApp } from "../../src/app";

const app = createApp();
const prismaMock = vi.mocked(prisma, true);
const lookupIpGeoMock = vi.mocked(lookupIpGeo);

describe("launch gate API", () => {
  beforeEach(() => {
    lookupIpGeoMock.mockReset();
    prismaMock.user.update.mockReset();
    prismaMock.waitlistEntry.create.mockReset();
    prismaMock.regionLaunchConfig.findUnique.mockReset();
    prismaMock.regionLaunchConfig.create.mockReset();

    prismaMock.regionLaunchConfig.findUnique.mockResolvedValue({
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
    } as any);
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
    const res = await request(app)
      .post("/v1/launch/geo-check")
      .send({ lat: "nope" })
      .expect(400);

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
      })
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(prismaMock.waitlistEntry.create).toHaveBeenCalledWith({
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
