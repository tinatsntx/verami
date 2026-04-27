import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signOut } from "./authClient";

describe("authClient signOut", () => {
  const originalLocation = window.location;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    window.sessionStorage.clear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { href: "http://localhost/" },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("clears both dev auth and Auth.js sessions when dev auth is enabled", async () => {
    vi.stubEnv("VITE_DEV_AUTH_ENABLED", "true");
    window.sessionStorage.setItem("verami:backend-token", "stale-token");

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: "csrf-token" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ url: "/login" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await signOut("/login");

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/dev-auth/logout",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/auth/csrf",
      expect.objectContaining({
        credentials: "include",
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/auth/signout",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
      }),
    );
    expect(window.sessionStorage.getItem("verami:backend-token")).toBeNull();
    expect(window.location.href).toBe("/login");
  });
});
