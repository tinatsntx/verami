import { describe, it, expect } from "vitest";
import request from "supertest";

import { createIdvApp } from "./app";

describe("idv http app", () => {
  it("GET /health returns ok", async () => {
    const app = createIdvApp();
    const res = await request(app).get("/health").expect(200);
    expect(res.body).toEqual({ status: "ok", service: "idv" });
  });

  it("POST /v1/idv/analyze rejects invalid payload with details", async () => {
    const app = createIdvApp();
    const res = await request(app).post("/v1/idv/analyze").send({ nope: true }).expect(400);
    expect(res.body.error).toBe("invalid_request");
    expect(res.body).toHaveProperty("details");
    expect(res.body.details).toHaveProperty("fieldErrors");
  });

  it("POST /idv/analyze returns a structured result", async () => {
    const app = createIdvApp();

    // Note: MRZ line parsing checks line 2 (index 1). The mock provider only needs it parseable.
    const mrz = [
      "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
      "L898902C36UTO7408122F1204159ZE184226B<<<<<10"
    ].join("\n");

    const payload = {
      document: {
        mrz,
        frontQuality: 0.9,
        backQuality: 0.9,
        screenshotConfidence: 0.1,
        printScanConfidence: 0.1,
        docEmbedding: [1, 0, 0]
      },
      selfie: {
        embedding: [1, 0, 0],
        passiveLiveness: 0.9,
        activeLiveness: 0.9
      },
      challengeResponses: []
    };

    const res = await request(app).post("/v1/idv/analyze").send(payload).expect(200);
    expect(res.body).toHaveProperty("scores");
    expect(res.body).toHaveProperty("reasons");
    expect(res.body).toHaveProperty("suspect");

    expect(res.body.scores).toHaveProperty("document");
    expect(res.body.scores).toHaveProperty("face");
    expect(res.body.scores).toHaveProperty("liveness");
  });
});
