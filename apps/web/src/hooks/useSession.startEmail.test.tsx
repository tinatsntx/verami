import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError } from "../api/http";

const SYNTHETIC_EMAIL = "synthetic-member@example.com";

const apiMocks = vi.hoisted(() => ({
  fetchSession: vi.fn(),
  startEmailVerification: vi.fn(),
}));

vi.mock("../api/session", () => ({
  fetchSession: apiMocks.fetchSession,
  startEmailVerification: apiMocks.startEmailVerification,
  logout: vi.fn(),
  saveIntakeDraft: vi.fn(),
  startSmsVerification: vi.fn(),
  submitIntakeDraft: vi.fn(),
  verifyEmail: vi.fn(),
  verifySmsCode: vi.fn(),
}));

import { SessionProvider, useSession } from "./useSession";

function wrapper({ children }: { children: ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}

async function renderSession() {
  const hook = renderHook(() => useSession(), { wrapper });
  await waitFor(() => expect(hook.result.current.status).toBe("unauthenticated"));
  return hook;
}

describe("useSession startEmail", () => {
  beforeEach(() => {
    apiMocks.fetchSession.mockReset().mockResolvedValue(null);
    apiMocks.startEmailVerification.mockReset();
  });

  it("forwards the Turnstile token to startEmailVerification", async () => {
    apiMocks.startEmailVerification.mockResolvedValue({ ok: true });
    const { result } = await renderSession();

    let response: unknown;
    await act(async () => {
      response = await result.current.startEmail(SYNTHETIC_EMAIL, "synthetic-turnstile-token");
    });

    expect(response).toEqual({ ok: true });
    expect(apiMocks.startEmailVerification).toHaveBeenCalledWith(SYNTHETIC_EMAIL, "synthetic-turnstile-token");
  });

  it("turns the backend's 429 + Retry-After into a cooldown error", async () => {
    apiMocks.startEmailVerification.mockRejectedValue(
      new HttpError(
        new Response(JSON.stringify({ error: "cooldown_active", retryInMs: 86_500 }), {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "87" },
        }),
      ),
    );
    const { result } = await renderSession();

    let caught: (Error & { cooldownMs?: number }) | null = null;
    await act(async () => {
      try {
        await result.current.startEmail(SYNTHETIC_EMAIL, null);
      } catch (error) {
        caught = error as Error & { cooldownMs?: number };
      }
    });

    expect(caught).not.toBeNull();
    expect(caught!.message).toBe("Please wait 87 seconds before trying again.");
    expect(caught!.cooldownMs).toBe(87_000);
  });

  it("rethrows a 400 Turnstile rejection as the original HttpError", async () => {
    const rejection = new HttpError(
      new Response(
        JSON.stringify({
          error: {
            code: "VALIDATION_ERROR",
            message: "Complete the security check and try again.",
            details: { reason: "turnstile_required" },
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );
    apiMocks.startEmailVerification.mockRejectedValue(rejection);
    const { result } = await renderSession();

    let caught: unknown = null;
    await act(async () => {
      try {
        await result.current.startEmail(SYNTHETIC_EMAIL, "synthetic-turnstile-token");
      } catch (error) {
        caught = error;
      }
    });

    expect(caught).toBe(rejection);
  });
});
