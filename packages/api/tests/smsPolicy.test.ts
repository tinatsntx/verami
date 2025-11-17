import { describe, expect, test } from "vitest";
import { DateTime } from "luxon";
import { isWithinQuietHours, nextQuietHoursExit } from "../src/services/smsPolicy";

describe("smsPolicy quiet hours", () => {
  test("detects late night quiet hours", () => {
    const local = DateTime.fromISO("2024-10-10T22:15:00", { zone: "UTC" });
    expect(isWithinQuietHours(local)).toBe(true);
  });

  test("detects daytime outside quiet hours", () => {
    const local = DateTime.fromISO("2024-10-10T15:00:00", { zone: "UTC" });
    expect(isWithinQuietHours(local)).toBe(false);
  });

  test("computes next exit for overnight window", () => {
    const local = DateTime.fromISO("2024-10-10T22:00:00", { zone: "UTC" });
    const exit = nextQuietHoursExit(local);
    expect(exit.toISO()).toContain("2024-10-11T08:00:00");
  });
});
