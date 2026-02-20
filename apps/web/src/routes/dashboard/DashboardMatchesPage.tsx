import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  fetchDashboardSummary,
  fetchDashboardMatchProfile,
  fetchGodModeStatus,
  seedGodModeDemoMatches,
  type DashboardMatchProfile,
  type DashboardSummary,
  type GodModeSeedDemoMatchesResponse,
  type GodModeStatus,
} from "../../api/dashboard";
import { HttpError } from "../../api/http";
import { readErrorEnvelope } from "../../api/errorEnvelope";
import { ResultsPage } from "../results/ResultsPage";

function summarizeSeededMatches(response: GodModeSeedDemoMatchesResponse): string {
  if (!response.matches.length) {
    return "Demo matches seeded.";
  }
  const names = response.matches.map((entry) => entry.partnerName);
  if (names.length === 1) {
    return `Demo match ready with ${names[0]}.`;
  }
  if (names.length === 2) {
    return `Demo matches ready with ${names[0]} and ${names[1]}.`;
  }
  const head = names.slice(0, -1).join(", ");
  const tail = names[names.length - 1];
  return `Demo matches ready with ${head}, and ${tail}.`;
}

function formatRelativeDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "recently";
  }
  const diff = Date.now() - parsed.getTime();
  if (diff < 60_000) {
    return "just now";
  }
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function DashboardMatchesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [godMode, setGodMode] = useState<GodModeStatus | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [seedBusy, setSeedBusy] = useState(false);
  const [seedNotice, setSeedNotice] = useState<string | null>(null);
  const [seedError, setSeedError] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileCache, setProfileCache] = useState<Record<string, DashboardMatchProfile>>({});
  const [resultsKey, setResultsKey] = useState(0);

  useEffect(() => {
    let active = true;
    setSeedError(null);
    setSeedNotice(null);
    setSummaryLoading(true);
    setSummaryError(null);
    void Promise.allSettled([fetchGodModeStatus(), fetchDashboardSummary()])
      .then(([godModeResult, summaryResult]) => {
        if (!active) return;
        if (godModeResult.status === "fulfilled") {
          setGodMode(godModeResult.value);
        } else {
          console.error("god mode status fetch failed", godModeResult.reason);
          setGodMode(null);
        }

        if (summaryResult.status === "fulfilled") {
          setSummary(summaryResult.value);
        } else {
          console.error("dashboard summary fetch failed", summaryResult.reason);
          setSummaryError("We couldn’t load your matched conversations.");
        }
      })
      .finally(() => {
        if (active) {
          setSummaryLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const canSeed = useMemo(() => Boolean(godMode?.enabled), [godMode?.enabled]);

  const handleSeedDemoMatches = async () => {
    if (!canSeed || seedBusy) {
      return;
    }
    setSeedBusy(true);
    setSeedError(null);
    setSeedNotice(null);
    try {
      const payload = await seedGodModeDemoMatches();
      setSeedNotice(`${summarizeSeededMatches(payload)} You can now test messages and Date Stakes.`);
      const nextSummary = await fetchDashboardSummary();
      setSummary(nextSummary);
      setResultsKey((current) => current + 1);
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setSeedError(envelope?.message ?? "Couldn’t seed demo matches right now.");
      } else {
        setSeedError("Couldn’t seed demo matches right now.");
      }
    } finally {
      setSeedBusy(false);
    }
  };

  const matchedThreads = useMemo(() => summary?.messages.matches ?? [], [summary?.messages.matches]);
  const selectedProfile = selectedMatchId ? profileCache[selectedMatchId] ?? null : null;

  useEffect(() => {
    if (!matchedThreads.length) {
      setSelectedMatchId(null);
      return;
    }

    const requestedMatchId = searchParams.get("matchId");
    if (requestedMatchId && matchedThreads.some((thread) => thread.matchId === requestedMatchId)) {
      setSelectedMatchId(requestedMatchId);
      return;
    }

    setSelectedMatchId((current) =>
      current && matchedThreads.some((thread) => thread.matchId === current) ? current : matchedThreads[0].matchId,
    );
  }, [matchedThreads, searchParams]);

  useEffect(() => {
    if (!selectedMatchId) {
      return;
    }
    if (profileCache[selectedMatchId]) {
      return;
    }
    let active = true;
    setProfileLoading(true);
    setProfileError(null);
    void fetchDashboardMatchProfile(selectedMatchId)
      .then((payload) => {
        if (!active) return;
        setProfileCache((current) => ({ ...current, [selectedMatchId]: payload }));
      })
      .catch((error) => {
        if (!active) return;
        console.error("dashboard match profile load failed", error);
        setProfileError("We couldn’t load that match profile right now.");
      })
      .finally(() => {
        if (active) {
          setProfileLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [profileCache, selectedMatchId]);

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Matches</h1>
            <p className="text-sm text-slate-600">
              Your match batch updates on your lane cadence. Use refresh when your next drop unlocks.
            </p>
          </div>
          {canSeed ? (
            <button
              type="button"
              onClick={() => void handleSeedDemoMatches()}
              disabled={seedBusy}
              className="rounded-xl bg-[var(--verami-color-primary)] px-3 py-2 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {seedBusy ? "Seeding…" : "Seed demo matches"}
            </button>
          ) : null}
        </div>
        {seedNotice ? (
          <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{seedNotice}</p>
        ) : null}
        {seedError ? (
          <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{seedError}</p>
        ) : null}
        {!canSeed ? (
          <p className="mt-3 text-xs text-slate-500">
            Need test conversations? Enable God Mode in Payments, then return here to seed demo matches.
          </p>
        ) : null}
      </section>

      <section className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">
            Active matched conversations ({matchedThreads.length})
          </h2>
          <Link
            to="/dashboard/messages"
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Open messages
          </Link>
        </div>
        {summaryLoading ? <p className="mt-2 text-sm text-slate-600">Loading matched conversations…</p> : null}
        {summaryError ? <p className="mt-2 text-sm text-rose-600">{summaryError}</p> : null}
        {!summaryLoading && !summaryError && matchedThreads.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">
            No active matched conversations yet. Seed demo matches or wait for your next drop.
          </p>
        ) : null}
        {matchedThreads.length > 0 ? (
          <div className="mt-3 space-y-2">
            {matchedThreads.map((thread) => (
              <button
                key={thread.matchId}
                type="button"
                onClick={() => {
                  setSelectedMatchId(thread.matchId);
                  setProfileError(null);
                  const next = new URLSearchParams(searchParams);
                  next.set("matchId", thread.matchId);
                  setSearchParams(next, { replace: true });
                }}
                className={[
                  "w-full rounded-xl border p-3 text-left transition",
                  selectedMatchId === thread.matchId
                    ? "border-[var(--verami-color-primary)] bg-indigo-50/50 shadow-sm"
                    : "border-slate-200 bg-slate-50 hover:border-slate-300",
                ].join(" ")}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{thread.partnerName}</p>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    Matched
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-700">
                  {thread.lastMessage?.text ?? "No messages yet."}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Last activity: {formatRelativeDate(thread.lastMessage?.createdAt ?? thread.createdAt)}
                </p>
              </button>
            ))}
          </div>
        ) : null}

        {selectedMatchId ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                {selectedProfile ? `${selectedProfile.displayName}'s profile` : "Match profile"}
              </h3>
              <Link
                to="/dashboard/messages"
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
              >
                Open conversation
              </Link>
            </div>
            {profileLoading ? <p className="mt-2 text-sm text-slate-600">Loading profile…</p> : null}
            {profileError ? <p className="mt-2 text-sm text-rose-600">{profileError}</p> : null}
            {selectedProfile ? (
              <>
                <p className="mt-2 text-sm text-slate-700">
                  {selectedProfile.age ? `${selectedProfile.age}` : "Age hidden"}
                  {selectedProfile.city ? ` • ${selectedProfile.city}` : ""}
                  {selectedProfile.state ? `, ${selectedProfile.state}` : ""}
                </p>
                {selectedProfile.bio ? <p className="mt-2 text-sm text-slate-700">{selectedProfile.bio}</p> : null}
                {selectedProfile.photos.length ? (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {selectedProfile.photos.slice(0, 6).map((photo, index) => (
                      <img
                        key={`${photo}-${index}`}
                        src={photo}
                        alt={`${selectedProfile.displayName} ${index + 1}`}
                        className="h-32 w-full rounded-lg border border-slate-200 object-cover"
                        loading="lazy"
                      />
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">No profile photos shared yet.</p>
                )}
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm text-slate-700">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Intent</p>
                    <p>{selectedProfile.snapshotSummary.relationshipIntent ?? "Not shared"}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm text-slate-700">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Values</p>
                    <p>{selectedProfile.snapshotSummary.values.length ? selectedProfile.snapshotSummary.values.join(", ") : "Not shared"}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm text-slate-700">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Interests</p>
                    <p>{selectedProfile.snapshotSummary.interests.length ? selectedProfile.snapshotSummary.interests.join(", ") : "Not shared"}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm text-slate-700">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Dealbreakers</p>
                    <p>{selectedProfile.snapshotSummary.dealbreakers.length ? selectedProfile.snapshotSummary.dealbreakers.join(", ") : "None listed"}</p>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="rounded-3xl border border-white/70 bg-white/90 p-2 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <ResultsPage key={resultsKey} />
      </div>
    </div>
  );
}
