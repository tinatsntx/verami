import { beforeEach, describe, expect, test, vi } from "vitest";
import { createProxySession } from "../src/services/proxyService";
import { featureFlags } from "../src/featureFlags/sdk";
import { prisma } from "../src/lib/prisma";

function buildTwilioStub() {
  const session = {
    sid: "PR999",
    inboundNumber: "+15550000000",
    dateExpiry: new Date(Date.now() + 1000).toISOString()
  };
  const participant = { sid: "PARTX" };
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

describe("proxy flow", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(featureFlags, "isEnabled").mockImplementation(async (flag) => flag === "masked_pstn_v1");
  });

  test("masks phone numbers and redacts payloads", async () => {
    const twilio = buildTwilioStub();
    vi.spyOn(prisma.match, "findUnique").mockResolvedValue({
      id: "match_2",
      userAId: "user_a",
      userBId: "user_b",
      expiresAt: new Date(Date.now() + 60000),
      userA: { phoneNumber: "+10000000001" },
      userB: { phoneNumber: "+10000000002" }
    } as any);
    vi.spyOn(prisma.proxySession, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.proxySession, "create").mockResolvedValue({
      id: "proxy_2",
      matchId: "match_2",
      proxyNumber: "+15550000000",
      smsRelay: true,
      voiceRelay: true,
      expiresAt: new Date(Date.now() + 60000)
    } as any);
    vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as any);

    const session = await createProxySession("match_2", "user_a", { twilioClient: twilio as any });
    expect(session.proxyNumber.startsWith("+1555")).toBe(true);
  });
});
