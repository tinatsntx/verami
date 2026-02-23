import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { HttpError } from "../../api/http";
import { readErrorEnvelope } from "../../api/errorEnvelope";
import { fetchMatchChatMessages, sendMatchChatMessage, type MatchChatMessage } from "../../api/matches";
import {
  fetchConciergeThread,
  fetchDashboardMatchProfile,
  fetchDashboardSummary,
  sendConciergeMessage,
  type DashboardMatchProfile,
  type DashboardSummary,
} from "../../api/dashboard";
import { ConvoStarters } from "../../components/ConvoStarters";
import { DraftWithVerami } from "../../components/DraftWithVerami";
import { WhyThisMatch } from "../../components/WhyThisMatch";
import {
  buildConvoStarters,
  buildWhyThisMatchBullets,
  type DraftRequest,
} from "../../lib/suggestions";

type ThreadMessage = {
  id: string;
  role: string;
  text: string;
  createdAt: string;
};

function formatMessageTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function isMembershipError(error: unknown): boolean {
  return error instanceof HttpError && error.response.status === 403;
}

async function resolveConciergeErrorMessage(error: unknown): Promise<string> {
  if (isMembershipError(error)) {
    const envelope = await readErrorEnvelope(error);
    const reason =
      typeof envelope?.details?.reason === "string"
        ? envelope.details.reason.toLowerCase()
        : "";
    if (reason.includes("rcfa")) {
      return "Complete RCFA in intake before using Concierge.";
    }
    if (reason.includes("step_up_verification_required") || reason.includes("additional_verification_required")) {
      return "Complete verification before using Concierge.";
    }
    return envelope?.message ?? "Concierge unlocks after membership is active.";
  }

  const envelope = await readErrorEnvelope(error);
  if (envelope?.message?.trim().length) {
    return envelope.message.trim();
  }
  return "We couldn’t send your message.";
}

