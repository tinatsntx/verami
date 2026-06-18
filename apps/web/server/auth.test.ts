// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";

describe("Auth.js provider configuration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("does not fail provider discovery when Apple env is incomplete", async () => {
    vi.resetModules();
    vi.stubEnv("GOOGLE_CLIENT_ID", "google-client-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "google-client-secret");
    vi.stubEnv("AUTH_SECRET", "test-auth-secret-at-least-32-characters");
    vi.stubEnv("JWT_ACCESS_SECRET", "test-jwt-secret");
    vi.stubEnv("APPLE_CLIENT_ID", "app.verami.web");
    vi.stubEnv("APPLE_TEAM_ID", "TEAMID1234");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const { createAuthConfig } = await import("./auth");
    const config = createAuthConfig();

    expect(config.providers.map((provider) => provider.id)).toEqual(["google"]);
    expect(warnSpy).toHaveBeenCalledWith(
      "[auth] Apple provider disabled due to incomplete server configuration",
      expect.objectContaining({
        reason: expect.stringContaining("APPLE_TEAM_ID"),
      }),
    );
  });

  it("uses the existing backend JWT secret as an Auth.js fallback", async () => {
    vi.resetModules();
    vi.stubEnv("GOOGLE_CLIENT_ID", "google-client-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "google-client-secret");
    vi.stubEnv("JWT_ACCESS_SECRET", "shared-existing-secret-at-least-32-characters");

    const { createAuthConfig } = await import("./auth");

    expect(createAuthConfig().secret).toBe("shared-existing-secret-at-least-32-characters");
  });
});
