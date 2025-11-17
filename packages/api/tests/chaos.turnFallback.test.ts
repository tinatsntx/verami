import { describe, expect, test, vi } from "vitest";
import { createProxySession } from "../src/services/proxyService";
import { featureFlags } from "../src/featureFlags/sdk";
import { prisma } from "../src/lib/prisma";

describe("chaos: TURN outage fallback", () => {
  test("surfacing Twilio outage as proxy error", async () => {
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
    vi.spyOn(prisma.match, "findUnique").mockResolvedValue({
      id: "match_1",
      userAId: "user_a",
      userBId: "user_b",
      expiresAt: new Date(Date.now() + 60000),
      userA: { phoneNumber: "+15550000001" },
      userB: { phoneNumber: "+15550000002" }
    } as any);
    vi.spyOn(prisma.proxySession, "findFirst").mockResolvedValue(null);
    vi.spyOn(prisma.auditLog, "create").mockResolvedValue({} as any);

    const twilioStub = {
      proxy: {
        services: () => ({
          sessions: () => ({
            create: vi.fn().mockRejectedValue(new Error("TURN offline"))
          })
        })
      }
    };

    await expect(createProxySession("match_1", "user_a", { twilioClient: twilioStub as any })).rejects.toThrow(
      "Twilio Proxy unavailable"
    );
  });
});
