import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { authorizeDateStake, cancelDateStake, initiateDateStake, type DateStake } from "../../api/dateStakes";
import { fetchDashboardSummary, type DashboardSummary } from "../../api/dashboard";
import { HttpError } from "../../api/http";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { useSession } from "../../hooks/useSession";
import { buildStaticMemberJourney } from "../../lib/memberJourney";

const amounts = [500, 1000, 2000];
const graceWindows = [2, 4, 6];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type StakeAccessBlockReason = "membership_required" | "additional_verification_required" | "step_up_verification_required";

type ParsedHttpError = {
  status: number;
  code: string | null;
  reason: string | null;
  message: string | null;
  approvalUrl: string | null;
  orderId: string | null;
};

async function parseHttpError(error: unknown): Promise<ParsedHttpError | null> {
  if (!(error instanceof HttpError)) {
    return null;
  }

  let code: string | null = null;
  let reason: string | null = null;
  let message: string | null = null;
  let approvalUrl: string | null = null;
  let orderId: string | null = null;

  try {
    const payload = (await error.response.clone().json()) as
      | {
          error?: string | { code?: string; message?: string; details?: { reason?: string } };
          message?: string;
          reason?: string;
        }
      | null;
    if (typeof (payload as any)?.approvalUrl === "string") {
      approvalUrl = (payload as any).approvalUrl;
    }
    if (typeof (payload as any)?.orderId === "string") {
      orderId = (payload as any).orderId;
    }
    if (typeof payload?.error === "string") {
      reason = payload.error.toLowerCase();
      code = payload.error.toUpperCase();
    } else if (payload?.error && typeof payload.error === "object") {
      code = typeof payload.error.code === "string" ? payload.error.code : null;
      reason =
        typeof payload.error.details?.reason === "string"
          ? payload.error.details.reason.toLowerCase()
          : null;
      message = typeof payload.error.message === "string" ? payload.error.message : null;
    }
    if (!reason && typeof payload?.reason === "string") {
      reason = payload.reason.toLowerCase();
    }
    if (!message && typeof payload?.message === "string") {
      message = payload.message;
    }
  } catch {
    // Ignore non-JSON error responses.
  }

  return {
    status: error.response.status,
    code,
    reason,
    message,
    approvalUrl,
    orderId,
  };
}

function blockedMessage(reason: StakeAccessBlockReason): { text: string; ctaHref: string; ctaLabel: string } {
  if (reason === "membership_required") {
    return {
      text: "Date Stakes unlock in Member lanes. Upgrade to start refundable holds.",
      ctaHref: "/dashboard/payments",
      ctaLabel: "View membership lanes",
    };
  }

  return {
    text: "Additional verification is required before using Date Stakes.",
    ctaHref: "/dashboard/verification",
    ctaLabel: "Complete verification",
  };
}

