import { beforeEach, describe, expect, test, vi } from "vitest";
import { DateTime } from "luxon";

const prismaMocks = vi.hoisted(() => ({
  userContactPref: {
    findUnique: vi.fn()
  }
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: prismaMocks
}));

const serviceMocks = vi.hoisted(() => ({
  renderTemplate: vi.fn(),
  sendSmsNow: vi.fn(),
  getLocalNow: vi.fn(),
  isWithinQuietHours: vi.fn(),
  canSendToday: vi.fn(),
  nextQuietHoursExit: vi.fn(),
  nextQuotaReset: vi.fn(),
  bumpQuota: vi.fn()
}));

vi.mock("../src/services/templates", () => ({
  renderTemplate: serviceMocks.renderTemplate
}));

vi.mock("../src/services/sms", () => ({
  sendSmsNow: serviceMocks.sendSmsNow
}));

vi.mock("../src/services/smsPolicy", () => ({
  getLocalNow: serviceMocks.getLocalNow,
  isWithinQuietHours: serviceMocks.isWithinQuietHours,
  canSendToday: serviceMocks.canSendToday,
  nextQuietHoursExit: serviceMocks.nextQuietHoursExit,
  nextQuotaReset: serviceMocks.nextQuotaReset,
  bumpQuota: serviceMocks.bumpQuota
}));

import { sendConciergeMessage } from "../src/services/conciergeSmsService";

describe("sendConciergeMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMocks.userContactPref.findUnique.mockResolvedValue({
      userId: "user_1",
      e164: "+15551234567",
      smsOptIn: true
    });
    serviceMocks.getLocalNow.mockReturnValue(DateTime.fromISO("2024-10-10T17:00:00", { zone: "UTC" }));
    serviceMocks.isWithinQuietHours.mockReturnValue(false);
    serviceMocks.canSendToday.mockResolvedValue(true);
    serviceMocks.renderTemplate.mockResolvedValue("body");
    serviceMocks.sendSmsNow.mockResolvedValue("SM123");
  });

  test("sends immediately when allowed", async () => {
    const result = await sendConciergeMessage({ userId: "user_1", templateKey: "verify_tips" });
    expect(result.kind).toBe("sent");
    expect(serviceMocks.sendSmsNow).toHaveBeenCalledWith("user_1", "+15551234567", "body", "verify_tips");
    expect(serviceMocks.bumpQuota).toHaveBeenCalled();
  });

  test("defers when inside quiet hours", async () => {
    serviceMocks.isWithinQuietHours.mockReturnValue(true);
    serviceMocks.nextQuietHoursExit.mockReturnValue(DateTime.fromISO("2024-10-11T08:00:00", { zone: "UTC" }));

    const result = await sendConciergeMessage({ userId: "user_1", templateKey: "verify_tips" });
    expect(result.kind).toBe("delayed");
    expect(result.reason).toBe("QUIET_HOURS");
    expect(serviceMocks.sendSmsNow).not.toHaveBeenCalled();
  });

  test("delays when daily cap reached", async () => {
    serviceMocks.canSendToday.mockResolvedValue(false);
    serviceMocks.nextQuotaReset.mockReturnValue(DateTime.fromISO("2024-10-11T00:00:00", { zone: "UTC" }));
    const result = await sendConciergeMessage({ userId: "user_1", templateKey: "verify_tips" });
    expect(result.kind).toBe("delayed");
    expect(result.reason).toBe("DAILY_CAP");
  });

  test("propagates DB failure", async () => {
    prismaMocks.userContactPref.findUnique.mockRejectedValueOnce(new Error("db offline"));
    await expect(sendConciergeMessage({ userId: "user_1", templateKey: "verify_tips" })).rejects.toThrow("db offline");
  });
});
