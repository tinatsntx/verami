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
        zip: "75201",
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
        zip: "75201",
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
});
