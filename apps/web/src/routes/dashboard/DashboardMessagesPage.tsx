import { useEffect, useMemo, useState } from "react";
import { HttpError } from "../../api/http";

import { fetchConciergeThread, fetchDashboardSummary, sendConciergeMessage, type DashboardSummary } from "../../api/dashboard";

type ThreadMessage = {
  id: string;
  role: string;
  text: string;
  createdAt: string;
};

function isMembershipError(error: unknown): boolean {
  return error instanceof HttpError && error.response.status === 403;
}

export function DashboardMessagesPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [activeTab, setActiveTab] = useState<"concierge" | "matches">("concierge");
  const [threadMessages, setThreadMessages] = useState<ThreadMessage[]>([]);
  const [conciergeInput, setConciergeInput] = useState("");
  const [conciergeMode, setConciergeMode] = useState<"coach" | "comms" | "planner">("coach");
  const [draftInput, setDraftInput] = useState("");
  const [draftSuggestions, setDraftSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void Promise.all([fetchDashboardSummary(), fetchConciergeThread(80)])
      .then(([summaryPayload, threadPayload]) => {
        if (!active) return;
        setSummary(summaryPayload);
        setThreadMessages(threadPayload.thread?.messages ?? []);
      })
      .catch((err) => {
        if (!active) return;
        if (isMembershipError(err)) {
          setError("Concierge unlocks after membership is active.");
          return;
        }
        console.error("dashboard messages load failed", err);
        setError("We couldn’t load messages right now.");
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

  const sortedMatchThreads = useMemo(() => {
    if (!summary) return [];
    return [...summary.messages.matches].sort((left, right) => {
      const leftTs = left.lastMessage?.createdAt ?? left.createdAt;
      const rightTs = right.lastMessage?.createdAt ?? right.createdAt;
      return new Date(rightTs).getTime() - new Date(leftTs).getTime();
    });
  }, [summary]);

  const sendConcierge = async (text: string, mode: "coach" | "comms" | "planner", context?: Record<string, unknown>) => {
    const trimmed = text.trim();
    if (!trimmed.length) return;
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
      setDraftSuggestions(response.suggestions ?? []);
    } catch (err) {
      setThreadMessages((current) => current.filter((message) => message.id !== localUserMessage.id));
      if (isMembershipError(err)) {
        setError("Concierge unlocks after membership is active.");
      } else {
        setError("We couldn’t send your message.");
      }
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />;
  }

  return (
    <section className="space-y-4">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">Messages</h1>
        <p className="text-sm text-slate-600">
          Concierge supports your messaging and planning. It drafts only—you approve before sending.
        </p>
        <p className="mt-1 text-xs text-slate-500">
          I can draft messages, but I won’t send anything without your approval.
        </p>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              activeTab === "concierge" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"
            }`}
            onClick={() => setActiveTab("concierge")}
          >
            Concierge
          </button>
          <button
            type="button"
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              activeTab === "matches" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"
            }`}
            onClick={() => setActiveTab("matches")}
          >
            Matches ({summary?.counts.unreadMessages ?? 0})
          </button>
        </div>
      </header>

      {activeTab === "concierge" ? (
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="max-h-[28rem] space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
            {threadMessages.length ? (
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
              disabled={sending || !conciergeInput.trim().length}
              onClick={() => void sendConcierge(conciergeInput, conciergeMode)}
              className="h-fit rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              Send
            </button>
          </div>
        </article>
      ) : (
        <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900">Match conversations</h2>
            {sortedMatchThreads.length ? (
              <div className="space-y-2">
                {sortedMatchThreads.map((thread) => (
                  <div key={thread.matchId} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{thread.partnerName}</p>
                      {thread.unread ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Unread
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-slate-700">{thread.lastMessage?.text ?? "No messages yet."}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-600">
                Match messaging isn’t active yet. You’ll see threads here after mutual chats open.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-semibold text-slate-900">Draft with Concierge</p>
            <p className="text-xs text-slate-600">
              Tell concierge what you want to say. It returns options you can choose from.
            </p>
            <textarea
              value={draftInput}
              onChange={(event) => setDraftInput(event.target.value)}
              rows={3}
              className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
              placeholder="Example: I want a warm but direct follow-up for this week."
            />
            <button
              type="button"
              disabled={sending || !draftInput.trim().length}
              onClick={() =>
                void sendConcierge(draftInput, "comms", {
                  source: "dashboard_matches",
                })
              }
              className="mt-2 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              Draft with Concierge
            </button>
            {draftSuggestions.length ? (
              <div className="mt-3 space-y-2">
                {draftSuggestions.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setDraftInput(option)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-700 hover:border-slate-400"
                  >
                    Use this: {option}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </article>
      )}

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
    </section>
  );
}
