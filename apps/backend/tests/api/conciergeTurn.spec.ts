import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/db/prisma", () => {
  const user = {
    findUnique: vi.fn()
  };
  const conciergeSnapshot = {
    findUnique: vi.fn()
  };
  return { prisma: { user, conciergeSnapshot } };
});

import { prisma } from "../../src/db/prisma";
import { createApp } from "../../src/app";
import { conciergeTurnTtlSeconds, encodeConciergeTurnState } from "../../src/services/conciergeTurnState";
import { initFromForm } from "@duet/conversational-profiler";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const app = createApp();
const prismaMock = vi.mocked(prisma, true);

const baseUser = {
  id: "user-1",
  email: "user-1@example.com",
  planStatus: "active_paid",
  membershipActiveUntil: null,
  valuesMap: { map: { distance_km: 20 } },
  preferences: { ageMin: 25, ageMax: 35, maxDistanceKm: 30, dealbreakers: null }
};

function buildAnswerValue(question: any) {
  if (!question || typeof question.kind !== "string") {
    return { kind: "single", choice: "Yes" };
  }
  if (question.kind === "bestworst") {
    const [first, second] = Array.isArray(question.choices) ? question.choices : [];
    return {
      kind: "bestworst",
      most: first ?? "Option A",
      least: second ?? first ?? "Option B"
    };
  }
  if (question.kind === "triad") {
    return { kind: "triad", choice: "A" };
  }
  const choice = Array.isArray(question.choices) ? question.choices[0] : "Yes";
  return { kind: "single", choice: choice ?? "Yes" };
}

describe("concierge turn API", () => {
  beforeEach(() => {
    prismaMock.user.findUnique.mockImplementation(async (args: any) => {
      const id = args?.where?.id ?? baseUser.id;
      if (id === "user-2") {
        return { ...baseUser, id: "user-2", email: "user-2@example.com" } as any;
      }
      return { ...baseUser } as any;
    });
    prismaMock.conciergeSnapshot.findUnique.mockResolvedValue(null as any);
  });

  it("advances on skip", async () => {
    const token = jwt.sign({ sub: "user-1" }, JWT_SECRET);

    const startRes = await request(app)
      .post("/v1/concierge/turn")
      .set("Authorization", `Bearer ${token}`)
      .send({ event: { type: "start" } })
      .expect(200);

    expect(startRes.body.stateToken).toBeTruthy();
    expect(startRes.body.turn.type).toBe("question");

    const firstQuestion = startRes.body.turn.question;
    const skipRes = await request(app)
      .post("/v1/concierge/turn")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stateToken: startRes.body.stateToken,
        event: { type: "skip", questionId: firstQuestion.id }
      })
      .expect(200);

    expect(["question", "slate", "done"]).toContain(skipRes.body.turn.type);
    if (skipRes.body.turn.type === "question") {
      expect(skipRes.body.stateToken).toBeTruthy();
    } else {
      expect(skipRes.body.stateToken).toBeNull();
    }
  });

  it("accepts answers and returns confidence", async () => {
    const token = jwt.sign({ sub: "user-1" }, JWT_SECRET);

    const startRes = await request(app)
      .post("/v1/concierge/turn")
      .set("Authorization", `Bearer ${token}`)
      .send({ event: { type: "start" } })
      .expect(200);

    expect(startRes.body.turn.type).toBe("question");

    const firstQuestion = startRes.body.turn.question;
    const answerValue = buildAnswerValue(firstQuestion);

    const answerRes = await request(app)
      .post("/v1/concierge/turn")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stateToken: startRes.body.stateToken,
        event: { type: "answer", questionId: firstQuestion.id, value: answerValue }
      })
      .expect(200);

    expect(answerRes.body.confidence?.overall).toEqual(expect.any(Number));
    expect(["question", "slate", "done"]).toContain(answerRes.body.turn.type);
  });

  it("rejects expired state tokens", async () => {
    const token = jwt.sign({ sub: "user-1" }, JWT_SECRET);
    const expiredIat = Math.floor(Date.now() / 1000) - conciergeTurnTtlSeconds() - 10;
    const expiredToken = encodeConciergeTurnState({
      userId: "user-1",
      sessionId: "session-expired",
      state: initFromForm({}),
      issuedAtSeconds: expiredIat
    });

    const res = await request(app)
      .post("/v1/concierge/turn")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stateToken: expiredToken,
        event: { type: "skip", questionId: "dealbreaker_orientation" }
      })
      .expect(401);

    expect(res.body.error).toBe("expired");
  });

  it("rejects tokens issued for a different user", async () => {
    const token = jwt.sign({ sub: "user-2" }, JWT_SECRET);
    const mismatchedToken = encodeConciergeTurnState({
      userId: "user-1",
      sessionId: "session-mismatch",
      state: initFromForm({})
    });

    const res = await request(app)
      .post("/v1/concierge/turn")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stateToken: mismatchedToken,
        event: { type: "skip", questionId: "dealbreaker_orientation" }
      })
      .expect(403);

    expect(res.body.error).toBe("user_mismatch");
  });
});
