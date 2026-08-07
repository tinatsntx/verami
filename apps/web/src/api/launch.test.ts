import { beforeEach, describe, expect, it, vi } from "vitest";

const httpMocks = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
}));

vi.mock("./http", () => ({
  getJSON: httpMocks.getJSON,
  postJSON: httpMocks.postJSON,
}));

import { joinWaitlist } from "./launch";

describe("joinWaitlist", () => {
  beforeEach(() => {
    httpMocks.postJSON.mockReset();
    httpMocks.postJSON.mockResolvedValue({ ok: true });
  });

  it("posts stable intent and explicit email consent with the waitlist contact", async () => {
    const input = {
      email: "person@example.com",
      zip: "75201",
      source: "landing" as const,
      intent: "serious_partnership" as const,
      emailConsent: true,
    };

    await expect(joinWaitlist(input)).resolves.toEqual({ ok: true });
    expect(httpMocks.postJSON).toHaveBeenCalledWith("/v1/launch/waitlist", input);
  });
});
