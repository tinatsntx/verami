import express from "express";
import request from "supertest";
import { describe, it, expect } from "vitest";
import { z } from "zod";

import { AppError, asyncHandler, errorHandler, requestContext } from "./errors";
import { requestLogger } from "./requestLogger";
import { validateResource } from "./validateResource";

function makeApp() {
  const app = express();
  app.use(requestLogger());
  app.use(requestContext());
  app.use(express.json());
  app.post(
    "/validate",
    validateResource({ body: z.object({ name: z.string() }) }),
    (_req, res) => res.json({ ok: true })
  );
  app.get(
    "/app-error",
    asyncHandler((_req, _res) => {
      throw new AppError(418, "teapot", "short and stout");
    })
  );
  app.get(
    "/unknown",
    asyncHandler((_req, _res) => {
      throw new Error("boom");
    })
  );
  app.use(errorHandler(console));
  return app;
}

describe("error handling middleware", () => {
  const app = makeApp();

  it("returns 400 with requestId on validation error", async () => {
    const res = await request(app).post("/validate").send({}).expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.requestId).toBeDefined();
  });

  it("returns AppError status/code", async () => {
    const res = await request(app).get("/app-error").expect(418);
    expect(res.body.error.code).toBe("TEAPOT");
    expect(res.body.error.requestId).toBeDefined();
  });

  it("returns 500 with requestId on unknown errors", async () => {
    const res = await request(app).get("/unknown").expect(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(res.body.error.requestId).toBeDefined();
  });
});