export function StakesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { session, status: sessionStatus } = useSession();
  const approvalKeyRef = useRef<string | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [matchId, setMatchId] = useState("");
  const [initiatorId, setInitiatorId] = useState(session?.user.id ?? "");
  const [counterpartId, setCounterpartId] = useState("");
  const [amountCents, setAmountCents] = useState(500);
  const [graceWindowHours, setGraceWindowHours] = useState(2);
  const [accessBlockedReason, setAccessBlockedReason] = useState<StakeAccessBlockReason | null>(null);
  const [stake, setStake] = useState<DateStake | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const isDashboardContext = location.pathname.startsWith("/dashboard");

  const matches = useMemo(() => summary?.messages.matches ?? [], [summary]);
  const eligibleMatches = useMemo(
    () =>
      matches.filter(
        (entry) =>
          entry.status === "chat_open" &&
          Boolean(entry.lastMessage) &&
          !entry.introWindowClosed,
      ),
    [matches],
  );
  const selectedMatch = useMemo(
    () => eligibleMatches.find((entry) => entry.matchId === matchId) ?? null,
    [eligibleMatches, matchId],
  );
  const noMatches = eligibleMatches.length === 0;
  const amountLabel = useMemo(() => `$${(amountCents / 100).toFixed(0)}`, [amountCents]);
  const canStartStake =
    !loading &&
    !summaryLoading &&
    !noMatches &&
    !accessBlockedReason &&
    uuidPattern.test(matchId) &&
    uuidPattern.test(initiatorId) &&
    uuidPattern.test(counterpartId);
  const journeyModel = buildStaticMemberJourney({
    title: "Member journey",
    summary:
      "Date Stakes are part of the planning stage. They help two people confirm a real plan without turning trust into a threat or a hidden fee.",
    currentStepId: "plans",
    completedStepIds: ["join", "verify", "profile", "matches"],
    attentionStepIds: ["plans"],
    nextAction: {
      label: "Back to matches",
      detail: "Only use Date Stakes once a conversation is warm enough to move toward an actual date.",
      href: isDashboardContext ? "/dashboard/matches" : "/membership",
    },
  });

  useEffect(() => {
    const sessionUserId = session?.user.id;
    if (sessionUserId) {
      setInitiatorId(sessionUserId);
    }
  }, [session?.user.id]);

  useEffect(() => {
    let active = true;
    if (sessionStatus === "initial" || sessionStatus === "loading") {
      setSummaryLoading(true);
      return () => {
        active = false;
      };
    }
    if (!session) {
      setSummary(null);
      setAccessBlockedReason("membership_required");
      setError(null);
      setSummaryLoading(false);
      return () => {
        active = false;
      };
    }

    setSummaryLoading(true);
    void fetchDashboardSummary()
      .then((payload) => {
        if (!active) return;
        setSummary(payload);
        if (payload.user.id) {
          setInitiatorId(payload.user.id);
        }
        if (payload.membership.tier === "FREE_CORE") {
          setAccessBlockedReason("membership_required");
        } else {
          setAccessBlockedReason(null);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof HttpError && (err.response.status === 401 || err.response.status === 403)) {
          setAccessBlockedReason("membership_required");
          setError(null);
          return;
        }
        console.error("stakes summary load failed", err);
        setError("We couldn’t load your account status right now.");
      })
      .finally(() => {
        if (active) {
          setSummaryLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [session, sessionStatus]);

  useEffect(() => {
    if (!eligibleMatches.length) {
      return;
    }
    const params = new URLSearchParams(location.search);
    const requestedMatchId = params.get("matchId");
    if (requestedMatchId && eligibleMatches.some((entry) => entry.matchId === requestedMatchId)) {
      setMatchId(requestedMatchId);
      return;
    }
    const hasCurrent = eligibleMatches.some((entry) => entry.matchId === matchId);
    if (!hasCurrent) {
      setMatchId(eligibleMatches[0].matchId);
    }
  }, [eligibleMatches, location.search, matchId]);

  useEffect(() => {
    if (!selectedMatch) {
      return;
    }
    setCounterpartId(selectedMatch.partnerId);
  }, [selectedMatch]);

  const startStake = async () => {
    if (accessBlockedReason) {
      setError(blockedMessage(accessBlockedReason).text);
      return;
    }
    if (noMatches) {
      setError("Date Stakes need a confirmed match first.");
      return;
    }
    if (!uuidPattern.test(matchId) || !uuidPattern.test(initiatorId) || !uuidPattern.test(counterpartId)) {
      setError("We need valid match and user IDs before starting a stake.");
      return;
    }

    setLoading(true);
    setError(null);
    setStatusMessage(null);
    try {
      const init = await initiateDateStake({
        matchId,
        initiatorId,
        counterpartId,
        amountCents,
        graceWindowHours,
        initiatorOptIn: true,
        counterpartOptIn: true,
      });
      const created = init.stake;
      setStake(created);
      setStatusMessage("Stake created. Opening PayPal authorization...");
      const auth = await authorizeDateStake(created.id, initiatorId);
      if (auth.approvalUrl) {
        window.location.assign(auth.approvalUrl);
        return;
      }
      setStake(auth.stake);
      setStatusMessage("Authorization active. Holds will void when both show or cancel with grace.");
    } catch (err) {
      const parsed = await parseHttpError(err);
      if (parsed?.status === 409 && parsed.reason?.includes("payer_approval_required")) {
        if (parsed.approvalUrl) {
          setStatusMessage("Redirecting to PayPal for approval...");
          window.location.assign(parsed.approvalUrl);
          return;
        }
        setError("PayPal approval is required before authorization can complete.");
        return;
      }
      if (parsed?.status === 403) {
        const reason = parsed.reason ?? parsed.code?.toLowerCase() ?? "";
        if (reason.includes("membership_required")) {
          setAccessBlockedReason("membership_required");
          setError(blockedMessage("membership_required").text);
        } else if (reason.includes("step_up_verification_required")) {
          setAccessBlockedReason("step_up_verification_required");
          setError(blockedMessage("step_up_verification_required").text);
        } else if (reason.includes("additional_verification_required")) {
          setAccessBlockedReason("additional_verification_required");
          setError(blockedMessage("additional_verification_required").text);
        } else if (reason.includes("match_participant_mismatch")) {
          setError("This match isn’t eligible for stakes. Pick a live match from your list.");
        } else {
          setError(parsed.message || "You don’t have access to Date Stakes right now.");
        }
      } else if (parsed?.status === 400) {
        setError(parsed.message || "Please review your stake details and try again.");
      } else if (parsed?.status === 409) {
        setError(parsed.message || "Date Stakes requires an active conversation first.");
      } else {
        setError("Unable to start stake.");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (summaryLoading) {
      return;
    }
    const params = new URLSearchParams(location.search);
    const stakeId = params.get("stakeId");
    const orderId = params.get("token");
    const payerId = params.get("PayerID");
    const cancelled = params.get("cancelled");

    if (cancelled === "1") {
      setStatusMessage("PayPal checkout was canceled.");
      navigate("/stakes", { replace: true });
      return;
    }

    if (!stakeId || !orderId || !payerId || !initiatorId) {
      return;
    }

    const approvalKey = `${stakeId}:${orderId}:${payerId}`;
    if (approvalKeyRef.current === approvalKey) {
      return;
    }
    approvalKeyRef.current = approvalKey;

    let active = true;
    setLoading(true);
    setError(null);
    setStatusMessage("Finalizing PayPal authorization...");
    void authorizeDateStake(stakeId, initiatorId, { orderId, payerId })
      .then((response) => {
        if (!active) return;
        setStake(response.stake);
        setStatusMessage("Authorization active. Holds will void when both show or cancel with grace.");
      })
      .catch(async (error) => {
        if (!active) return;
        const parsed = await parseHttpError(error);
        setError(parsed?.message ?? "Unable to finalize PayPal authorization.");
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
        navigate("/stakes", { replace: true });
      });

    return () => {
      active = false;
    };
  }, [initiatorId, location.search, navigate, summaryLoading]);

  const cancelStake = async () => {
    if (!stake) return;
    setLoading(true);
    setError(null);
    try {
      const cancelled = await cancelDateStake(stake.id, initiatorId, true);
      setStake(cancelled.stake);
      setStatusMessage("Cancelled with grace. Holds released.");
    } catch (err) {
      const parsed = await parseHttpError(err);
      setError(parsed?.message || "Unable to cancel stake.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-10">
      <header className="space-y-2">
        {isDashboardContext ? (
          <Link to="/dashboard/matches" className="text-sm font-semibold text-[var(--verami-color-primary)] hover:underline">
            Back to matches
          </Link>
        ) : null}
        <p className="text-sm uppercase tracking-[0.2em] text-slate-500">Date Stakes</p>
        <h1 className="text-3xl font-semibold text-slate-900">Move warm conversations toward a real plan</h1>
        <p className="text-slate-600">
          Date Stakes are an optional refundable hold. They are designed to reinforce follow-through, not punish people
          or replace trust and safety judgment.
        </p>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 space-y-1">
          <p>• Set a small refundable hold. If the date happens, the authorization is voided automatically.</p>
          <p>• If plans change inside the grace window, both sides release cleanly.</p>
          <p>• This is optional trust infrastructure, not a required fee for using Verami.</p>
        </div>
      </header>

      <MemberJourneyCard model={journeyModel} compact />

      <section className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        {summaryLoading ? (
          <p className="text-sm text-slate-600">Checking your membership and match status…</p>
        ) : null}
        {accessBlockedReason ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p>{blockedMessage(accessBlockedReason).text}</p>
            <Link
              to={blockedMessage(accessBlockedReason).ctaHref}
              className="mt-2 inline-flex rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900"
            >
              {blockedMessage(accessBlockedReason).ctaLabel}
            </Link>
          </div>
        ) : null}
        {noMatches && !summaryLoading ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            Date Stakes start after you have a live match conversation.
          </div>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Match</label>
            {eligibleMatches.length ? (
              <select
                value={matchId}
                onChange={(event) => setMatchId(event.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                {eligibleMatches.map((entry) => (
                  <option key={entry.matchId} value={entry.matchId}>
                    {entry.partnerName} ({entry.matchId.slice(0, 8)})
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={matchId}
                onChange={(e) => setMatchId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
                placeholder="match id"
              />
            )}
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Your user ID</label>
            <input
              value={initiatorId}
              onChange={(e) => setInitiatorId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
              placeholder="initiator id"
              readOnly={Boolean(summary?.user.id)}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Counterpart user ID</label>
            <input
              value={counterpartId}
              onChange={(e) => setCounterpartId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
              placeholder="counterpart id"
              readOnly={Boolean(selectedMatch)}
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Amount (per person)</p>
            <div className="flex flex-wrap gap-2">
              {amounts.map((amt) => {
                const active = amt === amountCents;
                return (
                  <button
                    key={amt}
                    onClick={() => setAmountCents(amt)}
                    className={`rounded-full border px-3 py-2 text-sm ${
                      active ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-700"
                    }`}
                  >
                    ${amt / 100}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Grace window</p>
            <div className="flex flex-wrap gap-2">
              {graceWindows.map((hours) => {
                const active = hours === graceWindowHours;
                return (
                  <button
                    key={hours}
                    onClick={() => setGraceWindowHours(hours)}
                    className={`rounded-full border px-3 py-2 text-sm ${
                      active ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-700"
                    }`}
                  >
                    {hours}h
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            onClick={startStake}
            disabled={!canStartStake}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-white font-semibold disabled:opacity-60"
          >
            {loading ? "Starting..." : `Start ${amountLabel} refundable hold`}
          </button>
          <button
            onClick={cancelStake}
            disabled={!stake || loading}
            className="rounded-lg border border-slate-200 px-4 py-2 text-slate-700 disabled:opacity-60"
          >
            Cancel with grace
          </button>
        </div>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {statusMessage ? <p className="text-sm text-emerald-700">{statusMessage}</p> : null}
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Status</h2>
        {stake ? (
          <div className="space-y-2 text-sm text-slate-700">
            <p>
              <span className="font-medium text-slate-900">Status:</span> {stake.status}
            </p>
            <p>
              <span className="font-medium text-slate-900">Amount:</span> {amountLabel}
            </p>
            <p>
              <span className="font-medium text-slate-900">Grace window:</span> {stake.graceWindowHours}h
            </p>
            {stake.paypalOrderId ? (
              <p>
                <span className="font-medium text-slate-900">PayPal order:</span> {stake.paypalOrderId}
              </p>
            ) : null}
            {stake.paypalAuthorizationId ? (
              <p>
                <span className="font-medium text-slate-900">Authorization:</span> {stake.paypalAuthorizationId}
              </p>
            ) : null}
            {stake.ruleOutcome ? (
              <p>
                <span className="font-medium text-slate-900">Rule outcome:</span> {stake.ruleOutcome}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-slate-600">No stake created yet.</p>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-slate-100 bg-slate-50 p-5 text-sm text-slate-700">
        <p className="font-semibold text-slate-900">How it works</p>
        <p>• Create a refundable hold. The amount is authorized, not captured up front.</p>
        <p>• If both show or cancel inside the grace window, the authorization is voided.</p>
        <p>• If someone no-shows, the authorization stays in place until the normal authorization window expires.</p>
      </section>
    </div>
  );
}
