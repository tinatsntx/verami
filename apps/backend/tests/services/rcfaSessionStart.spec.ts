import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../../src/db/prisma";
import { startRcfaSession } from "../../src/services/rcfa/session";

const sessionFindFirstMock = vi.spyOn(prisma.rcfaAssessmentSession, "findFirst");
const sessionCreateMock = vi.spyOn(prisma.rcfaAssessmentSession, "create");
const resultFindFirstMock = vi.spyOn(prisma.rcfaAssessmentResult, "findFirst");
const userUpdateMock = vi.spyOn(prisma.user, "update");

describe("startRcfaSession", () => {
  beforeEach(() => {
    sessionFindFirstMock.mockReset();
    sessionCreateMock.mockReset();
    resultFindFirstMock.mockReset();
    userUpdateMock.mockReset();
    userUpdateMock.mockResolvedValue({ id: "user-1" } as any);
  });

  it("reuses completed sessions that remain interpretable and carry recheck guidance when flags exist", async () => {
    sessionFindFirstMock.mockResolvedValueOnce(null as any);
    resultFindFirstMock.mockResolvedValueOnce({
      sessionId: "session-completed-1",
      interpretability: "INTERPRETABLE",
      validityReport: {
        interpretability: "INTERPRETABLE",
        dataQualityScore: 92,
        flags: [{ id: "impression_management", level: "moderate", message: "flagged" }],
      },
      profileSummary: {
        constructs: [],
        interpretability: "INTERPRETABLE",
        dataQualityScore: 92,
      },
      session: {
        totalItems: 44,
        responseCount: 44,
        responses: [],
      },
    } as any);

    const response = await startRcfaSession("user-1", "QUICK", "en");

    expect(response.completed).toBe(true);
    expect(response.status).toBe("COMPLETED");
    expect(response.item).toBeNull();
    expect(response.totalItems).toBe(44);
    expect(response.answered).toBe(44);
    expect(response.recheckSuggested).toBe(true);
    expect(sessionCreateMock).not.toHaveBeenCalled();
    expect(userUpdateMock).not.toHaveBeenCalled();
  });

  it("creates a new in-progress session when no completed result exists", async () => {
    sessionFindFirstMock.mockResolvedValueOnce(null as any);
    resultFindFirstMock.mockResolvedValueOnce(null as any);
    sessionCreateMock.mockResolvedValueOnce({
      id: "session-in-progress-1",
      status: "IN_PROGRESS",
      seed: 1234,
      totalItems: 44,
      responses: [],
    } as any);

    const response = await startRcfaSession("user-1", "QUICK", "en");

    expect(response.completed).toBe(false);
    expect(response.status).toBe("IN_PROGRESS");
    expect(response.item).not.toBeNull();
    expect(sessionCreateMock).toHaveBeenCalledTimes(1);
    expect(userUpdateMock).toHaveBeenCalledTimes(1);
  });

  it("creates a new session when the latest completed result needs a retake", async () => {
    sessionFindFirstMock.mockResolvedValueOnce(null as any);
    resultFindFirstMock.mockResolvedValueOnce({
      sessionId: "session-completed-2",
      interpretability: "CAUTION",
      validityReport: {
        interpretability: "CAUTION",
        dataQualityScore: 72,
        flags: [{ id: "attention_checks", level: "moderate", message: "flagged" }],
      },
      profileSummary: {
        constructs: [],
        interpretability: "CAUTION",
        dataQualityScore: 72,
      },
      session: {
        totalItems: 44,
        responseCount: 44,
        responses: [],
      },
    } as any);
    sessionCreateMock.mockResolvedValueOnce({
      id: "session-in-progress-2",
      status: "IN_PROGRESS",
      seed: 4321,
      totalItems: 44,
      responses: [],
    } as any);

    const response = await startRcfaSession("user-1", "QUICK", "en");

    expect(response.completed).toBe(false);
    expect(response.status).toBe("IN_PROGRESS");
    expect(response.item).not.toBeNull();
    expect(sessionCreateMock).toHaveBeenCalledTimes(1);
    expect(userUpdateMock).toHaveBeenCalledTimes(1);
  });
});
