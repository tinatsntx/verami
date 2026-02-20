import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { sendFeedback, type FeedbackAction } from "../../api/feedback";
import { HttpError, getJSON } from "../../api/http";
import { readErrorEnvelope } from "../../api/errorEnvelope";
import { getRcfaStatus } from "../../api/rcfa";
import { MatchCard, type MatchCardProps } from "../../components/MatchCard";
import { getVerificationLevelStatus, type VerificationLevelStatus } from "../../api/verification";
import { MatchExplainCard } from "../../components/MatchExplainCard";
import { Toast } from "../../components/Toast";
import { FEATURE_RCFA_ENABLED } from "../../config/featureFlags";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { useOptionalSession } from "../../hooks/useSession";
import { isMembershipGateRequired } from "../../lib/postIntakeFlow";
import { hasCompletedRcfa } from "../../lib/rcfaGate";
import { useStoredEmail } from "../concierge/hooks/useStoredEmail";

type MatchResponse = {
  ok: boolean;
  items: MatchCardProps["item"][];
  nextCursor?: string;
  meta?: MatchDropMeta;
};

type FeedbackStatus = "idle" | "sending" | "sent" | "error";

type MatchDropMeta = {
  generatedAt: string;
  nextDropAt: string;
  tier: "FREE_CORE" | "FOUNDING" | "MEMBER";
  slateSize: number;
  cooldownHours: number;
  cached: boolean;
};

const FEEDBACK_OPTIONS: Array<{ action: FeedbackAction; label: string }> = [
  { action: "more_like_this", label: "More like this" },
  { action: "less_like_this", label: "Less like this" },
  { action: "hard_no", label: "Hard no" },
];

function deriveDisplayNameFromEmail(emailValue: string | null): string {
  if (!emailValue) {
    return "there";
  }

  const localPart = emailValue.split("@", 1)[0]?.trim() ?? "";
  if (!localPart) {
    return "there";
  }

  const segments = localPart.split(/[._+\s-]+/).filter(Boolean);
  if (segments.length === 0) {
    return "there";
  }

  const formatted = segments.map((segment) =>
    segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase(),
  );

  return formatted.join(" ");
}

function useOptionalIntakeWizard() {
  try {
    return useIntakeWizard();
  } catch (_error) {
    return null;
  }
}

function getRemainingMs(nextDropAt: string): number | null {
  const parsed = new Date(nextDropAt);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.getTime() - Date.now();
}

function describeTimeUntil(nextDropAt: string): string {
  const remainingMs = getRemainingMs(nextDropAt);
  if (remainingMs == null) {
    return "soon";
  }
  if (remainingMs <= 0) {
    return "now";
  }
  const minutes = Math.ceil(remainingMs / 60000);
  if (minutes < 60) {
    return `${minutes}m`;
  }
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) {
    return `${hours}h`;
  }
  const days = Math.ceil(hours / 24);
  return `${days}d`;
}

