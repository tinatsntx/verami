// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  clearBackendToken: vi.fn(),
  ensureBackendToken: vi.fn(),
  getSession: vi.fn(),
}));

const inviteMocks = vi.hoisted(() => ({
  readInviteToken: vi.fn(),
}));

vi.mock("../lib/authClient", () => authMocks);
vi.mock("../lib/inviteStorage", () => inviteMocks);

import { removeDashboardProfilePhoto } from "./dashboard";
import { getMemberJSON, postMemberFormData } from "./http";

describe("postMemberFormData auth + csrf behavior", () => {
  beforeEach(() => {
    authMocks.clearBackendToken.mockReset();
    authMocks.ensureBackendToken.mockReset();
    authMocks.getSession.mockReset();
    inviteMocks.readInviteToken.mockReset().mockReturnValue(null);
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("bootstraps a backend bearer token and skips csrf for member form-data requests", async () => {
    authMocks.ensureBackendToken.mockResolvedValue("fresh-backend-token");

    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const formData = new FormData();
    formData.append("file", new File(["avatar"], "avatar.jpg", { type: "image/jpeg" }));

    await postMemberFormData("/v1/me/profile/photos/upload", formData);

    expect(authMocks.ensureBackendToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.verami.app/v1/me/profile/photos/upload");

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer fresh-backend-token");
    expect(headers["X-CSRF-Token"]).toBeUndefined();
    expect(init.credentials).toBe("include");
  });

  it("bypasses browser cache for authenticated member reads", async () => {
    authMocks.ensureBackendToken.mockResolvedValue("fresh-backend-token");

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await getMemberJSON("/me");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.cache).toBe("no-store");
    expect(init.credentials).toBe("include");
  });

  it("falls back to csrf when no backend bearer token is available", async () => {
    authMocks.ensureBackendToken.mockResolvedValue(null);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, csrfEnabled: true, csrfToken: "csrf-123" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const formData = new FormData();
    formData.append("file", new File(["avatar"], "avatar.jpg", { type: "image/jpeg" }));

    await postMemberFormData("/v1/me/profile/photos/upload", formData);

    expect(authMocks.ensureBackendToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.verami.app/v1/csrf-token");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://api.verami.app/v1/me/profile/photos/upload");

    const init = fetchMock.mock.calls[1]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(headers["X-CSRF-Token"]).toBe("csrf-123");
    expect(init.credentials).toBe("include");
  });

  it("sends a JSON photo ID on DELETE and does not retry a stale 409", async () => {
    authMocks.ensureBackendToken.mockResolvedValue("fresh-backend-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: {
      code: "PHOTO_SELECTION_STALE", details: { photos: [], photoIds: [] },
    } }), { status: 409, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(removeDashboardProfilePhoto(1, "rendered-photo-id")).rejects.toThrow("HTTP 409");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.verami.app/v1/me/profile/photos/1");
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe("DELETE");
    expect(JSON.parse(init.body as string)).toEqual({ photoId: "rendered-photo-id" });
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });

});
