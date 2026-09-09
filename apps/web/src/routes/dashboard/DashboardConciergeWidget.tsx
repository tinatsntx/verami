import { useEffect, useMemo, useState } from "react";

import { HttpError } from "../../api/http";
import {
  fetchConciergeThread,
  fetchDashboardSummary,
  sendConciergeMessage,
  type DashboardSummary,
} from "../../api/dashboard";

type ConciergeMessage = {
  id: string;
  role: string;
  text: string;
  createdAt: string;
};

type QuickAction = {
  label: string;
  mode: "coach" | "comms" | "planner" | "profile";
  prompt: string;
  actionKey?: string;
  detail?: string;
};

const quickActions: QuickAction[] = [
  { label: "Improve profile", mode: "coach", prompt: "Help me improve my profile." },
  { label: "Draft a reply", mode: "comms", prompt: "Draft a reply to this match message." },
  { label: "Plan a date", mode: "planner", prompt: "Plan a simple first date for this week." },
  { label: "Explain this match", mode: "coach", prompt: "Explain why this match might work for me." },
];

function shouldShowMembershipHint(error: unknown): boolean {
  return error instanceof HttpError && error.response.status === 403;
}

export function DashboardConciergeWidget() {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [messages, setMessages] = useState<ConciergeMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [membershipLocked, setMembershipLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    setMembershipLocked(false);
    void fetchDashboardSummary()
      .then((summary) => {
        if (!active) return null;
        setSummary(summary);
        if (summary.membership.tier === "FREE_CORE") {
          setMembershipLocked(true);
          setError("Concierge unlocks after membership is active.");
          return null;
        }
        return fetchConciergeThread(30);
      })
      .then((payload) => {
        if (!active || !payload) return;
        setMessages(payload.thread?.messages ?? []);
      })
      .catch((err) => {
        if (!active) return;
        if (shouldShowMembershipHint(err)) {
          setMembershipLocked(true);
          setError("Concierge unlocks after membership is active.");
          return;
        }
        setError("We could not load concierge history right now.");
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [open]);

  const canSend = useMemo(
    () => input.trim().length > 0 && !loading && !membershipLocked,
    [input, loading, membershipLocked],
  );

  const operatorQuickActions = useMemo<QuickAction[]>(() => {
    const recommended = summary?.nextBestActions?.slice(0, 4) ?? [];
    if (!recommended.length) {
      return quickActions;
    }
    return recommended.map((action) => ({
      label: action.title,
      mode: action.conciergeMode,
      prompt: action.conciergePrompt,
      actionKey: action.key,
      detail: action.detail,
    }));
  }, [summary]);

  const baseContext = useMemo(() => {
    if (!summary) {
      return undefined;
    }
    return {
      source: "dashboard_widget",
      nextBestActions: summary.nextBestActions.slice(0, 3).map((action) => ({
        key: action.key,
        title: action.title,
        detail: action.detail,
        ctaPath: action.ctaPath,
        conciergeMode: action.conciergeMode,
      })),
      relationshipProfile: {
        band: summary.relationshipProfile.band,
        overallScore: summary.relationshipProfile.overallScore,
        trustScore: summary.relationshipProfile.trustScore,
        outcomeScore: summary.relationshipProfile.outcomeScore,
        summaryBullets: summary.relationshipProfile.summaryBullets.slice(0, 2),
      },
      queue: {
        unreadMessages: summary.counts.unreadMessages,
        newMatches: summary.counts.newMatches,
      },
    };
  }, [summary]);

  const runSend = async (
    text: string,
    mode: "coach" | "comms" | "planner" | "profile",
    extraContext?: Record<string, unknown>,
  ) => {
    if (membershipLocked) {
      setError("Concierge unlocks after membership is active.");
      return;
    }
    const trimmed = text.trim();
    if (!trimmed.length) {
      return;
    }

    const optimisticId = `local-${Date.now()}`;
    setMessages((current) => [
      ...current,
      {
        id: optimisticId,
        role: "user",
        text: trimmed,
        createdAt: new Date().toISOString(),
      },
    ]);
    setInput("");
    setLoading(true);
    setError(null);
    setSuggestions([]);

    try {
      const response = await sendConciergeMessage({
        text: trimmed,
        mode,
        context: {
          ...(baseContext ?? {}),
          ...(extraContext ?? {}),
        },
      });
      setMessages((current) => {
        const withoutOptimistic = current.filter((entry) => entry.id !== optimisticId);
        return [
          ...withoutOptimistic,
          {
            id: `user-${Date.now()}`,
            role: "user",
            text: trimmed,
            createdAt: new Date().toISOString(),
          },
          response.threadMessage,
        ];
      });
      setSuggestions(response.suggestions ?? []);
    } catch (err) {
      setMessages((current) => current.filter((entry) => entry.id !== optimisticId));
      if (shouldShowMembershipHint(err)) {
        setError("Concierge unlocks after membership is active.");
      } else {
        setError("We couldn’t send that. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleQuickAction = (action: QuickAction) => {
    void runSend(action.prompt, action.mode, action.actionKey ? {
      selectedAction: {
        key: action.actionKey,
        title: action.label,
        detail: action.detail ?? null,
      },
    } : undefined);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls="dashboard-concierge"
        className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-4 z-40 inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-900 px-4 py-2 text-sm font-semibold text-white shadow-lg transition hover:bg-brand-800 md:bottom-6"
      >
        Ask Verami
      </button>

      {open ? (
        <section id="dashboard-concierge" aria-label="Verami Concierge" className="verami-form fixed bottom-[calc(9rem+env(safe-area-inset-bottom))] right-4 z-50 max-h-[calc(100dvh-11rem-env(safe-area-inset-bottom))] w-[min(calc(100vw-2rem),24rem)] overflow-y-auto overscroll-contain rounded-2xl border border-brand-100 bg-white p-4 shadow-2xl md:bottom-20 md:max-h-[calc(100dvh-7rem)]">
          <header className="mb-2">
            <button type="button" aria-label="Close concierge" onClick={() => setOpen(false)} className="float-right ml-2 flex h-11 w-11 items-center justify-center rounded-full bg-slate-50 text-xl text-slate-600">×</button>
            <p className="text-sm font-semibold text-slate-900">Verami Concierge</p>
            <p className="text-xs text-slate-500">
              Tell me what you want help with—profile, messages, or planning.
            </p>
            <p className="mt-1 text-xs text-slate-600">
              I can draft messages, but I won’t send anything without your approval.
            </p>
          </header>

          <div className="mb-2 flex flex-wrap gap-2">
            {operatorQuickActions.map((action) => (
              <button
                key={action.label}
                type="button"
                onClick={() => handleQuickAction(action)}
                className="rounded-full border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-400"
              >
                {action.label}
              </button>
            ))}
          </div>

          <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2">
            {messages.length === 0 && !loading ? (
              <p className="text-xs text-slate-500">Start a chat to get profile, messaging, or date-planning help.</p>
            ) : null}
            {messages.map((message) => (
              <div
                key={message.id}
                className={[
                  "rounded-md px-2.5 py-2 text-xs",
                  message.role === "assistant" ? "bg-white text-slate-700" : "bg-slate-900 text-white",
                ].join(" ")}
              >
                {message.text}
              </div>
            ))}
          </div>

          {suggestions.length ? (
            <div className="mt-2 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Draft options</p>
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="w-full rounded-md border border-slate-300 px-2 py-1 text-left text-xs text-slate-700 hover:border-slate-400"
                  onClick={() => setInput(suggestion)}
                >
                  Use this: {suggestion}
                </button>
              ))}
            </div>
          ) : null}

          <form className="mt-2 flex gap-2" onSubmit={(event) => { event.preventDefault(); if (canSend) void runSend(input, "coach"); }}>
            <input
              aria-label="Message to Verami Concierge"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-base text-slate-800 outline-none focus:border-brand-500"
              placeholder="Ask Verami Concierge…"
            />
            <button
              type="submit"
              disabled={!canSend}
              className="rounded-md bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              Send
            </button>
          </form>
          {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
        </section>
      ) : null}
    </>
  );
}
