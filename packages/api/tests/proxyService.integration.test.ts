import { beforeEach, describe, expect, test, vi } from "vitest";
import { createProxySession, closeProxySession } from "../src/services/proxyService";
import { featureFlags } from "../src/featureFlags/sdk";
import { prisma } from "../src/lib/prisma";

function buildTwilioStub() {
  const session = {
    sid: "PR123",
    inboundNumber: "+15551234567",
    dateExpiry: new Date(Date.now() + 60 * 60 * 1000).toISOString()
  };
  const participant = { sid: "PART123" };
  const participantClient = {
    create: vi.fn().mockResolvedValue(participant)
  };
  const sessionInstance = {
    participants: participantClient,
    update: vi.fn().mockResolvedValue({})
  };
  const sessions = ((sid?: string) => sessionInstance) as any;
  sessions.create = vi.fn().mockResolvedValue(session);
  return {
    proxy: {
      services: vi.fn().mockReturnValue({
        sessions
      })
    }
  };
}

describe("proxy service", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(featureFlags, "isEnabled").mockImplementation(async (flag) => flag === "masked_pstn_v1");
  });

  test("creates and returns masked proxy session", async () => {
    const twilio = buildTwilioStub();
    vi.spyOn(prisma.match, "findUnique").mockResolvedValue({
      id: "match_1",
      userAId: "user_a",
      userBId: "user_b",
      expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
      userA: { phoneNumber: "+1234567890" },
      userB: { phoneNumber: "+1987654321" }
    } as any);

    vi.spyOn(prisma.proxySession, "findFirst").mockResolvedValue(null);
    const create = vi.spyOn(prisma.proxySession, "create").mockResolvedValue({
      id: "proxy_1",
      matchId: "match_1",
      proxyNumber: "+15551234567",
      smsRelay: true,
      voiceRelay: true,
      expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000)
    } as any);
    vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as any);

    const session = await createProxySession("match_1", "user_a", { twilioClient: twilio as any });
    expect(session.proxyNumber).toBe("+15551234567");
    expect(create).toHaveBeenCalled();
  });

  test("closes proxy session", async () => {
    const twilio = buildTwilioStub();
    vi.spyOn(prisma.proxySession, "findUnique").mockResolvedValue({
      id: "proxy_1",
      matchId: "match_1",
      sessionSid: "PR123",
      status: "active",
      createdAt: new Date(Date.now() - 1000)
    } as any);
    vi.spyOn(prisma.match, "findUnique").mockResolvedValue({
      id: "match_1",
      userAId: "user_a",
      userBId: "user_b"
    } as any);
    const update = vi.spyOn(prisma.proxySession, "update").mockResolvedValue({
      id: "proxy_1",
      status: "closed"
    } as any);

    await closeProxySession("proxy_1", "user_a", { twilioClient: twilio as any });
    expect(update).toHaveBeenCalled();
  });
});
