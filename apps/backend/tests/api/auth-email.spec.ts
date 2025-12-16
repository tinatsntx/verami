import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sendgrid/mail", () => {
  const send = vi.fn().mockResolvedValue({});
  const setApiKey = vi.fn();
  return {
    __esModule: true,
    default: { send, setApiKey },
    send,
    setApiKey,
  };
});

vi.mock("../../src/db/prisma", () => {
  const user = {
    upsert: vi.fn(),
    update: vi.fn(),
  };
  return { prisma: { user } };
});

import sg from "@sendgrid/mail";
import { prisma } from "../../src/db/prisma";
import { createApp } from "../../src/app";
import { mountEmailRoutes } from "../../src/server/authEmail";

const app = (() => {
  const instance = createApp();
  mountEmailRoutes(instance);
  return instance;
})();

const sgMock = vi.mocked(sg);
const prismaMock = vi.mocked(prisma);

describe("auth email intake entrypoints", () => {
  beforeEach(() => {
    sgMock.send.mockClear();
    prismaMock.user.upsert.mockReset();
    prismaMock.user.update.mockReset();
  });

  it("allows requesting a sign-in link without authentication", async () => {
    prismaMock.user.upsert.mockResolvedValue({
      verified: false,
      verificationEmailSentAt: null,
    } as any);
    prismaMock.user.update.mockResolvedValue({} as any);

    const res = await request(app)
      .post("/api/auth/request-email")
      .send({ email: "smoke@example.com" })
      .expect(200);

    expect(res.body).toMatchObject({ ok: true });
    expect(prismaMock.user.upsert).toHaveBeenCalled();
    expect(sgMock.send).toHaveBeenCalled();
  });

  it("verifies a magic link token without requiring a JWT", async () => {
    prismaMock.user.update.mockResolvedValue({} as any);
    const token = jwt.sign({ sub: "smoke@example.com", purpose: "email-verify" }, "dev-secret");

    const res = await request(app)
      .get(`/api/auth/verify?token=${encodeURIComponent(token)}`)
      .expect(302);

    expect(res.headers.location).toContain("/intake/account");
    expect(prismaMock.user.update).toHaveBeenCalled();
  });
});
