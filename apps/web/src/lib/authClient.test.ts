import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signIn, signOut } from "./authClient";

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

describe("authClient signIn", () => {
  const originalLocation = window.location;

  beforeEach(() => {
    vi.restoreAllMocks();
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

  it("starts Apple sign-in through the existing Auth.js endpoint", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: "csrf-token" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ url: "https://appleid.apple.com/auth/authorize" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await signIn("apple", "/dashboard");

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/auth/csrf",
      expect.objectContaining({
        credentials: "include",
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/auth/signin/apple",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: expect.objectContaining({
          "Content-Type": "application/x-www-form-urlencoded",
          "X-Auth-Return-Redirect": "1",
        }),
      }),
    );

    const body = fetchMock.mock.calls[1][1]?.body as URLSearchParams;
    expect(body.get("csrfToken")).toBe("csrf-token");
    expect(body.get("callbackUrl")).toBe("/dashboard");
    expect(body.get("json")).toBe("true");
    expect(body.has("email")).toBe(false);
    expect(window.location.href).toBe("https://appleid.apple.com/auth/authorize");
  });
});
