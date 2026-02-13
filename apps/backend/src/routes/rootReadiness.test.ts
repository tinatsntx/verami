import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../app";

const originalNodeEnv = process.env.NODE_ENV;

describe("root readiness endpoint", () => {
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

  it("returns public readiness details without auth", async () => {
    const app = createApp();
    const response = await request(app).get("/").expect(200);

    expect(response.body).toMatchObject({
      ok: true,
      service: "duet-backend",
      readiness: true,
    });
  });
});
