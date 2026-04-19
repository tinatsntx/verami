import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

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
import { submitReport } from "../../api/reports";
import { SafetyToolsCard } from "../../components/SafetyToolsCard";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { MatchJourneyCard } from "../../components/member/MatchJourneyCard";
import { MatchNextStepCard } from "../../components/member/MatchNextStepCard";
import { ResultsPage } from "../results/ResultsPage";
import { WhyThisMatch } from "../../components/WhyThisMatch";
import { buildDashboardMemberJourney } from "../../lib/memberJourney";
import { buildMatchJourneyModel } from "../../lib/matchJourney";
import { buildSuggestedNextMessage, buildWhyThisMatchBullets } from "../../lib/suggestions";

type TriageTab = "new" | "reply_needed" | "planning" | "all";

const STALE_DAYS_THRESHOLD = 4;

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

function matchIsStale(value: string | null | undefined): boolean {
  if (!value) {
    return true;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return true;
  }
  const diffDays = (Date.now() - parsed.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= STALE_DAYS_THRESHOLD;
}

function threadCanMoveToPlanning(thread: DashboardSummary["messages"]["matches"][number]): boolean {
  return (
    thread.status === "chat_open" &&
    Boolean(thread.lastMessage) &&
    !thread.introWindowClosed &&
    !matchIsStale(thread.lastMessage?.createdAt)
  );
}

export function DashboardMatchesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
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
  const [activeTab, setActiveTab] = useState<TriageTab>("new");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("UNSAFE_BEHAVIOR");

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
    if (!matchedThreads.length) {
      return;
    }
    const missingIds = matchedThreads
      .map((thread) => thread.matchId)
      .filter((matchId) => !profileCache[matchId]);
    if (!missingIds.length) {
      return;
    }

    let active = true;
    void Promise.all(
      missingIds.slice(0, 8).map(async (matchId) => {
        try {
          const profile = await fetchDashboardMatchProfile(matchId);
          return { matchId, profile };
        } catch {
          return null;
        }
      }),
    ).then((results) => {
      if (!active) return;
      const updates: Record<string, DashboardMatchProfile> = {};
      for (const item of results) {
        if (item) {
          updates[item.matchId] = item.profile;
        }
      }
      if (Object.keys(updates).length) {
        setProfileCache((current) => ({ ...current, ...updates }));
      }
    });

    return () => {
      active = false;
    };
  }, [matchedThreads, profileCache]);

  const selectedProfile = selectedMatchId ? profileCache[selectedMatchId] ?? null : null;

  useEffect(() => {
    if (!selectedMatchId || profileCache[selectedMatchId]) {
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

  const filteredThreads = useMemo(() => {
    if (!matchedThreads.length) {
      return [];
    }

    if (activeTab === "all") {
      return matchedThreads;
    }
    if (activeTab === "planning") {
      return matchedThreads.filter((thread) => threadCanMoveToPlanning(thread));
    }
    if (activeTab === "reply_needed") {
      return matchedThreads.filter((thread) => thread.unread);
    }
    return matchedThreads.filter((thread) => !thread.lastMessage || matchIsStale(thread.lastMessage.createdAt));
  }, [activeTab, matchedThreads]);

  useEffect(() => {
    if (!filteredThreads.length) {
      return;
    }
    if (selectedMatchId && filteredThreads.some((thread) => thread.matchId === selectedMatchId)) {
      return;
    }
    setSelectedMatchId(filteredThreads[0].matchId);
  }, [filteredThreads, selectedMatchId]);

  const triageCounts = useMemo(
    () => ({
      new: matchedThreads.filter((thread) => !thread.lastMessage || matchIsStale(thread.lastMessage.createdAt)).length,
      reply_needed: matchedThreads.filter((thread) => thread.unread).length,
      planning: matchedThreads.filter((thread) => threadCanMoveToPlanning(thread)).length,
      all: matchedThreads.length,
    }),
    [matchedThreads],
  );

  const selectedThread = useMemo(
    () => filteredThreads.find((thread) => thread.matchId === selectedMatchId) ?? null,
    [filteredThreads, selectedMatchId],
  );

  const whyThisMatchBullets = useMemo(
    () => buildWhyThisMatchBullets(summary?.profile.snapshotSummary, selectedProfile?.snapshotSummary),
    [selectedProfile?.snapshotSummary, summary?.profile.snapshotSummary],
  );

  const openChat = (matchId: string) => {
    navigate(`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(matchId)}`);
  };

  const getOpener = (matchId: string) => {
    const thread = matchedThreads.find((candidate) => candidate.matchId === matchId);
    if (!thread) {
      return;
    }
    const profile = profileCache[matchId];
    const opener = buildSuggestedNextMessage({
      matchName: thread.partnerName,
      interests: profile?.snapshotSummary.interests ?? [],
      values: profile?.snapshotSummary.values ?? [],
      lastMessage: thread.lastMessage?.text ?? null,
    });
    navigate(
      `/dashboard/messages?tab=matches&matchId=${encodeURIComponent(matchId)}&prefill=${encodeURIComponent(opener)}`,
    );
  };

  const selectedThreadEligibleForStake = Boolean(
    selectedThread &&
      threadCanMoveToPlanning(selectedThread),
  );
  const selectedJourneyModel = useMemo(
    () =>
      selectedThread
        ? buildMatchJourneyModel({
            partnerName: selectedThread.partnerName,
            matchId: selectedThread.matchId,
            membership: summary?.membership ?? null,
            verification: summary?.verification ?? null,
            thread: {
              status: selectedThread.status,
              introWindowClosed: selectedThread.introWindowClosed,
              unread: selectedThread.unread,
              hasMessages: Boolean(selectedThread.lastMessage),
              planningEligible: selectedThreadEligibleForStake,
              lastActivityAt: selectedThread.lastMessage?.createdAt ?? selectedThread.createdAt,
            },
            dateStake: selectedProfile?.dateStake ?? null,
          })
        : null,
    [selectedProfile?.dateStake, selectedThread, selectedThreadEligibleForStake, summary?.membership, summary?.verification],
  );
  const memberJourney = useMemo(
    () =>
      summary
        ? buildDashboardMemberJourney(summary, selectedThreadEligibleForStake ? "plans" : "matches")
        : null,
    [selectedThreadEligibleForStake, summary],
  );

  useEffect(() => {
    setReportNotice(null);
  }, [selectedMatchId]);

  const handleReportSelectedProfile = async () => {
    if (reportBusy || !selectedThread) {
      return;
    }
    setReportBusy(true);
    setReportNotice(null);
    try {
      const response = await submitReport({
        targetType: "profile",
        targetId: selectedProfile?.partnerId ?? selectedThread.partnerId ?? selectedThread.matchId,
        reason: reportReason,
      });
      setReportNotice(
        response.reference ? `Report received. Reference: ${response.reference}.` : "Report received.",
      );
    } catch (error) {
      console.error("dashboard matches report failed", error);
      setReportNotice("Could not submit report.");
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Matches</h1>
            <p className="text-sm text-slate-600">
              Curated drops, explainable fit notes, and clear safety exits so you can focus on real conversations.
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
      </section>

      {memberJourney ? <MemberJourneyCard model={memberJourney} compact /> : null}

      <section className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Triage</h2>
          <Link
            to="/dashboard/messages?tab=matches"
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Open messages
          </Link>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {([
            ["new", "New"],
            ["reply_needed", "Reply needed"],
            ["planning", "Planning"],
            ["all", "All"],
          ] as Array<[TriageTab, string]>).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={[
                "rounded-full px-3 py-1.5 text-xs font-semibold transition",
                activeTab === tab
                  ? "bg-[var(--verami-color-primary)] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200",
              ].join(" ")}
            >
              {label} ({triageCounts[tab]})
            </button>
          ))}
        </div>

        {summaryLoading ? <p className="mt-3 text-sm text-slate-600">Loading matched conversations…</p> : null}
        {summaryError ? <p className="mt-3 text-sm text-rose-600">{summaryError}</p> : null}
        {!summaryLoading && !summaryError && filteredThreads.length === 0 ? (
          <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-4 text-sm text-slate-700">
            We’re searching for people who match your intent + dealbreakers. Add photos and prompts to improve match quality.
          </p>
        ) : null}

        {filteredThreads.length > 0 ? (
          <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
            <div className="space-y-2">
              {filteredThreads.map((thread) => {
                const profile = profileCache[thread.matchId];
                const threadJourney = buildMatchJourneyModel({
                  partnerName: thread.partnerName,
                  matchId: thread.matchId,
                  membership: summary?.membership ?? null,
                  verification: summary?.verification ?? null,
                  thread: {
                    status: thread.status,
                    introWindowClosed: thread.introWindowClosed,
                    unread: thread.unread,
                    hasMessages: Boolean(thread.lastMessage),
                    planningEligible: threadCanMoveToPlanning(thread),
                    lastActivityAt: thread.lastMessage?.createdAt ?? thread.createdAt,
                  },
                  dateStake: profile?.dateStake ?? null,
                });
                const suggested = buildSuggestedNextMessage({
                  matchName: thread.partnerName,
                  interests: profile?.snapshotSummary.interests ?? [],
                  values: profile?.snapshotSummary.values ?? [],
                  lastMessage: thread.lastMessage?.text ?? null,
                });
                return (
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
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{thread.partnerName}</p>
                      <p className="text-xs text-slate-500">
                        {formatRelativeDate(thread.lastMessage?.createdAt ?? thread.createdAt)}
                      </p>
                    </div>
                    {thread.introWindowClosed ? (
                      <p className="mt-1 text-xs font-semibold text-rose-700">
                        Intro window closed before first message.
                      </p>
                    ) : null}
                    <p className="mt-1 text-sm text-slate-700">{thread.lastMessage?.text ?? "No messages yet."}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {threadJourney.primaryLabel}
                      </span>
                      {threadJourney.flags.includes("stake_available") ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Date Stakes available
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      {threadJourney.planningSummary}
                    </p>
                    <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Suggested next message
                    </p>
                    <p className="text-xs text-slate-700">{suggested}</p>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  {selectedProfile ? `${selectedProfile.displayName}` : "Match detail"}
                </h3>
              </div>

              {!selectedThread ? (
                <p className="mt-2 text-sm text-slate-600">Select a match to see details.</p>
              ) : profileLoading ? (
                <p className="mt-2 text-sm text-slate-600">Loading profile…</p>
              ) : selectedProfile ? (
                <>
                  <p className="mt-2 text-sm text-slate-700">
                    {selectedProfile.age ? `${selectedProfile.age}` : "Age hidden"}
                    {selectedProfile.city ? ` • ${selectedProfile.city}` : ""}
                    {selectedProfile.state ? `, ${selectedProfile.state}` : ""}
                  </p>
                  {selectedProfile.photos.length ? (
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {selectedProfile.photos.slice(0, 6).map((photoUrl, index) => (
                        <img
                          key={`${selectedProfile.partnerId}-${index}`}
                          src={photoUrl}
                          alt={`${selectedProfile.displayName} ${index + 1}`}
                          className="h-24 w-full rounded-lg border border-slate-200 object-cover"
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-500">No profile photos shared yet.</p>
                  )}
                  {selectedProfile.bio ? <p className="mt-2 text-sm text-slate-700">{selectedProfile.bio}</p> : null}
                  <WhyThisMatch bullets={whyThisMatchBullets} title="Why Verami paired you" className="mt-3" />
                  <p className="mt-2 text-xs text-slate-500">
                    Treat this as a conversation starter, not a deterministic score.
                  </p>
                  {selectedJourneyModel ? <MatchJourneyCard model={selectedJourneyModel} className="mt-3" /> : null}
                  {selectedJourneyModel ? (
                    <MatchNextStepCard model={selectedJourneyModel} className="mt-3" showPrimaryAction={false} />
                  ) : null}
                  <SafetyToolsCard
                    className="mt-3"
                    description="Report this profile before chat opens, or ask support for a manual block if you need distance from this person."
                    reportReason={reportReason}
                    reportBusy={reportBusy}
                    reportNotice={reportNotice}
                    onReportReasonChange={setReportReason}
                    onReportProfile={() => void handleReportSelectedProfile()}
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openChat(selectedThread.matchId)}
                      className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Open chat
                    </button>
                    <button
                      type="button"
                      onClick={() => getOpener(selectedThread.matchId)}
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"
                    >
                      Get an opener
                    </button>
                    <Link
                      to={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(selectedThread.matchId)}`}
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
                    >
                      Plan with concierge
                    </Link>
                  </div>
                </>
              ) : null}
              {profileError ? <p className="mt-2 text-sm text-rose-600">{profileError}</p> : null}
            </div>
          </div>
        ) : null}
      </section>

      <div className="rounded-3xl border border-white/70 bg-white/90 p-2 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <ResultsPage key={resultsKey} />
      </div>
    </div>
  );
}