export function DashboardMessagesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [activeTab, setActiveTab] = useState<"concierge" | "matches">("concierge");
  const [threadMessages, setThreadMessages] = useState<ThreadMessage[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [selectedMatchMessages, setSelectedMatchMessages] = useState<MatchChatMessage[]>([]);
  const [selectedMatchCanChat, setSelectedMatchCanChat] = useState(false);
  const [selectedMatchLoading, setSelectedMatchLoading] = useState(false);
  const [selectedMatchSending, setSelectedMatchSending] = useState(false);
  const [selectedMatchInput, setSelectedMatchInput] = useState("");
  const [conciergeInput, setConciergeInput] = useState("");
  const [conciergeMode, setConciergeMode] = useState<"coach" | "comms" | "planner">("coach");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [conciergeLocked, setConciergeLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [matchProfileCache, setMatchProfileCache] = useState<Record<string, DashboardMatchProfile>>({});

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setConciergeLocked(false);

    void Promise.allSettled([fetchDashboardSummary(), fetchConciergeThread(80)])
      .then(([summaryResult, threadResult]) => {
        if (!active) return;
        if (summaryResult.status === "rejected") {
          console.error("dashboard messages summary load failed", summaryResult.reason);
          setError("We couldn’t load messages right now.");
          return;
        }

        setSummary(summaryResult.value);

        if (threadResult.status === "fulfilled") {
          setThreadMessages(threadResult.value.thread?.messages ?? []);
          return;
        }

        if (isMembershipError(threadResult.reason)) {
          setConciergeLocked(true);
          setThreadMessages([]);
          return;
        }

        console.error("dashboard concierge thread load failed", threadResult.reason);
        setError("Concierge messages are temporarily unavailable.");
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const requestedTab = searchParams.get("tab");
    if (requestedTab === "matches") {
      setActiveTab("matches");
      return;
    }
    if (requestedTab === "concierge") {
      setActiveTab("concierge");
      return;
    }
    if (searchParams.get("matchId") || searchParams.get("prefill")) {
      setActiveTab("matches");
    }
  }, [searchParams]);

  const sortedMatchThreads = useMemo(() => {
    if (!summary) return [];
    return [...summary.messages.matches].sort((left, right) => {
      const leftTs = left.lastMessage?.createdAt ?? left.createdAt;
      const rightTs = right.lastMessage?.createdAt ?? right.createdAt;
      return new Date(rightTs).getTime() - new Date(leftTs).getTime();
    });
  }, [summary]);

  useEffect(() => {
    if (!sortedMatchThreads.length) {
      setSelectedMatchId(null);
      setSelectedMatchMessages([]);
      setSelectedMatchCanChat(false);
      return;
    }

    const requestedMatchId = searchParams.get("matchId");
    if (requestedMatchId && sortedMatchThreads.some((thread) => thread.matchId === requestedMatchId)) {
      setSelectedMatchId(requestedMatchId);
      return;
    }

    setSelectedMatchId((current) => {
      if (current && sortedMatchThreads.some((thread) => thread.matchId === current)) {
        return current;
      }
      return sortedMatchThreads[0].matchId;
    });
  }, [searchParams, sortedMatchThreads]);

  useEffect(() => {
    const prefill = searchParams.get("prefill");
    if (!prefill) {
      return;
    }
    setSelectedMatchInput(prefill);
    setActiveTab("matches");
    const next = new URLSearchParams(searchParams);
    next.delete("prefill");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const selectedMatchThread = useMemo(() => {
    if (!selectedMatchId) {
      return null;
    }
    return sortedMatchThreads.find((thread) => thread.matchId === selectedMatchId) ?? null;
  }, [sortedMatchThreads, selectedMatchId]);

  const selectedMatchProfile = useMemo(() => {
    if (!selectedMatchId) {
      return null;
    }
    return matchProfileCache[selectedMatchId] ?? null;
  }, [matchProfileCache, selectedMatchId]);

  useEffect(() => {
    const viewerEmail = summary?.user.email?.trim() ?? "";
    if (!selectedMatchId || !viewerEmail.length) {
      setSelectedMatchMessages([]);
      setSelectedMatchCanChat(false);
      return;
    }
    let active = true;
    setSelectedMatchLoading(true);
    setMatchError(null);
    void fetchMatchChatMessages(viewerEmail, selectedMatchId, 100)
      .then((response) => {
        if (!active) return;
        setSelectedMatchMessages(response.messages);
        setSelectedMatchCanChat(response.chat.canChat);
      })
      .catch((err) => {
        if (!active) return;
        console.error("dashboard match conversation load failed", err);
        setSelectedMatchMessages([]);
        setSelectedMatchCanChat(false);
        setMatchError("We couldn’t load this match conversation right now.");
      })
      .finally(() => {
        if (active) {
          setSelectedMatchLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [selectedMatchId, summary?.user.email]);

  useEffect(() => {
    if (!selectedMatchId || matchProfileCache[selectedMatchId]) {
      return;
    }

    let active = true;
    setProfileError(null);
    void fetchDashboardMatchProfile(selectedMatchId)
      .then((payload) => {
        if (!active) return;
        setMatchProfileCache((current) => ({ ...current, [selectedMatchId]: payload }));
      })
      .catch((err) => {
        if (!active) return;
        console.error("dashboard messages profile load failed", err);
        setProfileError("We couldn’t load this match profile detail right now.");
      });

    return () => {
      active = false;
    };
  }, [matchProfileCache, selectedMatchId]);

  const sendConcierge = async (text: string, mode: "coach" | "comms" | "planner", context?: Record<string, unknown>) => {
    const trimmed = text.trim();
    if (!trimmed.length) return;
    if (conciergeLocked) {
      setError("Concierge unlocks in Member lanes.");
      return;
    }
    setSending(true);
    setError(null);
    const localUserMessage: ThreadMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      text: trimmed,
      createdAt: new Date().toISOString(),
    };
    setThreadMessages((current) => [...current, localUserMessage]);
    setConciergeInput("");

    try {
      const response = await sendConciergeMessage({
        text: trimmed,
        mode,
        context,
      });
      setThreadMessages((current) => [
        ...current.filter((message) => message.id !== localUserMessage.id),
        localUserMessage,
        response.threadMessage,
      ]);
    } catch (err) {
      setThreadMessages((current) => current.filter((message) => message.id !== localUserMessage.id));
      setError(await resolveConciergeErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const sendMatchMessage = async () => {
    const viewerEmail = summary?.user.email?.trim() ?? "";
    if (!selectedMatchId || !viewerEmail.length) {
      setMatchError("We couldn’t identify your account email for messaging.");
      return;
    }
    const trimmed = selectedMatchInput.trim();
    if (!trimmed.length) return;

    setSelectedMatchSending(true);
    setMatchError(null);
    try {
      const result = await sendMatchChatMessage(viewerEmail, selectedMatchId, trimmed);
      if (!result.ok) {
        if (result.userMessage?.trim().length) {
          setMatchError(result.userMessage.trim());
        } else if (result.code === "chat_not_ready") {
          setMatchError("Both people need to confirm chat before messaging.");
        } else {
          setMatchError("We couldn’t send your match message right now.");
        }
        return;
      }

      setSelectedMatchMessages((current) => [...current, result.message]);
      setSelectedMatchInput("");
      setSummary((current) => {
        if (!current) {
          return current;
        }
        return {
          ...current,
          messages: {
            ...current.messages,
            matches: current.messages.matches.map((thread) =>
              thread.matchId === selectedMatchId
                ? {
                    ...thread,
                    unread: false,
                    lastMessage: {
                      id: result.message.id,
                      text: result.message.body,
                      createdAt: result.message.createdAt,
                    },
                  }
                : thread,
            ),
          },
        };
      });
    } catch (err) {
      console.error("dashboard match message send failed", err);
      setMatchError("We couldn’t send your match message right now.");
    } finally {
      setSelectedMatchSending(false);
    }
  };

  const convoStarters = useMemo(() => {
    if (!selectedMatchThread) {
      return [];
    }
    return buildConvoStarters({
      matchName: selectedMatchThread.partnerName,
      interests: selectedMatchProfile?.snapshotSummary.interests,
      values: selectedMatchProfile?.snapshotSummary.values,
      lastMessage:
        selectedMatchMessages[selectedMatchMessages.length - 1]?.body ??
        selectedMatchThread.lastMessage?.text ??
        null,
    });
  }, [selectedMatchMessages, selectedMatchProfile?.snapshotSummary.interests, selectedMatchProfile?.snapshotSummary.values, selectedMatchThread]);

  const whyThisMatchBullets = useMemo(
    () => buildWhyThisMatchBullets(summary?.profile.snapshotSummary, selectedMatchProfile?.snapshotSummary),
    [selectedMatchProfile?.snapshotSummary, summary?.profile.snapshotSummary],
  );

  const generateDraftsWithVerami = async (request: DraftRequest): Promise<string[]> => {
    if (conciergeLocked) {
      return [];
    }

    try {
      const response = await sendConciergeMessage({
        mode: "comms",
        text: request.userIntent?.trim().length
          ? request.userIntent
          : `Create three message drafts for goal=${request.goal}, tone=${request.tone}, length=${request.length}.`,
        context: {
          source: "dashboard_messages_draft",
          draftOnly: true,
          controls: {
            goal: request.goal,
            tone: request.tone,
            length: request.length,
            includeQuestion: request.includeQuestion,
          },
          match: {
            id: selectedMatchThread?.matchId ?? null,
            name: selectedMatchThread?.partnerName ?? request.matchName,
            interest: request.interest ?? null,
            lastMessage: request.lastMessage ?? null,
          },
        },
      });

      const suggestionDrafts = (response.suggestions ?? []).map((value) => value.trim()).filter(Boolean);
      if (suggestionDrafts.length) {
        return suggestionDrafts.slice(0, 3);
      }

      return response.assistantText
        .split(/\n+/)
        .map((line) => line.replace(/^\d+[).:-]?\s*/, "").trim())
        .filter((line) => line.length > 0)
        .slice(0, 3);
    } catch (err) {
      setMatchError(await resolveConciergeErrorMessage(err));
      return [];
    }
  };

  if (loading) {
    return <div className="h-48 animate-pulse rounded-3xl bg-slate-200" />;
  }

  return (
    <section className="space-y-4">
      <header className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <h1 className="text-2xl font-semibold text-slate-900">Messages</h1>
        <p className="text-sm text-slate-700">
          Your concierge helps you start, follow up, and plan dates — drafts only. You choose what to send.
        </p>
        <p className="mt-1 text-xs text-slate-500">I can draft messages, but I won’t send anything without your approval.</p>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              activeTab === "concierge" ? "bg-[var(--verami-color-primary)] text-white" : "bg-slate-100 text-slate-700"
            }`}
            onClick={() => setActiveTab("concierge")}
          >
            Concierge
          </button>
          <button
            type="button"
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              activeTab === "matches" ? "bg-[var(--verami-color-primary)] text-white" : "bg-slate-100 text-slate-700"
            }`}
            onClick={() => setActiveTab("matches")}
          >
            Matches ({summary?.messages.matches.length ?? 0})
          </button>
        </div>
      </header>

      {activeTab === "concierge" ? (
        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <div className="max-h-[28rem] space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
            {conciergeLocked ? (
              <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                <p className="font-semibold">Concierge is in Member lanes.</p>
                <p>Match conversations still appear in the Matches tab.</p>
                <Link
                  to="/dashboard/payments"
                  className="inline-flex rounded-md border border-amber-300 bg-white px-2 py-1 text-xs font-semibold text-amber-900 hover:border-amber-400"
                >
                  View membership lanes
                </Link>
              </div>
            ) : threadMessages.length ? (
              threadMessages.map((message) => (
                <div
                  key={message.id}
                  className={[
                    "max-w-[90%] rounded-md px-3 py-2 text-sm",
                    message.role === "assistant"
                      ? "bg-white text-slate-700"
                      : "ml-auto bg-slate-900 text-white",
                  ].join(" ")}
                >
                  {message.text}
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-600">No concierge history yet.</p>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-slate-600" htmlFor="concierge-mode">
              Mode
            </label>
            <select
              id="concierge-mode"
              value={conciergeMode}
              onChange={(event) => setConciergeMode(event.target.value as "coach" | "comms" | "planner")}
              className="rounded-md border border-slate-300 px-2 py-1 text-xs"
            >
              <option value="coach">Coach</option>
              <option value="comms">Comms</option>
              <option value="planner">Planner</option>
            </select>
          </div>

          <div className="mt-2 flex gap-2">
            <textarea
              value={conciergeInput}
              onChange={(event) => setConciergeInput(event.target.value)}
              rows={3}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
              placeholder="Ask concierge for guidance…"
            />
            <button
              type="button"
              disabled={sending || conciergeLocked || !conciergeInput.trim().length}
              onClick={() => void sendConcierge(conciergeInput, conciergeMode)}
              className="h-fit rounded-md bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              Send
            </button>
          </div>
        </article>
      ) : (
        <article className="space-y-4 rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">Match conversations</h2>
            {sortedMatchThreads.length ? (
              <div className="space-y-2">
                {sortedMatchThreads.map((thread) => (
                  <button
                    key={thread.matchId}
                    type="button"
                    onClick={() => {
                      setSelectedMatchId(thread.matchId);
                      setMatchError(null);
                      setProfileError(null);
                      const next = new URLSearchParams(searchParams);
                      next.set("matchId", thread.matchId);
                      setSearchParams(next, { replace: true });
                    }}
                    className={[
                      "w-full rounded-lg border p-3 text-left transition",
                      selectedMatchId === thread.matchId
                        ? "border-[var(--verami-color-primary)] bg-indigo-50/60 shadow-sm"
                        : "border-slate-200 bg-slate-50 hover:border-slate-300",
                    ].join(" ")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">{thread.partnerName}</p>
                        <span className="rounded-full border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                          {thread.status === "chat_open" ? "Matched" : "Pending"}
                        </span>
                        {thread.unread ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            Reply needed
                          </span>
                        ) : null}
                      </div>
                      <span className="text-xs text-slate-500">
                        {thread.lastMessage?.createdAt ? formatMessageTime(thread.lastMessage.createdAt) : ""}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-700">{thread.lastMessage?.text ?? "No messages yet."}</p>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-600">
                No match conversations yet. You’ll see threads here after a mutual chat opens.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">
                {selectedMatchThread ? `Conversation with ${selectedMatchThread.partnerName}` : "Conversation"}
              </p>
              {selectedMatchThread ? (
                <Link
                  to={`/dashboard/matches?matchId=${encodeURIComponent(selectedMatchThread.matchId)}`}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
                >
                  View profile
                </Link>
              ) : null}
            </div>

            {selectedMatchThread && selectedMatchProfile ? (
              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    {selectedMatchProfile.photos[0] ? (
                      <img
                        src={selectedMatchProfile.photos[0]}
                        alt={selectedMatchProfile.displayName}
                        className="h-14 w-14 rounded-full border border-slate-200 object-cover"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    ) : null}
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{selectedMatchProfile.displayName}</p>
                      <p className="text-xs text-slate-600">
                        {selectedMatchProfile.age ?? "Age hidden"}
                        {selectedMatchProfile.city ? ` • ${selectedMatchProfile.city}` : ""}
                        {selectedMatchProfile.state ? `, ${selectedMatchProfile.state}` : ""}
                      </p>
                      <p className="text-xs text-slate-600">
                        Intent: {selectedMatchProfile.snapshotSummary.relationshipIntent ?? "Not shared"}
                      </p>
                      <p className="text-xs text-slate-600">
                        Interests:{" "}
                        {selectedMatchProfile.snapshotSummary.interests.length
                          ? selectedMatchProfile.snapshotSummary.interests.slice(0, 2).join(", ")
                          : "Not shared"}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {selectedMatchProfile.verification?.phoneVerified ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-1 text-[11px] font-semibold text-emerald-700">
                        Phone verified
                      </span>
                    ) : null}
                    {selectedMatchProfile.verification?.selfieVerified ? (
                      <span className="rounded-full bg-indigo-100 px-2 py-1 text-[11px] font-semibold text-indigo-700">
                        Selfie verified
                      </span>
                    ) : null}
                  </div>
                </div>
                {selectedMatchProfile.photos.length > 1 ? (
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {selectedMatchProfile.photos.slice(1, 5).map((photoUrl, index) => (
                      <img
                        key={`${selectedMatchProfile.partnerId}-thumb-${index}`}
                        src={photoUrl}
                        alt={`${selectedMatchProfile.displayName} ${index + 2}`}
                        className="h-16 w-full rounded-md border border-slate-200 object-cover"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    ))}
                  </div>
                ) : null}
                <WhyThisMatch bullets={whyThisMatchBullets} className="mt-3" />
              </div>
            ) : null}

            {profileError ? <p className="mt-2 text-sm text-rose-600">{profileError}</p> : null}

            {!selectedMatchThread ? (
              <p className="mt-1 text-sm text-slate-600">Select a match above to open the conversation.</p>
            ) : selectedMatchLoading ? (
              <p className="mt-2 text-sm text-slate-600">Loading conversation…</p>
            ) : (
              <>
                <div className="mt-3 max-h-64 space-y-2 overflow-y-auto rounded-md border border-slate-200 bg-white p-3">
                  {selectedMatchMessages.length ? (
                    selectedMatchMessages.map((message) => (
                      <div
                        key={message.id}
                        className={[
                          "max-w-[85%] rounded-md px-3 py-2 text-sm",
                          message.isYou ? "ml-auto bg-slate-900 text-white" : "bg-slate-100 text-slate-800",
                        ].join(" ")}
                      >
                        <p>{message.body}</p>
                        <span className="mt-1 block text-[11px] opacity-75">{formatMessageTime(message.createdAt)}</span>
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-slate-500">No messages yet. Send the first hello.</p>
                  )}
                </div>

                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  <ConvoStarters starters={convoStarters} onSelect={(value) => setSelectedMatchInput(value)} />
                  <DraftWithVerami
                    matchName={selectedMatchThread.partnerName}
                    interest={selectedMatchProfile?.snapshotSummary.interests[0] ?? null}
                    lastMessage={
                      selectedMatchMessages[selectedMatchMessages.length - 1]?.body ??
                      selectedMatchThread.lastMessage?.text ??
                      null
                    }
                    onInsert={(value) => setSelectedMatchInput(value)}
                    onGenerateFromConcierge={generateDraftsWithVerami}
                  />
                </div>

                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={selectedMatchInput}
                    onChange={(event) => setSelectedMatchInput(event.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
                    placeholder={selectedMatchCanChat ? "Send a message…" : "Chat opens once both people confirm."}
                    disabled={selectedMatchSending || !selectedMatchCanChat}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void sendMatchMessage();
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => void sendMatchMessage()}
                    disabled={selectedMatchSending || !selectedMatchCanChat || !selectedMatchInput.trim().length}
                    className="rounded-md bg-[var(--verami-color-primary)] px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {selectedMatchSending ? "Sending…" : "Send"}
                  </button>
                </div>
                {!selectedMatchCanChat ? (
                  <p className="mt-2 text-xs text-slate-600">
                    This conversation is not open yet. Both people need to confirm chat.
                  </p>
                ) : null}
                {matchError ? <p className="mt-2 text-sm text-rose-600">{matchError}</p> : null}
              </>
            )}
          </div>
        </article>
      )}

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
    </section>
  );
}
