import { beforeEach, describe, expect, it, vi } from "vitest";

const httpMocks = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
}));

vi.mock("./http", () => ({
  getJSON: httpMocks.getJSON,
  postJSON: httpMocks.postJSON,
}));

import { fetchLaunchStatus, joinWaitlist } from "./launch";

describe("joinWaitlist", () => {
  beforeEach(() => {
    httpMocks.getJSON.mockReset();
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

  it("uses the statewide Texas region when loading launch controls", async () => {
    httpMocks.getJSON.mockResolvedValue({
      regionKey: "texas",
      name: "Texas",
      mode: "PUBLIC",
      inviteRequired: false,
      radiusMiles: 450,
    });

    await expect(fetchLaunchStatus()).resolves.toMatchObject({ regionKey: "texas", name: "Texas" });
    expect(httpMocks.getJSON).toHaveBeenCalledWith("/v1/launch/status?region=texas");
  });
});
