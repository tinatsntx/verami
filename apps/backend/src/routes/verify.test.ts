import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app";

const originalNodeEnv = process.env.NODE_ENV;

describe("verify routes", () => {
  beforeEach(() => {
    process.env.NODE_ENV = "test";
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
      return;
    }

    process.env.NODE_ENV = originalNodeEnv;
  });

  it("starts without auth and requires an email", async () => {
    const app = createApp();
    const response = await request(app).post("/v1/verify/start").send({}).expect(400);

    expect(response.body).toMatchObject({
      ok: false,
      error: "missing email",
    });
  });

  it("fails to complete with invalid token", async () => {
    const app = createApp();
    const response = await request(app)
      .post("/v1/verify/mock/complete")
      .send({ token: "invalid-token" })
      .expect(400);

    expect(response.body).toMatchObject({
      ok: false,
      error: "invalid token",
    });
  });
});
