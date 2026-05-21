import { afterEach, describe, expect, test, vi } from "vitest";

describe("authHeaders", () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_MOBILE_AUTH_TOKEN;
    delete process.env.EXPO_PUBLIC_DEV_AUTH_TOKEN;
    vi.resetModules();
  });

  test("omits Authorization when no mobile token is configured", async () => {
    const { authHeaders } = await import("./authHeaders.js");

    expect(authHeaders({ "Content-Type": "application/json" })).toEqual({
      "Content-Type": "application/json",
    });
  });

  test("uses the configured mobile token", async () => {
    process.env.EXPO_PUBLIC_MOBILE_AUTH_TOKEN = "mobile-test-token";
    const { authHeaders } = await import("./authHeaders.js");

    expect(authHeaders()).toEqual({
      Authorization: "Bearer mobile-test-token",
    });
  });
});
