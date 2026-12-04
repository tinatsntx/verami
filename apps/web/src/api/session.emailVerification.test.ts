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

import { HttpError } from "./http";
import { startEmailVerification } from "./session";

const SYNTHETIC_EMAIL = "synthetic@example.com";

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function urlOf(call: unknown[]): string {
  return String(call[0]);
}

// http.ts may fetch /v1/csrf-token before an unsafe request; that is not a
// sign-in attempt, so only count calls to other endpoints.
function apiCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter((call) => !urlOf(call).endsWith("/v1/csrf-token"));
}

function stubFetch(response: () => Response) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/v1/csrf-token")) {
      return jsonResponse(200, { ok: true, csrfEnabled: false, csrfToken: null });
    }
    return response();
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("startEmailVerification", () => {
  beforeEach(() => {
    authMocks.clearBackendToken.mockReset();
    authMocks.ensureBackendToken.mockReset().mockResolvedValue(null);
    authMocks.getSession.mockReset();
    inviteMocks.readInviteToken.mockReset().mockReturnValue(null);
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the email once to /api/auth/request-email", async () => {
    const fetchMock = stubFetch(() => jsonResponse(200, { ok: true }));

    await startEmailVerification(SYNTHETIC_EMAIL);

    const calls = apiCalls(fetchMock);
    expect(calls).toHaveLength(1);
    const [url, init] = calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/auth\/request-email$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ email: SYNTHETIC_EMAIL });
    const headers = init.headers as Record<string, string>;
    expect(headers["x-turnstile-token"]).toBeUndefined();
    expect(fetchMock.mock.calls.some((call) => urlOf(call).includes("/auth/start-email"))).toBe(false);
  });

  it("returns alreadyVerified from a 200 body so callers do not claim an email was sent", async () => {
    stubFetch(() => jsonResponse(200, { ok: true, alreadyVerified: true }));

    await expect(startEmailVerification(SYNTHETIC_EMAIL)).resolves.toEqual({ ok: true, alreadyVerified: true });
  });

  it("returns the normal ok body without alreadyVerified", async () => {
    stubFetch(() => jsonResponse(200, { ok: true }));

    const result = await startEmailVerification(SYNTHETIC_EMAIL);

    expect(result).toEqual({ ok: true });
    expect(result.alreadyVerified).toBeUndefined();
  });

  it("normalizes an empty response body to an empty object", async () => {
    stubFetch(() => new Response(null, { status: 204 }));

    await expect(startEmailVerification(SYNTHETIC_EMAIL)).resolves.toEqual({});
  });

  it("forwards the turnstile token header when one is provided", async () => {
    const fetchMock = stubFetch(() => jsonResponse(200, { ok: true }));

    await startEmailVerification(SYNTHETIC_EMAIL, "synthetic-turnstile-token");

    const calls = apiCalls(fetchMock);
    expect(calls).toHaveLength(1);
    const [url, init] = calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/auth\/request-email$/);
    const headers = init.headers as Record<string, string>;
    expect(headers["x-turnstile-token"]).toBe("synthetic-turnstile-token");
  });

  it.each([
    [404, { error: "not_found" }],
    [401, { error: { code: "UNAUTHORIZED" } }],
    [429, { error: "cooldown_active", retryInMs: 60_000 }],
  ])("throws HttpError on %s without retrying another endpoint", async (status, body) => {
    const fetchMock = stubFetch(() => jsonResponse(status, body));

    const error = await startEmailVerification(SYNTHETIC_EMAIL).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).response.status).toBe(status);
    const calls = apiCalls(fetchMock);
    expect(calls).toHaveLength(1);
    expect(urlOf(calls[0] as unknown[])).toMatch(/\/api\/auth\/request-email$/);
  });
});