function describeUnlockWindow(nextDropAt: string): string {
  const remainingMs = getRemainingMs(nextDropAt);
  if (remainingMs == null || remainingMs <= 0) {
    return "now";
  }
  const minutes = Math.ceil(remainingMs / 60000);
  if (minutes < 60) {
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) {
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  const days = Math.ceil(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

export function ResultsPage() {
  const navigate = useNavigate();
  const sessionState = useOptionalSession();
  const session = sessionState?.session ?? null;
  const wizard = useOptionalIntakeWizard();
  const sessionEmail = typeof session?.user.email === "string" ? session.user.email.trim() : "";
  const wizardEmail = wizard?.draft.account.email?.trim();
  const storedEmail = useStoredEmail(wizardEmail && wizardEmail.length ? wizardEmail : undefined);
  const email = (storedEmail ?? sessionEmail).trim();

  const [items, setItems] = useState<MatchCardProps["item"][]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [dropMeta, setDropMeta] = useState<MatchDropMeta | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [feedbackStatus, setFeedbackStatus] = useState<Record<string, FeedbackStatus>>({});
  const [welcomeName, setWelcomeName] = useState("there");
  const [showWelcomeToast, setShowWelcomeToast] = useState(false);
  const [dropToastMessage, setDropToastMessage] = useState<string | null>(null);
  const [verificationStatus, setVerificationStatus] = useState<VerificationLevelStatus | null>(null);
  const [flowGateStatus, setFlowGateStatus] = useState<
    "checking" | "ready" | "membership_required" | "rcfa_required" | "error"
  >(
    FEATURE_RCFA_ENABLED ? "checking" : "ready",
  );

  const skeletonItems = useMemo(() => Array.from({ length: 3 }, (_, index) => index), []);
  const hasPersonaInsights = useMemo(
    () =>
      items.some((item) => {
        const extras = item.explanations;
        return Boolean(
          extras?.personaNarrative?.trim() || extras?.personaReasons?.length || extras?.personaConflicts?.length,
        );
      }),
    [items],
  );

  useEffect(() => {
    let cancelled = false;

    const ensureRcfaComplete = async () => {
      let redirectMembership = false;
      let nextStatus: "ready" | "membership_required" | "rcfa_required" | "error" = "ready";

      if (!FEATURE_RCFA_ENABLED) {
        redirectMembership = isMembershipGateRequired();
      } else {
        try {
          const rcfaStatus = await getRcfaStatus();
          if (!hasCompletedRcfa(rcfaStatus.latest)) {
            nextStatus = "rcfa_required";
          } else {
            redirectMembership = isMembershipGateRequired();
          }
        } catch (err) {
          console.error("rcfa status fetch failed", err);
          nextStatus = "error";
        }
      }

      if (cancelled) {
        return;
      }

      if (nextStatus === "ready" && redirectMembership) {
        nextStatus = "membership_required";
      }
      setFlowGateStatus(nextStatus);
      if (nextStatus === "rcfa_required") {
        navigate("/intake/rcfa", { replace: true });
        return;
      }

      if (nextStatus === "membership_required") {
        navigate("/membership?next=%2Fresults", { replace: true });
      }
    };

    void ensureRcfaComplete();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const fetchMatches = useCallback(
    async (options?: { cursor?: string; append?: boolean; force?: boolean }) => {
      if (!email) return;
      const cursor = options?.cursor;
      const append = options?.append ?? false;
      const force = options?.force ?? false;
      setStatus("loading");
      setError(null);
      try {
        const params = new URLSearchParams({ email });
        if (cursor) {
          params.set("cursor", cursor);
        }
        if (force) {
          params.set("force", "1");
        }
        const query = params.toString();
        const payload = await getJSON<MatchResponse>(`/v1/matches${query.length ? `?${query}` : ""}`);
        if (!payload.ok) {
          throw new Error("matches_fetch_failed");
        }
        setItems((current) => (append ? [...current, ...payload.items] : payload.items));
        setDropMeta((current) => payload.meta ?? (append ? current : null));
        setNextCursor(payload.nextCursor ?? null);
        setStatus("ready");
      } catch (err) {
        if (err instanceof HttpError) {
          const envelope = await readErrorEnvelope(err);
          const reason =
            envelope?.details && typeof envelope.details.reason === "string"
              ? envelope.details.reason.toLowerCase().trim()
              : "";

          if (err.response.status === 403 && reason === "membership_required") {
            setStatus("ready");
            setItems([]);
            setNextCursor(null);
            setDropMeta(null);
            return;
          }

          setStatus("error");
          setError(envelope?.message ?? `matches_fetch_failed_${err.response.status}`);
        } else if (err instanceof Error && typeof err.message === "string") {
          setStatus("error");
          setError(err.message);
        } else {
          setStatus("error");
          setError("Unable to load matches right now.");
        }
      }
    },
    [email],
  );

  useEffect(() => {
    if (!email || flowGateStatus !== "ready") return;
    fetchMatches();
  }, [email, fetchMatches, flowGateStatus]);

  useEffect(() => {
    if (!email || flowGateStatus !== "ready") return;
    let cancelled = false;
    getVerificationLevelStatus()
      .then((status) => {
        if (!cancelled) {
          setVerificationStatus(status);
        }
      })
      .catch((err) => {
        console.error("verification status fetch failed", err);
      });

    return () => {
      cancelled = true;
    };
  }, [email, flowGateStatus]);

  useEffect(() => {
    let cancelled = false;
    try {
      const storedEmail = sessionStorage.getItem("duet:lastSubmittedEmail");
      const derivedName = deriveDisplayNameFromEmail(storedEmail);
      if (!cancelled) {
        setWelcomeName(derivedName);
      }

      const hasSeenToast = sessionStorage.getItem("duet:seenResultsToast");
      if (!hasSeenToast && !cancelled) {
        setShowWelcomeToast(true);
      }
    } catch (_error) {
      // Ignore storage access issues (e.g., SSR or privacy settings).
    }

    return () => {
      cancelled = true;
    };
  }, []);

  const handleDismissToast = useCallback(() => {
    setShowWelcomeToast(false);
    try {
      sessionStorage.setItem("duet:seenResultsToast", "1");
    } catch (_error) {
      // Ignore storage access issues.
    }
  }, []);

  const handleLoadMore = useCallback(() => {
    if (nextCursor) {
      void fetchMatches({ cursor: nextCursor, append: true });
    }
  }, [fetchMatches, nextCursor]);

  const handleRefresh = useCallback(() => {
    if (status === "loading") {
      return;
    }
    const nextDropAt = dropMeta?.nextDropAt;
    if (nextDropAt) {
      const remainingMs = getRemainingMs(nextDropAt);
      if (remainingMs != null && remainingMs > 0) {
        setDropToastMessage(`Your next match drop unlocks in ${describeUnlockWindow(nextDropAt)}.`);
        return;
      }
    }
    void fetchMatches({ force: true });
  }, [dropMeta?.nextDropAt, fetchMatches, status]);

  const handleFeedback = useCallback(
    async (matchId: string, action: FeedbackAction) => {
      if (!email) return;
      setFeedbackStatus((prev) => ({ ...prev, [matchId]: "sending" }));
      try {
        await sendFeedback(email, matchId, action);
        setFeedbackStatus((prev) => ({ ...prev, [matchId]: "sent" }));
      } catch (err) {
        console.error("match_feedback_failed", err);
        setFeedbackStatus((prev) => ({ ...prev, [matchId]: "error" }));
      }
    },
    [email],
  );

  if (flowGateStatus === "checking") {
    return (
      <section className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold text-slate-900">Your matches</h1>
        <p className="text-sm text-slate-600">Preparing your next step…</p>
      </section>
    );
  }

  if (flowGateStatus === "error") {
    return (
      <section className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold text-slate-900">Your matches</h1>
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-sm font-semibold text-amber-900">
            We couldn&apos;t verify RCFA completion.
          </p>
          <p className="mt-1 text-sm text-amber-800">
            Continue the RCFA quick check-in before viewing matches.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/intake/rcfa", { replace: true })}
          className="inline-flex w-fit items-center justify-center rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-500"
        >
          Continue RCFA quick check-in
        </button>
      </section>
    );
  }

  if (flowGateStatus === "rcfa_required") {
    return (
      <section className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold text-slate-900">Your matches</h1>
        <p className="text-sm text-slate-600">RCFA quick check-in is required before matchmaking.</p>
      </section>
    );
  }

  if (flowGateStatus === "membership_required") {
    return (
      <section className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold text-slate-900">Your matches</h1>
        <p className="text-sm text-slate-600">Opening membership options before match results…</p>
      </section>
    );
  }

  if (!email) {
    return (
      <section className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold text-slate-900">Your matches</h1>
        <p className="text-sm text-slate-600">We need your account email before we can load match drops.</p>
      </section>
    );
  }

  const accountActive = (verificationStatus?.verificationLevel ?? 0) >= 1;

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold text-slate-900">Your matches</h1>
          <p className="text-sm text-slate-600">
            {hasPersonaInsights
              ? "Hybrid recommendations weaving in the Village Matchmaker's perspective."
              : "We are actively searching for aligned matches based on your preferences."}
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          {dropMeta?.nextDropAt ? (
            <p className="text-xs text-slate-600">Next match drop: {describeTimeUntil(dropMeta.nextDropAt)}</p>
          ) : null}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={status === "loading"}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-500 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {status === "loading" ? "Refreshing…" : "Refresh matches"}
          </button>
          {accountActive ? (
            <span className="inline-flex items-center gap-2 self-start rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 sm:self-end">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
              Account Active
            </span>
          ) : null}
        </div>
      </header>

      {showWelcomeToast ? (
        <Toast
          message={`Welcome, ${welcomeName} \u2014 here are your first matches \u2728`}
          onClose={handleDismissToast}
          durationMs={5000}
        />
      ) : null}

      {dropToastMessage ? (
        <Toast
          message={dropToastMessage}
          onClose={() => setDropToastMessage(null)}
          durationMs={4000}
        />
      ) : null}

      {status === "error" && error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {status === "loading" && items.length === 0 ? (
        <div className="grid gap-4">
          {skeletonItems.map((key) => (
            <div key={key} className="h-32 animate-pulse rounded-xl bg-slate-200" aria-hidden />
          ))}
        </div>
      ) : (
        <div className="grid gap-6">
          {items.map((item) => {
            const personaNarrative = item.explanations?.personaNarrative;
            const personaReasons = item.explanations?.personaReasons ?? [];
            const personaConflicts = item.explanations?.personaConflicts ?? [];
            const hasPersonaDetails = Boolean(
              personaNarrative?.trim() || personaReasons.length || personaConflicts.length,
            );
            const feedbackState = feedbackStatus[item.id] ?? "idle";
            const isSending = feedbackState === "sending";

            return (
              <div key={item.id} className="space-y-3">
                <MatchCard
                  item={item}
                  viewerEmail={email}
                  viewerVerificationLevel={verificationStatus?.verificationLevel}
                  viewerVerificationNextSteps={verificationStatus?.nextSteps}
                />
                {hasPersonaDetails ? (
                  <div className="space-y-3">
                    <MatchExplainCard
                      narrative={personaNarrative ?? undefined}
                      reasons={personaReasons}
                      conflicts={personaConflicts}
                    />
                    <div
                      className="flex flex-wrap gap-2"
                      role="group"
                      aria-label={`Feedback options for ${item.safeProfileSummary.displayName ?? "this match"}`}
                    >
                      {FEEDBACK_OPTIONS.map(({ action, label }) => (
                        <button
                          key={action}
                          type="button"
                          disabled={isSending}
                          onClick={() => handleFeedback(item.id, action)}
                          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:border-brand-500 hover:text-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-60"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-slate-600" aria-live="polite">
                      {feedbackState === "sent"
                        ? "Thanks for sharing that. We'll tune future matches."
                        : feedbackState === "error"
                        ? "We couldn't record that feedback just yet. Please try again."
                        : feedbackState === "sending"
                        ? "Sending your signal \u2026"
                        : ""}
                    </p>
                  </div>
                ) : null}
              </div>
            );
          })}
          {items.length === 0 && status === "ready" && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-lg font-semibold text-slate-900">We are searching for your match.</p>
              <p className="mt-2 text-sm text-slate-600">
                We will notify you as soon as we find someone aligned.
              </p>
            </div>
          )}
        </div>
      )}

      {nextCursor && status !== "loading" ? (
        <button
          type="button"
          onClick={handleLoadMore}
          className="self-start rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-brand-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          Load more matches
        </button>
      ) : null}
    </section>
  );
}

