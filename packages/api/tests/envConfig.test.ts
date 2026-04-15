import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const ORIGINAL_ENV = { ...process.env };

describe("environment security defaults", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env = { ...ORIGINAL_ENV };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  test("fails closed in production when auth or signing secrets are missing", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.JWT_SECRETS;
    delete process.env.TURN_STATIC_SECRET;
    delete process.env.RTC_SIGNALING_SECRET;
    delete process.env.REAUTH_SECRET;
    delete process.env.CSRF_SECRET;

    await expect(import("../src/config/env")).rejects.toThrow(/must be configured in production/);
  });

  test("uses ephemeral non-default secrets outside production", async () => {
    process.env.NODE_ENV = "test";
    delete process.env.JWT_SECRETS;
    delete process.env.TURN_STATIC_SECRET;
    delete process.env.RTC_SIGNALING_SECRET;
    delete process.env.REAUTH_SECRET;
    delete process.env.CSRF_SECRET;

    const { env } = await import("../src/config/env");

    expect(env.JWT_SECRETS[0]).toBeTruthy();
    expect(env.JWT_SECRETS[0]).not.toBe("changeme");
    expect(env.TURN_STATIC_SECRET).not.toBe("dev-turn-secret");
    expect(env.RTC_SIGNALING_SECRET).not.toBe("rtc-signaling-secret");
    expect(env.REAUTH_SECRET).not.toBe("dev-reauth-secret");
    expect(env.CSRF_SECRET).not.toBe("dev-csrf-secret");
    expect(env.ENABLE_SWAGGER_UI).toBe(true);
  });
});
