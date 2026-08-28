import { beforeAll, afterAll, expect, it } from "vitest";
import { prisma } from "../../db/prisma";
import { ensureDatabaseReady } from "../../testUtils/ensureDatabaseReady";
import { describeDb } from "../../testUtils/describeDb";
import { startRcfaSession, submitRcfaResponse } from "./session";

describeDb("rcfa session flow", () => {
  const userId = "00000000-0000-0000-0000-00000000abcd";

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.rcfaAssessmentResponse.deleteMany({ where: { session: { userId } } });
    await prisma.rcfaAssessmentSession.deleteMany({ where: { userId } });
    await prisma.rcfaAssessmentResult.deleteMany({ where: { userId } });
    await prisma.user.upsert({
      where: { id: userId },
      update: { email: "rcfa@example.com" },
      create: { id: userId, email: "rcfa@example.com" },
    });
  });

  afterAll(async () => {
    await prisma.rcfaAssessmentResponse.deleteMany({ where: { session: { userId } } });
    await prisma.rcfaAssessmentSession.deleteMany({ where: { userId } });
    await prisma.rcfaAssessmentResult.deleteMany({ where: { userId } });
  });

  it("starts a session and returns next item", async () => {
    const start = await startRcfaSession(userId, "QUICK", "en");
    expect(start.item).toBeTruthy();
    if (!start.item) return;

    const submit = await submitRcfaResponse(userId, start.sessionId, start.item.id, { value: 3 }, 1500);
    expect(submit.answered).toBeGreaterThan(0);
    expect(submit.completed).toBe(false);

    await expect(
      submitRcfaResponse(
        "00000000-0000-0000-0000-00000000dcba",
        start.sessionId,
        start.item.id,
        { value: 4 },
        1200,
      ),
    ).rejects.toThrow("RCFA session not found");
  });
});
