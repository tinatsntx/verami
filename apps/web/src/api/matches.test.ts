import { beforeEach, describe, expect, it, vi } from "vitest";

const httpMocks = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  HttpError: class HttpError extends Error {},
}));

vi.mock("./http", () => ({
  getJSON: httpMocks.getJSON,
  postJSON: httpMocks.postJSON,
  HttpError: httpMocks.HttpError,
}));

import { fetchMatchChatMessages } from "./matches";

describe("fetchMatchChatMessages", () => {
  beforeEach(() => {
    httpMocks.getJSON.mockReset();
    httpMocks.getJSON.mockResolvedValue({ ok: true, chat: { matchId: "match-1" }, messages: [] });
  });

  it("requests the match's messages without an email in the address", async () => {
    await fetchMatchChatMessages("match-1");

    expect(httpMocks.getJSON).toHaveBeenCalledTimes(1);
    const url = String(httpMocks.getJSON.mock.calls[0][0]);
    expect(url).toBe("/v1/matches/chat/messages?matchId=match-1");
    expect(url).not.toMatch(/email/i);
    expect(url).not.toContain("@");
    expect(url).not.toContain("%40");
  });

  it("adds limit when given", async () => {
    await fetchMatchChatMessages("match-1", 120);

    const url = String(httpMocks.getJSON.mock.calls[0][0]);
    expect(url).toBe("/v1/matches/chat/messages?matchId=match-1&limit=120");
    expect(url).not.toMatch(/email/i);
    expect(url).not.toContain("@");
    expect(url).not.toContain("%40");
  });
});
