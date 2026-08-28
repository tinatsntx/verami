import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";

const originalNodeEnv = process.env.NODE_ENV;
const originalEnableCsrf = process.env.ENABLE_CSRF;
const originalJwtSecret = process.env.JWT_SECRET;
let userFindUniqueMock: ReturnType<typeof vi.spyOn>;
let deletionFindFirstMock: ReturnType<typeof vi.spyOn>;

describe("CSRF bearer auth bypass", () => {
  beforeEach(() => {
    process.env.NODE_ENV = "test";
    process.env.ENABLE_CSRF = "true";
    process.env.JWT_SECRET = "test-jwt-secret";
    userFindUniqueMock = vi.spyOn(prisma.user, "findUnique").mockResolvedValue({
      id: "30000000-0000-0000-0000-000000000099",
      email: "csrf-admin@example.com",
    } as never);
    deletionFindFirstMock = vi.spyOn(prisma.accountDeletionRequest, "findFirst").mockResolvedValue(null);
  });

  afterEach(() => {
    userFindUniqueMock.mockRestore();
    deletionFindFirstMock.mockRestore();
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }

    if (originalEnableCsrf === undefined) {
      delete process.env.ENABLE_CSRF;
    } else {
      process.env.ENABLE_CSRF = originalEnableCsrf;
    }

    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it("still rejects unsafe unauthenticated requests without a CSRF token", async () => {
    const app = createApp();

    const response = await request(app).post("/api/admin/does-not-exist").expect(403);

    expect(response.body?.error?.message).toBe("Invalid security token");
    expect(response.body?.error?.details?.reason).toBe("csrf_invalid");
  });

  it("allows bearer-authenticated unsafe requests to reach authz and routing without a CSRF token", async () => {
    const app = createApp();
    const token = jwt.sign(
      {
        sub: "30000000-0000-0000-0000-000000000099",
        roles: ["admin"],
      },
      process.env.JWT_SECRET!,
    );

    await request(app)
      .post("/api/admin/does-not-exist")
      .set("Authorization", `Bearer ${token}`)
      .expect(404);
  });
});
