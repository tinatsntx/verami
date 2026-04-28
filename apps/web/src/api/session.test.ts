import { beforeEach, describe, expect, it, vi } from "vitest";

const httpMocks = vi.hoisted(() => ({
  getMemberJSON: vi.fn(),
  postJSON: vi.fn(),
}));

vi.mock("./http", () => ({
  HttpError: class HttpError extends Error {
    response: Response;

    constructor(response: Response) {
      super(`HTTP ${response.status}`);
      this.response = response;
    }
  },
  getMemberJSON: httpMocks.getMemberJSON,
  postJSON: httpMocks.postJSON,
}));

import { fetchSession } from "./session";

describe("fetchSession", () => {
  beforeEach(() => {
    httpMocks.getMemberJSON.mockReset();
  });

  it("bypasses browser cache for protected-route session decisions", async () => {
    httpMocks.getMemberJSON.mockResolvedValue({
      user: {
        id: "user-1",
        email: "browser-audit@example.com",
        intakeComplete: true,
      },
      profile: null,
      intake: { id: "intake-1", status: "SUBMITTED", updatedAt: "2026-04-24T00:00:00.000Z" },
      features: {
        canAccessIntake: true,
        canUseMessaging: false,
        canSeeDiscovery: true,
        profileStatus: "PENDING_REVIEW",
      },
      nextStep: "AWAIT_REVIEW",
    });

    await fetchSession();

    expect(httpMocks.getMemberJSON).toHaveBeenCalledWith("/me", { cache: "no-store" });
  });
});
