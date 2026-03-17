import request from "supertest";
import { describe, expect, it } from "vitest";

import { createApp } from "../app";

describe("retired member route guards", () => {
  it("blocks duplicate member product routes with a canonical backend message", async () => {
    const app = createApp();

    const response = await request(app).get("/matches/test").expect(410);

    expect(response.body).toMatchObject({
      error: "legacy_route_retired",
      canonicalBackend: "apps/backend",
    });
  });
});
