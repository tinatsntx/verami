import "@testing-library/jest-dom/vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, vi } from "vitest";

import { CHAT_REFRESH_INTERVAL_MS, MatchCard } from "../MatchCard";
import type { MatchCardProps } from "../MatchCard";
import * as matchesApi from "../../api/matches";
import type { MatchChatMessage, MatchChatState } from "../../api/matches";
import * as reportsApi from "../../api/reports";

const baseItem: MatchCardProps["item"] = {
  id: "match-1",
  reasons: [],
  conflicts: [],
  safeProfileSummary: {
    displayName: "Jamie",
    city: "Dallas",
  },
  chat: null,
};

describe("MatchCard trust ladder", () => {
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("shows photo verified badge in profile and chat header", () => {
    render(
      <MemoryRouter>
        <MatchCard
          viewerEmail="viewer@example.com"
          viewerVerificationLevel={2}
          item={{
            ...baseItem,
            safeProfileSummary: {
              ...baseItem.safeProfileSummary,
              photoVerified: true,
            },
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("Photo Verified")).toHaveLength(2);
  });

  it("blocks chat readiness when viewer lacks photo verification", () => {
    render(
      <MemoryRouter>
        <MatchCard
          viewerEmail="viewer@example.com"
          viewerVerificationLevel={1}
          item={baseItem}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Complete photo verification to unlock chat.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Signal I am ready to chat" })).toBeDisabled();
  });

  it("shows safety tools before chat opens", () => {
    render(
      <MemoryRouter>
        <MatchCard
          viewerEmail="viewer@example.com"
          viewerVerificationLevel={2}
          item={baseItem}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Safety tools")).toBeInTheDocument();
    expect(screen.getByText("Review the fit, then decide whether to open chat")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Report profile" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request block help" })).toHaveAttribute(
      "href",
      "mailto:support@verami.app?subject=Manual%20block%20request",
    );
  });

  it("shows a ready-to-chat next step when both people can message", () => {
    render(
      <MemoryRouter>
        <MatchCard
          viewerEmail="viewer@example.com"
          viewerVerificationLevel={2}
          item={{
            ...baseItem,
            chat: {
              matchId: "chat-1",
              youConfirmed: true,
              themConfirmed: true,
              canChat: true,
              chatOpenedAt: new Date().toISOString(),
              closesAt: null,
              windowClosed: false,
              lastMessage: null,
            },
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Chat just opened")).toBeInTheDocument();
    expect(screen.getByText("Conversation just opened")).toBeInTheDocument();
    expect(screen.getByText("Start with one easy exchange first")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Send first message" })).toHaveAttribute(
      "href",
      "/dashboard/messages?tab=matches&matchId=chat-1",
    );
  });

  it("shows bounded chemistry assist copy instead of shared-tag overlap", async () => {
    await userEvent.click(
      render(
        <MemoryRouter>
          <MatchCard
            viewerEmail="viewer@example.com"
            viewerVerificationLevel={2}
            item={{
              ...baseItem,
              whyYoureSeeingThis: ["Aligned preferences and profile signals."],
              chemistryRerank: {
                eligible: true,
                applied: true,
                state: "applied",
                reason: "applied",
                confidenceBucket: "high",
                boostBand: "small",
              },
            }}
          />
        </MemoryRouter>,
      ).getByRole("button", { name: /Why this match/i }),
    );

    expect(screen.getByText("Chemistry assist active")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Optional chemistry settings slightly adjusted this curated order without replacing your main match signals.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Chemistry overlap")).not.toBeInTheDocument();
  });

  it("shows the moderation reference after a report is submitted", async () => {
    const submitReportMock = vi
      .spyOn(reportsApi, "submitReport")
      .mockResolvedValue({ ok: true, reportId: "report-1", caseId: "case-1", reference: "RPT-ABC12345" });

    render(
      <MemoryRouter>
        <MatchCard
          viewerEmail="viewer@example.com"
          viewerVerificationLevel={2}
          item={{
            ...baseItem,
            chat: {
              matchId: "chat-1",
              youConfirmed: true,
              themConfirmed: true,
              canChat: true,
              chatOpenedAt: new Date().toISOString(),
              closesAt: null,
              windowClosed: false,
              lastMessage: {
                body: "Hi there",
                senderId: "match-user",
                createdAt: new Date().toISOString(),
              },
            },
          }}
        />
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Report profile" }));

    expect(await screen.findByText("Report received. Reference: RPT-ABC12345.")).toBeInTheDocument();
    expect(submitReportMock).toHaveBeenCalledWith({
      targetType: "profile",
      targetId: "match-1",
      reason: "JOB_SOLICITATION",
    });
  });
});

function openChat(matchId: string): MatchChatState {
  return {
    matchId,
    youConfirmed: true,
    themConfirmed: true,
    canChat: true,
    chatOpenedAt: "2026-02-18T00:00:00.000Z",
    closesAt: null,
    windowClosed: false,
    lastMessage: null,
  };
}

function chatMessage(id: string, body: string): MatchChatMessage {
  return {
    id,
    senderId: "match-user",
    body,
    createdAt: "2026-02-18T00:00:00.000Z",
    isYou: false,
  };
}

function chatItem(id: string, matchId: string): MatchCardProps["item"] {
  return { ...baseItem, id, chat: openChat(matchId) };
}

describe("MatchCard chat messages", () => {
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads and shows messages without staying on the loading state", async () => {
    const fetchMock = vi.spyOn(matchesApi, "fetchMatchChatMessages").mockResolvedValue({
      ok: true,
      chat: openChat("chat-1"),
      messages: [chatMessage("msg-1", "Hello from Jamie")],
    });

    render(
      <MemoryRouter>
        <MatchCard viewerEmail="viewer@example.com" viewerVerificationLevel={2} item={chatItem("match-1", "chat-1")} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Hello from Jamie")).toBeInTheDocument();
    expect(screen.queryByText("Loading messages...")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("viewer@example.com", "chat-1");
  });

  it("shows the error once and does not refetch automatically after a failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi
      .spyOn(matchesApi, "fetchMatchChatMessages")
      .mockRejectedValue(new Error("network down"));

    render(
      <MemoryRouter>
        <MatchCard viewerEmail="viewer@example.com" viewerVerificationLevel={2} item={chatItem("match-1", "chat-1")} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Could not load chat messages. Try again.")).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(screen.queryByText("Loading messages...")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("loads the new match's messages when the item changes, ignoring a slow previous response", async () => {
    let resolveFirst: (value: Awaited<ReturnType<typeof matchesApi.fetchMatchChatMessages>>) => void = () => {};
    const fetchMock = vi.spyOn(matchesApi, "fetchMatchChatMessages").mockImplementation((_email, matchId) => {
      if (matchId === "chat-1") {
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve({
        ok: true,
        chat: openChat("chat-2"),
        messages: [chatMessage("msg-2", "Hi from the second match")],
      });
    });

    const { rerender } = render(
      <MemoryRouter>
        <MatchCard viewerEmail="viewer@example.com" viewerVerificationLevel={2} item={chatItem("match-1", "chat-1")} />
      </MemoryRouter>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("viewer@example.com", "chat-1"));

    rerender(
      <MemoryRouter>
        <MatchCard viewerEmail="viewer@example.com" viewerVerificationLevel={2} item={chatItem("match-2", "chat-2")} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Hi from the second match")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("viewer@example.com", "chat-2");

    await act(async () => {
      resolveFirst({
        ok: true,
        chat: openChat("chat-1"),
        messages: [chatMessage("msg-1", "Stale first match message")],
      });
    });

    expect(screen.queryByText("Stale first match message")).not.toBeInTheDocument();
    expect(screen.getByText("Hi from the second match")).toBeInTheDocument();
  });

  it("retries a failed load once when the member chooses Try again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi
      .spyOn(matchesApi, "fetchMatchChatMessages")
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce({
        ok: true,
        chat: openChat("chat-1"),
        messages: [chatMessage("msg-1", "Hello after retry")],
      });

    render(
      <MemoryRouter>
        <MatchCard viewerEmail="viewer@example.com" viewerVerificationLevel={2} item={chatItem("match-1", "chat-1")} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Could not load chat messages. Try again.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Hello after retry")).toBeInTheDocument();
    expect(screen.queryByText("Could not load chat messages. Try again.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("MatchCard chat refresh", () => {
  let visibility: DocumentVisibilityState = "visible";

  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  });

  beforeEach(() => {
    visibility = "visible";
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => visibility,
    });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (document as { visibilityState?: DocumentVisibilityState }).visibilityState;
    vi.restoreAllMocks();
  });

  function setVisibility(next: DocumentVisibilityState) {
    visibility = next;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }

  function advanceRefreshInterval() {
    act(() => {
      vi.advanceTimersByTime(CHAT_REFRESH_INTERVAL_MS);
    });
  }

  function renderOpenChat() {
    return render(
      <MemoryRouter>
        <MatchCard viewerEmail="viewer@example.com" viewerVerificationLevel={2} item={chatItem("match-1", "chat-1")} />
      </MemoryRouter>,
    );
  }

  it("shows a new message from the other person after the refresh interval", async () => {
    const fetchMock = vi
      .spyOn(matchesApi, "fetchMatchChatMessages")
      .mockResolvedValueOnce({ ok: true, chat: openChat("chat-1"), messages: [chatMessage("msg-1", "Hello from Jamie")] })
      .mockResolvedValueOnce({
        ok: true,
        chat: openChat("chat-1"),
        messages: [chatMessage("msg-1", "Hello from Jamie"), chatMessage("msg-2", "Are you free Friday?")],
      });

    renderOpenChat();
    expect(await screen.findByText("Hello from Jamie")).toBeInTheDocument();

    advanceRefreshInterval();

    expect(await screen.findByText("Are you free Friday?")).toBeInTheDocument();
    expect(screen.queryByText("Loading messages...")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith("viewer@example.com", "chat-1");
  });

  it("does not refresh while the tab is hidden and refreshes once when it becomes visible", async () => {
    const fetchMock = vi.spyOn(matchesApi, "fetchMatchChatMessages").mockResolvedValue({
      ok: true,
      chat: openChat("chat-1"),
      messages: [chatMessage("msg-1", "Hello from Jamie")],
    });

    renderOpenChat();
    expect(await screen.findByText("Hello from Jamie")).toBeInTheDocument();

    setVisibility("hidden");
    advanceRefreshInterval();
    advanceRefreshInterval();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    setVisibility("visible");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the visible messages and shows no error when a background refresh fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi
      .spyOn(matchesApi, "fetchMatchChatMessages")
      .mockResolvedValueOnce({ ok: true, chat: openChat("chat-1"), messages: [chatMessage("msg-1", "Hello from Jamie")] })
      .mockRejectedValueOnce(new Error("network down"));

    renderOpenChat();
    expect(await screen.findByText("Hello from Jamie")).toBeInTheDocument();

    advanceRefreshInterval();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText("Hello from Jamie")).toBeInTheDocument();
    expect(screen.queryByText("Could not load chat messages. Try again.")).not.toBeInTheDocument();
    expect(screen.queryByText("Loading messages...")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("neither drops nor duplicates a message sent while a refresh is in flight", async () => {
    const sent: MatchChatMessage = {
      id: "msg-mine",
      senderId: "viewer-user",
      body: "Friday works for me",
      createdAt: "2026-02-18T00:05:00.000Z",
      isYou: true,
    };
    let resolveRefresh: (value: Awaited<ReturnType<typeof matchesApi.fetchMatchChatMessages>>) => void = () => {};
    const fetchMock = vi
      .spyOn(matchesApi, "fetchMatchChatMessages")
      .mockResolvedValueOnce({ ok: true, chat: openChat("chat-1"), messages: [chatMessage("msg-1", "Hello from Jamie")] })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve;
          }),
      )
      .mockResolvedValueOnce({
        ok: true,
        chat: openChat("chat-1"),
        messages: [chatMessage("msg-1", "Hello from Jamie"), sent],
      });
    vi.spyOn(matchesApi, "sendMatchChatMessage").mockResolvedValue({ ok: true, message: sent });

    renderOpenChat();
    expect(await screen.findByText("Hello from Jamie")).toBeInTheDocument();

    advanceRefreshInterval();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    await userEvent.type(screen.getByPlaceholderText("Send a quick hello"), "Friday works for me");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Friday works for me")).toBeInTheDocument();

    // The in-flight refresh was answered before the send landed, so it does not include it.
    await act(async () => {
      resolveRefresh({ ok: true, chat: openChat("chat-1"), messages: [chatMessage("msg-1", "Hello from Jamie")] });
    });
    expect(screen.getAllByText("Friday works for me")).toHaveLength(1);
    expect(screen.getByText("Hello from Jamie")).toBeInTheDocument();

    advanceRefreshInterval();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getAllByText("Friday works for me")).toHaveLength(1);
    expect(screen.getByText("Hello from Jamie")).toBeInTheDocument();
  });

  it("stops refreshing after unmount", async () => {
    const fetchMock = vi.spyOn(matchesApi, "fetchMatchChatMessages").mockResolvedValue({
      ok: true,
      chat: openChat("chat-1"),
      messages: [chatMessage("msg-1", "Hello from Jamie")],
    });

    const view = renderOpenChat();
    expect(await screen.findByText("Hello from Jamie")).toBeInTheDocument();
    advanceRefreshInterval();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    view.unmount();
    advanceRefreshInterval();
    advanceRefreshInterval();
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

type CompatibilityDimension = NonNullable<NonNullable<MatchCardProps["item"]["compatibility"]>["vector"]>[number];

function dimension(id: string, label: string, type: string, status: string, explanation: string): CompatibilityDimension {
  return { id, label, type, status, explanation };
}

const unknownFoundational: CompatibilityDimension[] = [
  dimension("intent", "Relationship intent", "FOUNDATIONAL", "UNKNOWN", "Relationship intent needs more info."),
  dimension("kids", "Family plans", "FOUNDATIONAL", "UNKNOWN", "Family plans needs more info."),
  dimension("lifestyle", "Lifestyle", "FOUNDATIONAL", "UNKNOWN", "Lifestyle needs more info."),
  dimension("values", "Core values", "FOUNDATIONAL", "UNKNOWN", "Core values needs more info."),
];

async function renderCompatibility(vector: CompatibilityDimension[]) {
  render(
    <MemoryRouter>
      <MatchCard
        viewerEmail="viewer@example.com"
        viewerVerificationLevel={2}
        item={{ ...baseItem, compatibility: { vector } }}
      />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole("button", { name: /Why this match/i }));
}

describe("MatchCard compatibility preview", () => {
  beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
  });

  it("builds strengths and watch-outs from known dimensions when foundational ones are unknown", async () => {
    await renderCompatibility([
      ...unknownFoundational,
      dimension("stress", "Stress support", "PROCESS", "STRONG", "You both lean in under stress."),
      dimension("conflict", "Conflict repair", "PROCESS", "MIXED", "Repair styles differ a little."),
      dimension("closeness", "Closeness pacing", "PROCESS", "GOOD", "Similar pacing for closeness."),
      dimension("empathy", "Empathy", "PROCESS", "WATCH", "Worth talking through early."),
      dimension("trust", "Trust building", "PROCESS", "GOOD", "Trust builds in similar ways."),
    ]);

    expect(screen.getByText("Strongest early fit: Stress support, Closeness pacing.")).toBeInTheDocument();
    expect(screen.getByText("Worth discussing early: Conflict repair, Empathy.")).toBeInTheDocument();
    expect(screen.getByText("Stress support")).toBeInTheDocument();
    expect(screen.getByText("Empathy")).toBeInTheDocument();
    expect(screen.queryByText("Trust building")).not.toBeInTheDocument();
    expect(screen.queryByText("Relationship intent")).not.toBeInTheDocument();
  });

  it("renders sensibly with no strengths or watch-outs when every dimension is unknown", async () => {
    await renderCompatibility(unknownFoundational);

    expect(screen.getByText("Compatibility snapshot")).toBeInTheDocument();
    expect(
      screen.getByText("This match is still forming, so treat the fit as directional rather than settled."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Strongest early fit/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Worth discussing early/)).not.toBeInTheDocument();
  });
});
