import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";

describe("launch waitlist", () => {
  const app = createApp();
  let findFirstMock: ReturnType<typeof vi.spyOn>;
  let createMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    findFirstMock = vi.spyOn(prisma.waitlistEntry, "findFirst");
    createMock = vi.spyOn(prisma.waitlistEntry, "create");
    findFirstMock.mockResolvedValue(null as never);
    createMock.mockResolvedValue({ id: "waitlist-1" } as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("persists stable intent, explicit consent, and deterministic normalized contact keys", async () => {
    const emailSentinel = "Launch.Person@Example.COM";
    const phoneSentinel = "+1 (214) 555-0123";
    const logSpies = [
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "info").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
    ];

    const response = await request(app)
      .post("/v1/launch/waitlist")
      .set("User-Agent", "waitlist-route-test")
      .send({
        email: emailSentinel,
        phone: phoneSentinel,
        zip: "10001",
        source: "landing",
        intent: "serious_partnership",
        emailConsent: true,
      })
      .expect(200);

    expect(response.body).toEqual({ ok: true });
    expect(findFirstMock).toHaveBeenCalledWith({
      where: {
        OR: [
          { emailKey: "email:launch.person@example.com" },
          { phoneKey: "phone:+12145550123" },
        ],
      },
      select: { id: true },
    });
    expect(createMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: "launch.person@example.com",
        emailKey: "email:launch.person@example.com",
        phone: "+12145550123",
        phoneKey: "phone:+12145550123",
        intent: "serious_partnership",
        emailConsentAt: expect.any(Date),
        source: "landing",
        zip: "10001",
      }),
    });

    const serializedLogs = JSON.stringify(logSpies.flatMap((spy) => spy.mock.calls));
    expect(serializedLogs).not.toContain(emailSentinel);
    expect(serializedLogs).not.toContain("launch.person@example.com");
    expect(serializedLogs).not.toContain(phoneSentinel);
    expect(serializedLogs).not.toContain("+12145550123");
  });

  it("requires explicit consent before accepting an email contact", async () => {
    const response = await request(app)
      .post("/v1/launch/waitlist")
      .send({
        email: "no-consent@example.com",
        intent: "intentional_dating",
        emailConsent: false,
      })
      .expect(400);

    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(response.body.error.details.fields.emailConsent).toBeDefined();
    expect(findFirstMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("returns 409 when a normalized contact key already exists", async () => {
    findFirstMock.mockResolvedValue({ id: "existing-waitlist-entry" } as never);

    const response = await request(app)
      .post("/v1/launch/waitlist")
      .send({
        email: "DUPLICATE@example.com",
        intent: "not_sure_yet",
        emailConsent: true,
      })
      .expect(409);

    expect(response.body.error.code).toBe("DUPLICATE_WAITLIST_ENTRY");
    expect(createMock).not.toHaveBeenCalled();
  });

  it("maps a P2002 create race to the same duplicate response", async () => {
    createMock.mockRejectedValue({ code: "P2002" });

    const response = await request(app)
      .post("/v1/launch/waitlist")
      .send({
        phone: "214-555-0199",
        intent: "intentional_dating",
        emailConsent: false,
      })
      .expect(409);

    expect(response.body.error.code).toBe("DUPLICATE_WAITLIST_ENTRY");
  });

  it.each([
    ["Austin", "78701", "198.51.100.11"],
    ["Houston", "77001", "198.51.100.12"],
    ["El Paso", "79901", "198.51.100.13"],
  ])("does not create a waitlist row for %s", async (_city, zip, ip) => {
    const response = await request(app)
      .post("/v1/launch/waitlist")
      .set("X-Forwarded-For", ip)
      .send({
        email: `${zip}@example.com`,
        zip,
        intent: "serious_partnership",
        emailConsent: true,
      })
      .expect(409);

    expect(response.body.error.code).toBe("TEXAS_ALREADY_LIVE");
    expect(response.body.error.details).toMatchObject({
      reason: "TEXAS_ELIGIBLE",
      eligible: true,
      allowed: true,
      needsWaitlist: false,
    });
    expect(findFirstMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it.each(["Austin, TX", "Houston, Texas"])("does not create a waitlist row for city-only Texas evidence: %s", async (city) => {
    const response = await request(app)
      .post("/v1/launch/waitlist")
      .set("X-Forwarded-For", city.startsWith("Austin") ? "198.51.100.31" : "198.51.100.32")
      .send({
        email: `${city.replace(/[^a-z]+/gi, "-").toLowerCase()}@example.com`,
        city,
        intent: "serious_partnership",
        emailConsent: true,
      })
      .expect(409);

    expect(response.body.error.code).toBe("TEXAS_ALREADY_LIVE");
    expect(response.body.error.details).toMatchObject({
      reason: "TEXAS_ELIGIBLE",
      allowed: true,
      needsWaitlist: false,
    });
    expect(findFirstMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it.each([
    ["Galveston", 29.3013, -94.7977, "77550", "198.51.100.21"],
    ["Laredo", 27.5306, -99.4803, "78040", "198.51.100.22"],
    ["Eagle Pass", 28.7091, -100.4995, "78852", "198.51.100.23"],
    ["Presidio", 29.5607, -104.3721, "79845", "198.51.100.24"],
  ])("does not create a waitlist row for %s from accurate GPS", async (_city, lat, lng, zip, ip) => {
    const response = await request(app)
      .post("/v1/launch/waitlist")
      .set("X-Forwarded-For", ip)
      .send({
        email: `${zip}@example.com`,
        lat,
        lng,
        accuracyMeters: 25,
        zip,
        state: "TX",
        intent: "serious_partnership",
        emailConsent: true,
      })
      .expect(409);

    expect(response.body.error.code).toBe("TEXAS_ALREADY_LIVE");
    expect(response.body.error.details).toMatchObject({
      reason: "TEXAS_ELIGIBLE",
      eligible: true,
      allowed: true,
      needsWaitlist: false,
    });
    expect(findFirstMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("does not create a waitlist row for an outside GPS fix whose accuracy overlaps Texas", async () => {
    const response = await request(app)
      .post("/v1/launch/waitlist")
      .send({
        email: "texas-boundary@example.com",
        lat: 31.9016837655,
        lng: -106.643247735,
        accuracyMeters: 25,
        intent: "serious_partnership",
        emailConsent: true,
      })
      .expect(409);

    expect(response.body.error.code).toBe("TEXAS_ALREADY_LIVE");
    expect(response.body.error.details).toMatchObject({
      reason: "TEXAS_ELIGIBLE",
      eligible: true,
      allowed: true,
      needsWaitlist: false,
      recommendedNextStep: "CONTINUE",
    });
    expect(response.body.error.details.reasonCodes).toContain("GPS_NEAR_TEXAS_BOUNDARY");
    expect(response.body.error.details.recommendedNextStep).not.toBe("JOIN_WAITLIST");
    expect(findFirstMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });
});
