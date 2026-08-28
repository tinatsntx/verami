import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const adminToken = jwt.sign({ sub: "waitlist-admin", roles: ["admin"] }, JWT_SECRET);
const memberToken = jwt.sign({ sub: "waitlist-member", roles: ["member"] }, JWT_SECRET);

describe("admin waitlist contact export", () => {
  const app = createApp();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const mockActivePrincipal = () =>
    vi.spyOn(prisma.user, "findUnique").mockImplementation((async (args: any) => ({
      id: args.where.id,
    })) as any);

  it("requires admin authorization before reading waitlist contacts", async () => {
    mockActivePrincipal();
    const findManyMock = vi.spyOn(prisma.waitlistEntry, "findMany");

    await request(app).get("/api/admin/waitlist/contacts").expect(401);
    await request(app)
      .get("/api/admin/waitlist/contacts")
      .set("Authorization", `Bearer ${memberToken}`)
      .expect(403);

    expect(findManyMock).not.toHaveBeenCalled();
  });

  it("returns only consented, privacy-minimal email contact fields", async () => {
    mockActivePrincipal();
    const createdAt = new Date("2026-08-07T12:00:00.000Z");
    const consentedAt = new Date("2026-08-07T12:01:00.000Z");
    const findManyMock = vi.spyOn(prisma.waitlistEntry, "findMany").mockResolvedValue([
      {
        id: "waitlist-1",
        createdAt,
        email: "consented@example.com",
        intent: "serious_partnership",
        emailConsentAt: consentedAt,
        source: "landing",
        zip: "75201",
        phone: "+12145550123",
        ip: "203.0.113.17",
        userAgent: "SENSITIVE_USER_AGENT",
        latTrunc: 32.777,
        lngTrunc: -96.797,
      },
    ] as never);

    const response = await request(app)
      .get("/api/admin/waitlist/contacts?limit=25")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(response.headers["cache-control"]).toBe("no-store");
    expect(findManyMock).toHaveBeenCalledWith({
      where: {
        email: { not: null },
        emailConsentAt: { not: null },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 26,
      select: {
        createdAt: true,
        email: true,
        intent: true,
        emailConsentAt: true,
        source: true,
        zip: true,
      },
    });
    expect(response.body).toEqual({
      ok: true,
      generatedAt: expect.any(String),
      count: 1,
      truncated: false,
      items: [
        {
          email: "consented@example.com",
          intent: "serious_partnership",
          zip: "75201",
          source: "landing",
          joinedAt: createdAt.toISOString(),
          consentedAt: consentedAt.toISOString(),
        },
      ],
    });

    const serialized = JSON.stringify(response.body);
    for (const forbidden of [
      '"id"',
      '"phone"',
      '"ip"',
      '"userAgent"',
      '"latTrunc"',
      '"lngTrunc"',
      "+12145550123",
      "203.0.113.17",
      "SENSITIVE_USER_AGENT",
      "32.777",
      "-96.797",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });
});
