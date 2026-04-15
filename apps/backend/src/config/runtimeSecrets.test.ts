import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGINAL_ENV = { ...process.env };

describe("runtime secret handling", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env = { ...ORIGINAL_ENV };
    delete process.env.CONCIERGE_STATE_SECRET;
    delete process.env.EMAIL_JWT_SECRET;
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("issues a stable non-default secret outside production", async () => {
    process.env.NODE_ENV = "test";

    const { readStableRuntimeSecret } = await import("./runtimeSecrets.js");
    const first = readStableRuntimeSecret("CONCIERGE_STATE_SECRET");
    const second = readStableRuntimeSecret("CONCIERGE_STATE_SECRET");

    expect(first).toBe(second);
    expect(first).not.toBe("dev-only-insecure");
  });

  it("fails closed in production when a required secret is missing", async () => {
    process.env.NODE_ENV = "production";

    const { readStableRuntimeSecret } = await import("./runtimeSecrets.js");

    expect(() => readStableRuntimeSecret("EMAIL_JWT_SECRET")).toThrow(/EMAIL_JWT_SECRET must be configured in production/);
  });
});
