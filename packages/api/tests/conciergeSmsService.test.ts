import { beforeEach, describe, expect, test, vi } from "vitest";
import { DateTime } from "luxon";
import { sendConciergeMessage } from "../src/services/conciergeSmsService";
import { prisma } from "../src/lib/prisma";
import * as templates from "../src/services/templates";
import * as sms from "../src/services/sms";
import * as smsPolicy from "../src/services/smsPolicy";

describe("sendConciergeMessage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(prisma.userContactPref, "findUnique").mockResolvedValue({
      userId: "user_1",
      e164: "+15551234567",
      smsOptIn: true
    } as any);
    vi.spyOn(smsPolicy, "getLocalNow").mockReturnValue(DateTime.fromISO("2024-10-10T17:00:00", { zone: "UTC" }));
    vi.spyOn(smsPolicy, "isWithinQuietHours").mockReturnValue(false);
    vi.spyOn(smsPolicy, "canSendToday").mockResolvedValue(true);
    vi.spyOn(templates, "renderTemplate").mockResolvedValue("body");
    vi.spyOn(sms, "sendSmsNow").mockResolvedValue("SM123");
    vi.spyOn(smsPolicy, "nextQuietHoursExit").mockReturnValue(DateTime.fromISO("2024-10-11T08:00:00", { zone: "UTC" }));
    vi.spyOn(smsPolicy, "nextQuotaReset").mockReturnValue(DateTime.fromISO("2024-10-11T00:00:00", { zone: "UTC" }));
    vi.spyOn(smsPolicy, "bumpQuota").mockResolvedValue(undefined);
  });

  test("sends immediately when allowed", async () => {
    const result = await sendConciergeMessage({ userId: "user_1", templateKey: "verify_tips" });
    expect(result.kind).toBe("sent");
    expect(sms.sendSmsNow).toHaveBeenCalledWith("user_1", "+15551234567", "body", "verify_tips");
    expect(smsPolicy.bumpQuota).toHaveBeenCalled();
  });

  test("defers when inside quiet hours", async () => {
    vi.spyOn(smsPolicy, "isWithinQuietHours").mockReturnValue(true);

    const result = await sendConciergeMessage({ userId: "user_1", templateKey: "verify_tips" });
    expect(result.kind).toBe("delayed");
    expect(result.reason).toBe("QUIET_HOURS");
    expect(sms.sendSmsNow).not.toHaveBeenCalled();
  });

  test("delays when daily cap reached", async () => {
    vi.spyOn(smsPolicy, "canSendToday").mockResolvedValue(false);
    const result = await sendConciergeMessage({ userId: "user_1", templateKey: "verify_tips" });
    expect(result.kind).toBe("delayed");
    expect(result.reason).toBe("DAILY_CAP");
  });

  test("propagates DB failure", async () => {
    vi.spyOn(prisma.userContactPref, "findUnique").mockRejectedValueOnce(new Error("db offline"));
    await expect(sendConciergeMessage({ userId: "user_1", templateKey: "verify_tips" })).rejects.toThrow("db offline");
  });
});
