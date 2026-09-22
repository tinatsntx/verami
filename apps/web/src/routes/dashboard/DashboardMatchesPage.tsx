import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import {
  confirmDashboardMatchPlan,
  fetchDashboardSummary,
  fetchDashboardMatchProfile,
  fetchGodModeStatus,
  logDashboardDateDayViewed,
  logDashboardJourneyExperimentExposure,
  logDashboardNextStepViewed,
  logDashboardOutcomeResolutionViewed,
  logDashboardPlanResponseViewed,
  logDashboardWarmIntroViewed,
  respondToDashboardPlan,
  respondToDashboardWarmIntro,
  seedGodModeDemoMatches,
  signalDashboardMatchDateDay,
  submitDashboardNextStep,
  submitDashboardOutcomeResolution,
  submitDashboardMatchPlanFeedback,
  type DashboardMatchProfile,
  type DashboardMatchPlan,
  type DashboardNextStepIntent,
  type DashboardOutcomeResolutionIntent,
  type DashboardPlanDayOfSignalKind,
  type DashboardPlanResponseIntent,
  type DashboardWarmIntroPacket,
  type DashboardSummary,
  type GodModeSeedDemoMatchesResponse,
  type GodModeStatus,
} from '../../api/dashboard';
import { HttpError } from '../../api/http';
import { readErrorEnvelope } from '../../api/errorEnvelope';
import { submitReport } from '../../api/reports';
import {
  fetchAgentSuggestions,
  sendAgentFeedback,
  type AgentSuggestion,
  type AgentSuggestionType,
} from '../../api/agents';
import { SafetyToolsCard } from '../../components/SafetyToolsCard';
import { ConversationMomentumCard } from '../../components/member/ConversationMomentumCard';
import { DateDayCard } from '../../components/member/DateDayCard';
import { IntroResolutionCard } from '../../components/member/IntroResolutionCard';
import { MemberJourneyCard } from '../../components/member/MemberJourneyCard';
import { MatchJourneyCard } from '../../components/member/MatchJourneyCard';
import { MatchNextStepCard } from '../../components/member/MatchNextStepCard';
import { MatchOutcomeCard } from '../../components/member/MatchOutcomeCard';
import { MatchPlanCard } from '../../components/member/MatchPlanCard';
import { NextStepCard } from '../../components/member/NextStepCard';
import { OutcomeAlignmentCard } from '../../components/member/OutcomeAlignmentCard';
import { OutcomeResolutionCard } from '../../components/member/OutcomeResolutionCard';
import { PlanReadinessCard } from '../../components/member/PlanReadinessCard';
import { PlanResponseCard } from '../../components/member/PlanResponseCard';
import { WarmIntroCard } from '../../components/member/WarmIntroCard';
import { ResultsPage } from '../results/ResultsPage';
import { WhyThisMatch } from '../../components/WhyThisMatch';
import {
  buildConversationMomentumModel,
  buildConversationMomentumWarmIntro,
  conversationMomentumTone,
} from '../../lib/conversationMomentum';
import { buildDateDayModel } from '../../lib/dateDayJourney';
import { buildChemistryRerankWhyThisMatchBullet } from '../../lib/chemistryRerank';
import { buildIntroResolutionConciergePrompt } from '../../lib/introResolution';
import {
  buildJourneyExperimentExposureId,
  buildJourneyExperimentHint,
  getJourneyExperimentContext,
} from '../../lib/journeyExperiments';
import { buildDashboardMemberJourney } from '../../lib/memberJourney';
import { buildMatchJourneyModel } from '../../lib/matchJourney';
import { buildNextStepAlignmentModel } from '../../lib/nextStepAlignment';
import { buildMatchOutcomeModel, buildMatchPlanModel } from '../../lib/planJourney';
import { buildOutcomeAlignmentModel } from '../../lib/outcomeAlignment';
import { buildOutcomeResolutionModel } from '../../lib/outcomeResolution';
import { buildPlanReadinessModel } from '../../lib/planReadiness';
import { buildPlanResponseModel } from '../../lib/planResponse';
import { buildSuggestedNextMessage, buildWhyThisMatchBullets } from '../../lib/suggestions';

type TriageTab = 'new' | 'reply_needed' | 'planning' | 'all';

const STALE_DAYS_THRESHOLD = 4;

function summarizeSeededMatches(response: GodModeSeedDemoMatchesResponse): string {
  if (!response.matches.length) {
    return 'Demo matches seeded.';
  }
  const names = response.matches.map((entry) => entry.partnerName);
  if (names.length === 1) {
    return `Demo match ready with ${names[0]}.`;
  }
  if (names.length === 2) {
    return `Demo matches ready with ${names[0]} and ${names[1]}.`;
  }
  const head = names.slice(0, -1).join(', ');
  const tail = names[names.length - 1];
  return `Demo matches ready with ${head}, and ${tail}.`;
}

function formatRelativeDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return 'recently';
  }
  const diff = Date.now() - parsed.getTime();
  if (diff < 60_000) {
    return 'just now';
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

function threadCanMoveToPlanning(thread: DashboardSummary['messages']['matches'][number]): boolean {
  return (
    thread.status === 'chat_open' &&
    Boolean(thread.lastMessage) &&
    !thread.introWindowClosed &&
    !matchIsStale(thread.lastMessage?.createdAt)
  );
}

function threadNeedsPlanAttention(
  thread: DashboardSummary['messages']['matches'][number],
): boolean {
  const planModel = buildMatchPlanModel({
    partnerName: thread.partnerName,
    matchId: thread.matchId,
    thread: {
      status: thread.status,
      introWindowClosed: thread.introWindowClosed,
      planningEligible: threadCanMoveToPlanning(thread),
    },
    dateStake: thread.dateStake ?? null,
    plan: thread.plan ?? null,
  });
  const planResponseModel = buildPlanResponseModel({
    partnerName: thread.partnerName,
    plan: thread.plan ?? null,
  });

  return (
    Boolean(planResponseModel && planResponseModel.state !== 'conversation_closed') ||
    planModel.state === 'ready_to_confirm_plan' ||
    planModel.state === 'plan_confirmed' ||
    planModel.state === 'stake_pending' ||
    planModel.state === 'stake_confirmed' ||
    planModel.state === 'follow_up_after_plan' ||
    planModel.state === 'feedback_submitted'
  );
}

function momentumChipClasses(
  state: ReturnType<typeof buildConversationMomentumModel>['state'],
): string {
  const tone = conversationMomentumTone(state);
  if (tone === 'emerald') {
    return 'bg-emerald-100 text-emerald-700';
  }
  if (tone === 'amber') {
    return 'bg-amber-100 text-amber-800';
  }
  if (tone === 'rose') {
    return 'bg-rose-100 text-rose-700';
  }
  if (tone === 'slate') {
    return 'bg-slate-200 text-slate-700';
  }
  return 'bg-indigo-100 text-indigo-700';
}

function replaceWarmIntroInSummary(
  summary: DashboardSummary,
  matchId: string,
  warmIntro: DashboardWarmIntroPacket | null,
): DashboardSummary {
  return {
    ...summary,
    messages: {
      ...summary.messages,
      matches: summary.messages.matches.map((thread) =>
        thread.matchId === matchId ? { ...thread, warmIntro } : thread,
      ),
    },
  };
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
  const [activeTab, setActiveTab] = useState<TriageTab>('new');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('UNSAFE_BEHAVIOR');
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planResponseBusy, setPlanResponseBusy] = useState<
    DashboardPlanResponseIntent | 'view' | null
  >(null);
  const [planResponseError, setPlanResponseError] = useState<string | null>(null);
  const [dateDayBusy, setDateDayBusy] = useState<DashboardPlanDayOfSignalKind | 'view' | null>(
    null,
  );
  const [dateDayError, setDateDayError] = useState<string | null>(null);
  const [outcomeResolutionBusy, setOutcomeResolutionBusy] = useState<
    DashboardOutcomeResolutionIntent | 'view' | null
  >(null);
  const [outcomeResolutionError, setOutcomeResolutionError] = useState<string | null>(null);
  const [nextStepBusy, setNextStepBusy] = useState<DashboardNextStepIntent | 'view' | null>(null);
  const [nextStepError, setNextStepError] = useState<string | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [agentSuggestionsByMatch, setAgentSuggestionsByMatch] = useState<
    Record<string, AgentSuggestion[]>
  >({});
  const [agentLoadingMatchId, setAgentLoadingMatchId] = useState<string | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [respondingIntent, setRespondingIntent] = useState<
    'interested' | 'need_help' | 'not_now' | 'pass' | null
  >(null);
  const experimentExposureLogRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    setSeedError(null);
    setSeedNotice(null);
    setSummaryLoading(true);
    setSummaryError(null);
    void Promise.allSettled([fetchGodModeStatus(), fetchDashboardSummary()])
      .then(([godModeResult, summaryResult]) => {
        if (!active) return;
        if (godModeResult.status === 'fulfilled') {
          setGodMode(godModeResult.value);
        } else {
          console.error('god mode status fetch failed', godModeResult.reason);
          setGodMode(null);
        }

        if (summaryResult.status === 'fulfilled') {
          setSummary(summaryResult.value);
        } else {
          console.error('dashboard summary fetch failed', summaryResult.reason);
          setSummaryError('We couldn’t load your matched conversations.');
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
      setSeedNotice(
        `${summarizeSeededMatches(payload)} You can now test messages and Date Stakes.`,
      );
      const nextSummary = await fetchDashboardSummary();
      setSummary(nextSummary);
      setResultsKey((current) => current + 1);
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setSeedError(envelope?.message ?? 'Couldn’t seed demo matches right now.');
      } else {
        setSeedError('Couldn’t seed demo matches right now.');
      }
    } finally {
      setSeedBusy(false);
    }
  };

  const matchedThreads = useMemo(
    () => summary?.messages.matches ?? [],
    [summary?.messages.matches],
  );

  useEffect(() => {
    if (!matchedThreads.length) {
      setSelectedMatchId(null);
      return;
    }

    const requestedMatchId = searchParams.get('matchId');
    if (requestedMatchId && matchedThreads.some((thread) => thread.matchId === requestedMatchId)) {
      setSelectedMatchId(requestedMatchId);
      return;
    }

    setSelectedMatchId((current) =>
      current && matchedThreads.some((thread) => thread.matchId === current)
        ? current
        : matchedThreads[0].matchId,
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

  const selectedProfile = selectedMatchId ? (profileCache[selectedMatchId] ?? null) : null;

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
        console.error('dashboard match profile load failed', error);
        setProfileError('We couldn’t load that match profile right now.');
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

    if (activeTab === 'all') {
      return matchedThreads;
    }
    if (activeTab === 'planning') {
      return matchedThreads.filter((thread) => threadNeedsPlanAttention(thread));
    }
    if (activeTab === 'reply_needed') {
      return matchedThreads.filter((thread) => thread.unread);
    }
    return matchedThreads.filter(
      (thread) => !thread.lastMessage || matchIsStale(thread.lastMessage.createdAt),
    );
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

  useEffect(() => {
    if (!selectedMatchId) {
      return;
    }
    if (filteredThreads.some((thread) => thread.matchId === selectedMatchId)) {
      return;
    }
    if (!matchedThreads.some((thread) => thread.matchId === selectedMatchId)) {
      return;
    }
    setActiveTab('all');
  }, [filteredThreads, matchedThreads, selectedMatchId]);

  const triageCounts = useMemo(
    () => ({
      new: matchedThreads.filter(
        (thread) => !thread.lastMessage || matchIsStale(thread.lastMessage.createdAt),
      ).length,
      reply_needed: matchedThreads.filter((thread) => thread.unread).length,
      planning: matchedThreads.filter((thread) => threadNeedsPlanAttention(thread)).length,
      all: matchedThreads.length,
    }),
    [matchedThreads],
  );

  const selectedThread = useMemo(
    () => filteredThreads.find((thread) => thread.matchId === selectedMatchId) ?? null,
    [filteredThreads, selectedMatchId],
  );

  const whyThisMatchBullets = useMemo(
    () => {
      const baseBullets = buildWhyThisMatchBullets(
        summary?.profile.snapshotSummary,
        selectedProfile?.snapshotSummary,
      );
      const chemistryBullet = buildChemistryRerankWhyThisMatchBullet(
        selectedProfile?.chemistryRerank ?? selectedThread?.chemistryRerank ?? null,
      );
      return chemistryBullet ? [...baseBullets, chemistryBullet] : baseBullets;
    },
    [
      selectedProfile?.chemistryRerank,
      selectedProfile?.snapshotSummary,
      selectedThread?.chemistryRerank,
      summary?.profile.snapshotSummary,
    ],
  );

  const conciergeMode = summary?.agentFlags?.concierge.mode ?? 'off';
  const conciergeDiscoveryEnabled = conciergeMode === 'discovery' || conciergeMode === 'all';
  const selectedAgentSuggestions = selectedThread
    ? agentSuggestionsByMatch[selectedThread.matchId] ?? []
    : [];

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

  const requestAgentSuggestions = async (
    matchId: string,
    types: AgentSuggestionType[] = ['why_match', 'opener'],
  ) => {
    const thread = matchedThreads.find((candidate) => candidate.matchId === matchId);
    if (!thread || agentLoadingMatchId) {
      return;
    }
    setAgentLoadingMatchId(matchId);
    setAgentError(null);
    try {
      const profile = profileCache[matchId];
      const response = await fetchAgentSuggestions({
        surface: 'discovery',
        matchId,
        partnerName: thread.partnerName,
        lastMessage: thread.lastMessage?.text ?? null,
        profile: {
          interests: profile?.snapshotSummary.interests ?? [],
          values: profile?.snapshotSummary.values ?? [],
          chemistryTags: [],
        },
        types,
      });
      if (!response.enabled) {
        setAgentError(null);
        setAgentSuggestionsByMatch((current) => ({ ...current, [matchId]: [] }));
        return;
      }
      setAgentSuggestionsByMatch((current) => ({
        ...current,
        [matchId]: response.suggestions,
      }));
    } catch (error) {
      console.error('agent match suggestion failed', error);
      setAgentError('Vera could not draft suggestions right now.');
    } finally {
      setAgentLoadingMatchId(null);
    }
  };

  const applyAgentSuggestion = (matchId: string, suggestion: AgentSuggestion) => {
    void sendAgentFeedback({
      trackingId: suggestion.trackingId,
      suggestionId: suggestion.id,
      outcome: suggestion.type === 'opener' ? 'accepted' : 'ignored',
    }).catch((error) => {
      console.error('agent suggestion feedback failed', error);
    });
    if (suggestion.type === 'opener' || suggestion.type === 'nudge') {
      navigate(
        `/dashboard/messages?tab=matches&matchId=${encodeURIComponent(matchId)}&prefill=${encodeURIComponent(suggestion.text)}`,
      );
    }
  };

  const selectedThreadEligibleForStake = Boolean(
    selectedThread && threadCanMoveToPlanning(selectedThread),
  );
  const selectedPlan = selectedProfile?.plan ?? selectedThread?.plan ?? null;
  const selectedDateStake = selectedProfile?.dateStake ?? selectedThread?.dateStake ?? null;
  const selectedWarmIntro = selectedProfile?.warmIntro ?? selectedThread?.warmIntro ?? null;
  const selectedExperiments = selectedProfile?.experiments ?? selectedThread?.experiments ?? null;
  const selectedWarmIntroExperiment = getJourneyExperimentContext(
    selectedExperiments,
    'warm_intro_guidance_v1',
  );
  const selectedWarmIntroHint = buildJourneyExperimentHint(selectedWarmIntroExperiment);
  const selectedConversationExperiment = getJourneyExperimentContext(
    selectedExperiments,
    'conversation_reengagement_v1',
  );
  const selectedConversationHint = buildJourneyExperimentHint(selectedConversationExperiment);
  const selectedProposalExperiment = getJourneyExperimentContext(
    selectedExperiments,
    'proposal_assist_v1',
  );
  const selectedProposalHint = buildJourneyExperimentHint(selectedProposalExperiment);
  const selectedWarmIntroConciergePrompt =
    selectedWarmIntro && selectedThread
      ? buildIntroResolutionConciergePrompt(selectedWarmIntro, {
          partnerName: selectedThread.partnerName,
        })
      : null;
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
            dateStake: selectedDateStake,
          })
        : null,
    [
      selectedDateStake,
      selectedThread,
      selectedThreadEligibleForStake,
      summary?.membership,
      summary?.verification,
    ],
  );
  const selectedPlanModel = useMemo(
    () =>
      selectedThread
        ? buildMatchPlanModel({
            partnerName: selectedThread.partnerName,
            matchId: selectedThread.matchId,
            thread: {
              status: selectedThread.status,
              introWindowClosed: selectedThread.introWindowClosed,
              planningEligible: selectedThreadEligibleForStake,
              lastActivityAt: selectedThread.lastMessage?.createdAt ?? selectedThread.createdAt,
            },
            dateStake: selectedDateStake,
            plan: selectedPlan,
          })
        : null,
    [selectedDateStake, selectedPlan, selectedThread, selectedThreadEligibleForStake],
  );
  const selectedPlanResponseModel = useMemo(
    () =>
      selectedThread
        ? buildPlanResponseModel({
            partnerName: selectedThread.partnerName,
            plan: selectedPlan,
          })
        : null,
    [selectedPlan, selectedThread],
  );
  const selectedDateDayModel = useMemo(
    () =>
      selectedThread
        ? buildDateDayModel({
            partnerName: selectedThread.partnerName,
            plan: selectedPlan,
          })
        : null,
    [selectedPlan, selectedThread],
  );
  const selectedOutcomeResolutionModel = useMemo(
    () =>
      selectedThread
        ? buildOutcomeResolutionModel({
            partnerName: selectedThread.partnerName,
            plan: selectedPlan,
          })
        : null,
    [selectedPlan, selectedThread],
  );
  const selectedOutcomeAlignmentModel = useMemo(
    () =>
      selectedThread
        ? buildOutcomeAlignmentModel({
            partnerName: selectedThread.partnerName,
            plan: selectedPlan,
          })
        : null,
    [selectedPlan, selectedThread],
  );
  const selectedNextStepModel = useMemo(
    () =>
      selectedThread
        ? buildNextStepAlignmentModel({
            partnerName: selectedThread.partnerName,
            matchId: selectedThread.matchId,
            plan: selectedPlan,
          })
        : null,
    [selectedPlan, selectedThread],
  );
  const selectedOutcomeModel = useMemo(
    () =>
      selectedThread
        ? buildMatchOutcomeModel({
            partnerName: selectedThread.partnerName,
            matchId: selectedThread.matchId,
            thread: {
              status: selectedThread.status,
              introWindowClosed: selectedThread.introWindowClosed,
              planningEligible: selectedThreadEligibleForStake,
              lastActivityAt: selectedThread.lastMessage?.createdAt ?? selectedThread.createdAt,
            },
            dateStake: selectedDateStake,
            plan: selectedPlan,
          })
        : null,
    [selectedDateStake, selectedPlan, selectedThread, selectedThreadEligibleForStake],
  );
  const selectedMomentumModel = useMemo(
    () =>
      selectedThread
        ? buildConversationMomentumModel({
            partnerName: selectedThread.partnerName,
            matchId: selectedThread.matchId,
            conversation: {
              status: selectedThread.status,
              createdAt: selectedThread.createdAt,
              chatOpenedAt: selectedThread.chatOpenedAt ?? null,
              introWindowClosed: selectedThread.introWindowClosed,
              unread: selectedThread.unread,
              lastMessageAt: selectedThread.lastMessage?.createdAt ?? null,
              lastMessageIsYou: selectedThread.lastMessage?.isYou ?? null,
              messageCount: selectedThread.messageCount ?? null,
              viewerMessageCount: selectedThread.viewerMessageCount ?? null,
              otherMemberMessageCount: selectedThread.otherMemberMessageCount ?? null,
            },
            warmIntro: buildConversationMomentumWarmIntro(selectedWarmIntro),
            plan: selectedPlan,
            dateStake: selectedDateStake,
            paths: {
              messages: null,
            },
          })
        : null,
    [selectedDateStake, selectedPlan, selectedThread, selectedWarmIntro],
  );
  const selectedPlanReadinessModel = useMemo(
    () =>
      selectedThread
        ? buildPlanReadinessModel({
            partnerName: selectedThread.partnerName,
            matchId: selectedThread.matchId,
            conversation: {
              status: selectedThread.status,
              createdAt: selectedThread.createdAt,
              chatOpenedAt: selectedThread.chatOpenedAt ?? null,
              introWindowClosed: selectedThread.introWindowClosed,
              unread: selectedThread.unread,
              lastMessageAt: selectedThread.lastMessage?.createdAt ?? null,
              lastMessageIsYou: selectedThread.lastMessage?.isYou ?? null,
              messageCount: selectedThread.messageCount ?? null,
              viewerMessageCount: selectedThread.viewerMessageCount ?? null,
              otherMemberMessageCount: selectedThread.otherMemberMessageCount ?? null,
            },
            warmIntro: buildConversationMomentumWarmIntro(selectedWarmIntro),
            plan: selectedPlan,
            dateStake: selectedDateStake,
            paths: {
              messages: null,
            },
          })
        : null,
    [selectedDateStake, selectedPlan, selectedThread, selectedWarmIntro],
  );
  const shouldShowSelectedPlanReadiness = Boolean(
    selectedPlanReadinessModel &&
      selectedPlanReadinessModel.state !== 'conversation_closed' &&
      selectedPlanReadinessModel.state !== 'plan_already_exists',
  );

  useEffect(() => {
    if (!selectedThread || !selectedWarmIntro || !selectedWarmIntroExperiment) {
      return;
    }
    const exposureId = buildJourneyExperimentExposureId({
      matchId: selectedThread.matchId,
      key: selectedWarmIntroExperiment.key,
      surface: 'dashboard_matches_warm_intro',
    });
    if (experimentExposureLogRef.current.has(exposureId)) {
      return;
    }
    experimentExposureLogRef.current.add(exposureId);
    void logDashboardJourneyExperimentExposure(selectedThread.matchId, {
      key: selectedWarmIntroExperiment.key,
      surface: 'dashboard_matches_warm_intro',
    }).catch(() => {
      experimentExposureLogRef.current.delete(exposureId);
    });
  }, [selectedThread, selectedWarmIntro, selectedWarmIntroExperiment]);

  useEffect(() => {
    if (!selectedThread || !selectedMomentumModel || !selectedConversationExperiment) {
      return;
    }
    const exposureId = buildJourneyExperimentExposureId({
      matchId: selectedThread.matchId,
      key: selectedConversationExperiment.key,
      surface: 'dashboard_matches_conversation_momentum',
    });
    if (experimentExposureLogRef.current.has(exposureId)) {
      return;
    }
    experimentExposureLogRef.current.add(exposureId);
    void logDashboardJourneyExperimentExposure(selectedThread.matchId, {
      key: selectedConversationExperiment.key,
      surface: 'dashboard_matches_conversation_momentum',
    }).catch(() => {
      experimentExposureLogRef.current.delete(exposureId);
    });
  }, [selectedConversationExperiment, selectedMomentumModel, selectedThread]);

  useEffect(() => {
    if (!selectedThread || !shouldShowSelectedPlanReadiness || !selectedProposalExperiment) {
      return;
    }
    const exposureId = buildJourneyExperimentExposureId({
      matchId: selectedThread.matchId,
      key: selectedProposalExperiment.key,
      surface: 'dashboard_matches_plan_readiness',
    });
    if (experimentExposureLogRef.current.has(exposureId)) {
      return;
    }
    experimentExposureLogRef.current.add(exposureId);
    void logDashboardJourneyExperimentExposure(selectedThread.matchId, {
      key: selectedProposalExperiment.key,
      surface: 'dashboard_matches_plan_readiness',
    }).catch(() => {
      experimentExposureLogRef.current.delete(exposureId);
    });
  }, [selectedProposalExperiment, selectedThread, shouldShowSelectedPlanReadiness]);

  const selectedThreadHasPlanLoop = Boolean(
    selectedPlanModel &&
      selectedPlanModel.state !== 'no_plan_yet' &&
      selectedPlanModel.state !== 'conversation_closed',
  );
  const memberJourney = useMemo(
    () =>
      summary
        ? buildDashboardMemberJourney(summary, selectedThreadHasPlanLoop ? 'plans' : 'matches')
        : null,
    [selectedThreadHasPlanLoop, summary],
  );

  useEffect(() => {
    setReportNotice(null);
  }, [selectedMatchId]);

  useEffect(() => {
    setPlanError(null);
    setPlanResponseError(null);
    setDateDayError(null);
    setFeedbackError(null);
  }, [selectedMatchId]);

  const mergePlanIntoState = (matchId: string, plan: DashboardMatchPlan) => {
    setSummary((current) => {
      if (!current) {
        return current;
      }
      return {
        ...current,
        messages: {
          ...current.messages,
          matches: current.messages.matches.map((thread) =>
            thread.matchId === matchId
              ? {
                  ...thread,
                  plan,
                }
              : thread,
          ),
        },
      };
    });
    setProfileCache((current) => {
      const cached = current[matchId];
      if (!cached) {
        return current;
      }
      return {
        ...current,
        [matchId]: {
          ...cached,
          plan,
        },
      };
    });
  };

  const handleReportSelectedProfile = async () => {
    if (reportBusy || !selectedThread) {
      return;
    }
    setReportBusy(true);
    setReportNotice(null);
    try {
      const response = await submitReport({
        targetType: 'profile',
        targetId: selectedProfile?.partnerId ?? selectedThread.partnerId ?? selectedThread.matchId,
        reason: reportReason,
      });
      setReportNotice(
        response.reference
          ? `Report received. Reference: ${response.reference}.`
          : 'Report received.',
      );
    } catch (error) {
      console.error('dashboard matches report failed', error);
      setReportNotice('Could not submit report.');
    } finally {
      setReportBusy(false);
    }
  };

  const handleWarmIntroViewed = async (matchId: string) => {
    try {
      const response = await logDashboardWarmIntroViewed(matchId);
      setSummary((current) =>
        current ? replaceWarmIntroInSummary(current, matchId, response.warmIntro ?? null) : current,
      );
      setProfileCache((current) =>
        current[matchId]
          ? {
              ...current,
              [matchId]: {
                ...current[matchId],
                warmIntro: response.warmIntro ?? null,
              },
            }
          : current,
      );
    } catch (error) {
      console.error('dashboard warm intro viewed log failed', error);
    }
  };

  const handleWarmIntroResponse = async (
    matchId: string,
    partnerName: string,
    intent: 'interested' | 'need_help' | 'not_now' | 'pass',
  ) => {
    setRespondingIntent(intent);
    try {
      const response = await respondToDashboardWarmIntro(matchId, intent);
      setSummary((current) =>
        current ? replaceWarmIntroInSummary(current, matchId, response.warmIntro ?? null) : current,
      );
      setProfileCache((current) =>
        current[matchId]
          ? {
              ...current,
              [matchId]: {
                ...current[matchId],
                warmIntro: response.warmIntro ?? null,
              },
            }
          : current,
      );

      if (intent === 'interested') {
        navigate(`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(matchId)}`);
        return;
      }
      if (intent === 'need_help') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=comms&conciergePrefill=${encodeURIComponent(
            `Help me open with ${partnerName}. Keep it low-pressure, honest, and grounded in the warm intro guidance.`,
          )}`,
        );
      }
    } catch (error) {
      console.error('dashboard warm intro response failed', error);
    } finally {
      setRespondingIntent(null);
    }
  };

  const handlePlanQuickStart = (
    prompt: string,
    mode: 'coach' | 'comms' | 'planner' | 'profile',
  ) => {
    if (!selectedThread) {
      return;
    }
    navigate(
      `/dashboard/messages?tab=matches&matchId=${encodeURIComponent(selectedThread.matchId)}&conciergeMode=${encodeURIComponent(mode)}&conciergePrefill=${encodeURIComponent(prompt)}`,
    );
  };

  const handleConfirmPlan = async (payload: {
    activity: string;
    venue: string;
    startsAt: string;
  }) => {
    if (!selectedThread || planBusy) {
      return;
    }
    setPlanBusy(true);
    setPlanError(null);
    try {
      const response = await confirmDashboardMatchPlan(selectedThread.matchId, payload);
      mergePlanIntoState(selectedThread.matchId, response.plan);
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setPlanError(envelope?.message ?? 'We couldn’t save that plan right now.');
      } else {
        setPlanError('We couldn’t save that plan right now.');
      }
    } finally {
      setPlanBusy(false);
    }
  };

  const handleSubmitPlanFeedback = async (payload: {
    followUpInterest: 'yes' | 'maybe' | 'no';
    connection: number;
    logistics: number;
    feltSafe: number;
    notes?: string | null;
  }) => {
    if (!selectedThread || feedbackBusy) {
      return;
    }
    setFeedbackBusy(true);
    setFeedbackError(null);
    try {
      const response = await submitDashboardMatchPlanFeedback(selectedThread.matchId, payload);
      mergePlanIntoState(selectedThread.matchId, response.plan);
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setFeedbackError(envelope?.message ?? 'We couldn’t save that check-in right now.');
      } else {
        setFeedbackError('We couldn’t save that check-in right now.');
      }
    } finally {
      setFeedbackBusy(false);
    }
  };

  const handlePlanResponseViewed = async () => {
    if (!selectedThread || planResponseBusy) {
      return;
    }
    setPlanResponseBusy('view');
    setPlanResponseError(null);
    try {
      const response = await logDashboardPlanResponseViewed(selectedThread.matchId);
      if (response.plan) {
        mergePlanIntoState(selectedThread.matchId, response.plan);
      }
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setPlanResponseError(envelope?.message ?? 'We couldn’t save that plan review right now.');
      } else {
        setPlanResponseError('We couldn’t save that plan review right now.');
      }
    } finally {
      setPlanResponseBusy(null);
    }
  };

  const handlePlanResponse = async (intent: DashboardPlanResponseIntent) => {
    if (!selectedThread || planResponseBusy) {
      return;
    }
    setPlanResponseBusy(intent);
    setPlanResponseError(null);
    try {
      const response = await respondToDashboardPlan(selectedThread.matchId, intent);
      if (response.plan) {
        mergePlanIntoState(selectedThread.matchId, response.plan);
      }
      if (intent === 'ask_concierge_for_help') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=comms&conciergePrefill=${encodeURIComponent(
            `Help me respond to the current plan with ${selectedThread.partnerName}. I want a calm, honest next step that leaves room for a different time or more chat first.`,
          )}`,
        );
      }
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setPlanResponseError(envelope?.message ?? 'We couldn’t save that plan response right now.');
      } else {
        setPlanResponseError('We couldn’t save that plan response right now.');
      }
    } finally {
      setPlanResponseBusy(null);
    }
  };

  const handleDateDayViewed = async () => {
    if (!selectedThread || dateDayBusy) {
      return;
    }
    setDateDayBusy('view');
    setDateDayError(null);
    try {
      const response = await logDashboardDateDayViewed(selectedThread.matchId);
      if (response.plan) {
        mergePlanIntoState(selectedThread.matchId, response.plan);
      }
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setDateDayError(envelope?.message ?? 'We couldn’t save that same-day check-in right now.');
      } else {
        setDateDayError('We couldn’t save that same-day check-in right now.');
      }
    } finally {
      setDateDayBusy(null);
    }
  };

  const handleDateDaySignal = async (kind: DashboardPlanDayOfSignalKind) => {
    if (!selectedThread || dateDayBusy) {
      return;
    }
    setDateDayBusy(kind);
    setDateDayError(null);
    try {
      const response = await signalDashboardMatchDateDay(selectedThread.matchId, kind);
      if (response.plan) {
        mergePlanIntoState(selectedThread.matchId, response.plan);
      }
      if (kind === 'help_me') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=planner&conciergePrefill=${encodeURIComponent(
            `Help me navigate a same-day blocker with ${selectedThread.partnerName}. Keep it calm, practical, and grounded in the current plan details.`,
          )}`,
        );
      }
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setDateDayError(envelope?.message ?? 'We couldn’t save that same-day signal right now.');
      } else {
        setDateDayError('We couldn’t save that same-day signal right now.');
      }
    } finally {
      setDateDayBusy(null);
    }
  };

  const handleOutcomeResolutionViewed = async () => {
    if (!selectedThread || outcomeResolutionBusy) {
      return;
    }
    setOutcomeResolutionBusy('view');
    setOutcomeResolutionError(null);
    try {
      const response = await logDashboardOutcomeResolutionViewed(selectedThread.matchId);
      if (response.plan) {
        mergePlanIntoState(selectedThread.matchId, response.plan);
      }
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setOutcomeResolutionError(
          envelope?.message ?? 'We couldn’t save that outcome review right now.',
        );
      } else {
        setOutcomeResolutionError('We couldn’t save that outcome review right now.');
      }
    } finally {
      setOutcomeResolutionBusy(null);
    }
  };

  const handleOutcomeResolution = async (intent: DashboardOutcomeResolutionIntent) => {
    if (!selectedThread || outcomeResolutionBusy) {
      return;
    }
    setOutcomeResolutionBusy(intent);
    setOutcomeResolutionError(null);
    try {
      const response = await submitDashboardOutcomeResolution(selectedThread.matchId, intent);
      if (response.plan) {
        mergePlanIntoState(selectedThread.matchId, response.plan);
      }
      if (intent === 'happened_and_interested') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=comms&conciergePrefill=${encodeURIComponent(
            `Help me send a low-pressure second-date follow-up to ${selectedThread.partnerName}. Keep it grounded in the fact that the first plan already happened and do not assume they feel exactly the same.`,
          )}`,
        );
      } else if (
        intent === 'happened_not_continuing' ||
        intent === 'did_not_happen_not_continuing'
      ) {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=comms&conciergePrefill=${encodeURIComponent(
            `Help me write a short, respectful close note to ${selectedThread.partnerName}. Keep it calm, honest, and not accidentally reopen the thread.`,
          )}`,
        );
      } else if (intent === 'did_not_happen_need_recovery' || intent === 'need_concierge_help') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=coach&conciergePrefill=${encodeURIComponent(
            `Help me sort out what happened with ${selectedThread.partnerName}. The plan did not land cleanly, and I want the calmest next step for recovery or closure.`,
          )}`,
        );
      } else if (intent === 'felt_unsafe') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=coach&conciergePrefill=${encodeURIComponent(
            `I felt unsafe after my interaction with ${selectedThread.partnerName}. Help me think through a support-first next step without pressuring me to continue the thread.`,
          )}`,
        );
      }
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setOutcomeResolutionError(
          envelope?.message ?? 'We couldn’t save that outcome check-in right now.',
        );
      } else {
        setOutcomeResolutionError('We couldn’t save that outcome check-in right now.');
      }
    } finally {
      setOutcomeResolutionBusy(null);
    }
  };

  const handleNextStepViewed = async () => {
    if (!selectedThread || nextStepBusy) {
      return;
    }
    setNextStepBusy('view');
    setNextStepError(null);
    try {
      const response = await logDashboardNextStepViewed(selectedThread.matchId);
      if (response.plan) {
        mergePlanIntoState(selectedThread.matchId, response.plan);
      }
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setNextStepError(envelope?.message ?? 'We couldn’t save that next-step review right now.');
      } else {
        setNextStepError('We couldn’t save that next-step review right now.');
      }
    } finally {
      setNextStepBusy(null);
    }
  };

  const handleNextStep = async (intent: DashboardNextStepIntent) => {
    if (!selectedThread || nextStepBusy) {
      return;
    }
    setNextStepBusy(intent);
    setNextStepError(null);
    try {
      const response = await submitDashboardNextStep(selectedThread.matchId, intent);
      if (response.plan) {
        mergePlanIntoState(selectedThread.matchId, response.plan);
      }
      if (intent === 'help_me_plan_second_date') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=comms&conciergePrefill=${encodeURIComponent(
            `Help me draft one low-pressure second-date follow-up to ${selectedThread.partnerName}. Keep it grounded in our first date and make the invite easy to answer without assuming certainty.`,
          )}`,
        );
      } else if (intent === 'i_want_more_chat_first' || intent === 'not_ready_yet') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=comms&conciergePrefill=${encodeURIComponent(
            `Help me write one low-pressure follow-up to ${selectedThread.partnerName} that keeps things light after our first date instead of forcing clarity too quickly.`,
          )}`,
        );
      } else if (intent === 'help_me_close_kindly') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=comms&conciergePrefill=${encodeURIComponent(
            `Help me write a short, respectful close note to ${selectedThread.partnerName} after our first date. Keep it clear, calm, and do not accidentally reopen the thread.`,
          )}`,
        );
      } else if (intent === 'i_need_concierge_help') {
        navigate(
          `/dashboard/messages?tab=concierge&conciergeMode=coach&conciergePrefill=${encodeURIComponent(
            `Help me choose the calmest next step with ${selectedThread.partnerName} after our first date. Keep it private, low-pressure, and grounded in what already happened.`,
          )}`,
        );
      }
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        setNextStepError(envelope?.message ?? 'We couldn’t save that next-step choice right now.');
      } else {
        setNextStepError('We couldn’t save that next-step choice right now.');
      }
    } finally {
      setNextStepBusy(null);
    }
  };

  return (
    <div className="spark-matches space-y-4">
      <section className="spark-member-hero rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Matches</h1>
            <p className="text-sm text-slate-600">
              Curated drops, explainable fit notes, and clear safety exits so you can focus on real
              conversations.
            </p>
          </div>
          {canSeed ? (
            <button
              type="button"
              onClick={() => void handleSeedDemoMatches()}
              disabled={seedBusy}
              className="rounded-xl bg-[var(--verami-color-primary)] px-3 py-2 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {seedBusy ? 'Seeding…' : 'Seed demo matches'}
            </button>
          ) : null}
        </div>
        {seedNotice ? (
          <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            {seedNotice}
          </p>
        ) : null}
        {seedError ? (
          <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {seedError}
          </p>
        ) : null}
      </section>

      {memberJourney ? (
        <details className="spark-next-details">
          <summary>Your journey, at a glance</summary>
          <div className="mt-4"><MemberJourneyCard model={memberJourney} compact /></div>
        </details>
      ) : null}

      <section className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Your introductions</h2>
          <Link
            to="/dashboard/messages?tab=matches"
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Open messages
          </Link>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {(
            [
              ['new', 'New'],
              ['reply_needed', 'Reply needed'],
              ['planning', 'Planning'],
              ['all', 'All'],
            ] as Array<[TriageTab, string]>
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={[
                'rounded-full px-3 py-1.5 text-xs font-semibold transition',
                activeTab === tab
                  ? 'bg-[var(--verami-color-primary)] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
              ].join(' ')}
            >
              {label} ({triageCounts[tab]})
            </button>
          ))}
        </div>

        {summaryLoading ? (
          <p className="mt-3 text-sm text-slate-600">Loading matched conversations…</p>
        ) : null}
        {summaryError ? <p className="mt-3 text-sm text-rose-600">{summaryError}</p> : null}
        {!summaryLoading && !summaryError && filteredThreads.length === 0 ? (
          <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-4 text-sm text-slate-700">
            We’re searching for people who match your intent + dealbreakers. Add photos and prompts
            to improve match quality.
          </p>
        ) : null}

        {filteredThreads.length > 0 ? (
          <div className="spark-intro-columns mt-3 grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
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
                  dateStake: thread.dateStake ?? profile?.dateStake ?? null,
                });
                const threadPlanModel = buildMatchPlanModel({
                  partnerName: thread.partnerName,
                  matchId: thread.matchId,
                  thread: {
                    status: thread.status,
                    introWindowClosed: thread.introWindowClosed,
                    planningEligible: threadCanMoveToPlanning(thread),
                  },
                  dateStake: thread.dateStake ?? profile?.dateStake ?? null,
                  plan: thread.plan ?? profile?.plan ?? null,
                });
                const threadPlanResponseModel = buildPlanResponseModel({
                  partnerName: thread.partnerName,
                  plan: thread.plan ?? profile?.plan ?? null,
                });
                const threadMomentum = buildConversationMomentumModel({
                  partnerName: thread.partnerName,
                  matchId: thread.matchId,
                  conversation: {
                    status: thread.status,
                    createdAt: thread.createdAt,
                    chatOpenedAt: thread.chatOpenedAt ?? null,
                    introWindowClosed: thread.introWindowClosed,
                    unread: thread.unread,
                    lastMessageAt: thread.lastMessage?.createdAt ?? null,
                    lastMessageIsYou: thread.lastMessage?.isYou ?? null,
                    messageCount: thread.messageCount ?? null,
                    viewerMessageCount: thread.viewerMessageCount ?? null,
                    otherMemberMessageCount: thread.otherMemberMessageCount ?? null,
                  },
                  warmIntro: buildConversationMomentumWarmIntro(thread.warmIntro),
                  plan: thread.plan ?? profile?.plan ?? null,
                  dateStake: thread.dateStake ?? profile?.dateStake ?? null,
                  paths: {
                    messages: null,
                  },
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
                      next.set('matchId', thread.matchId);
                      setSearchParams(next, { replace: true });
                    }}
                    className={[
                      'w-full rounded-xl border p-3 text-left transition',
                      selectedMatchId === thread.matchId
                        ? 'border-[var(--verami-color-primary)] bg-indigo-50/50 shadow-sm'
                        : 'border-slate-200 bg-slate-50 hover:border-slate-300',
                    ].join(' ')}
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
                    <p className="mt-1 text-sm text-slate-700">
                      {thread.lastMessage?.text ?? 'No messages yet.'}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {threadJourney.primaryLabel}
                      </span>
                      <span
                        className={[
                          'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                          momentumChipClasses(threadMomentum.state),
                        ].join(' ')}
                      >
                        {threadMomentum.label}
                      </span>
                      {threadPlanModel.state !== 'no_plan_yet' &&
                      threadPlanModel.state !== 'conversation_closed' ? (
                        <span className="rounded-full bg-cyan-100 px-2 py-0.5 text-[11px] font-semibold text-cyan-800">
                          {threadPlanModel.label}
                        </span>
                      ) : null}
                      {threadPlanResponseModel &&
                      threadPlanResponseModel.state !== 'conversation_closed' ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                          {threadPlanResponseModel.label}
                        </span>
                      ) : null}
                      {threadJourney.flags.includes('stake_available') ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Date Stakes available
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-2 text-xs text-slate-600">{threadMomentum.summary}</p>
                    <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Suggested next message
                    </p>
                    <p className="text-xs text-slate-700">{suggested}</p>
                  </button>
                );
              })}
            </div>

            <div className="spark-intro-detail rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  {selectedProfile ? `${selectedProfile.displayName}` : 'Match detail'}
                </h3>
              </div>

              {!selectedThread ? (
                <p className="mt-2 text-sm text-slate-600">Select a match to see details.</p>
              ) : profileLoading && !selectedProfile ? (
                <p className="mt-2 text-sm text-slate-600">Loading profile…</p>
              ) : selectedProfile ? (
                <>
                  <p className="mt-2 text-sm text-slate-700">
                    {selectedProfile.age ? `${selectedProfile.age}` : 'Age hidden'}
                    {selectedProfile.city ? ` • ${selectedProfile.city}` : ''}
                    {selectedProfile.state ? `, ${selectedProfile.state}` : ''}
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
                  {selectedProfile.bio ? (
                    <p className="mt-2 text-sm text-slate-700">{selectedProfile.bio}</p>
                  ) : null}
                  {selectedWarmIntro && selectedThread ? (
                    <>
                      <IntroResolutionCard
                        packet={selectedWarmIntro}
                        partnerName={selectedThread.partnerName}
                        className="mt-3"
                        messagesHref={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                          selectedThread.matchId,
                        )}`}
                        conciergeHref={
                          selectedWarmIntroConciergePrompt
                            ? `/dashboard/messages?tab=concierge&conciergeMode=${encodeURIComponent(
                                selectedWarmIntroConciergePrompt.mode,
                              )}&conciergePrefill=${encodeURIComponent(
                                selectedWarmIntroConciergePrompt.prompt,
                              )}`
                            : null
                        }
                        reportBlockHref={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                          selectedThread.matchId,
                        )}`}
                      />
                      <WarmIntroCard
                        packet={selectedWarmIntro}
                        partnerName={selectedThread.partnerName}
                        experimentHint={selectedWarmIntroHint}
                        className="spark-intro-card mt-3"
                        onViewed={() => handleWarmIntroViewed(selectedThread.matchId)}
                        onRespond={(intent) =>
                          handleWarmIntroResponse(
                            selectedThread.matchId,
                            selectedThread.partnerName,
                            intent,
                          )
                        }
                        respondingIntent={respondingIntent}
                        reportBlockHref={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                          selectedThread.matchId,
                        )}`}
                      />
                    </>
                  ) : null}
                  <WhyThisMatch
                    bullets={whyThisMatchBullets}
                    title="Why Verami paired you"
                    className="mt-3"
                  />
                  <p className="mt-2 text-xs text-slate-500">
                    Treat this as a conversation starter, not a deterministic score.
                  </p>
                  {conciergeDiscoveryEnabled ? (
                    <div className="mt-3 border-t border-slate-200 pt-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void requestAgentSuggestions(selectedThread.matchId, ['why_match'])}
                          disabled={agentLoadingMatchId === selectedThread.matchId}
                          className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-wait disabled:opacity-60"
                        >
                          Why this match
                        </button>
                        <button
                          type="button"
                          onClick={() => void requestAgentSuggestions(selectedThread.matchId, ['opener'])}
                          disabled={agentLoadingMatchId === selectedThread.matchId}
                          className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-wait disabled:opacity-60"
                        >
                          Suggest opener
                        </button>
                      </div>
                      {agentError ? (
                        <p className="mt-2 text-xs text-rose-600">{agentError}</p>
                      ) : null}
                      {selectedAgentSuggestions.length ? (
                        <div className="mt-3 space-y-3">
                          {selectedAgentSuggestions.map((suggestion) => (
                            <div key={suggestion.id} className="border-l-2 border-slate-200 pl-3">
                              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                {suggestion.type === 'why_match' ? 'Why this match' : 'Draft preview'}
                              </p>
                              <p className="mt-1 text-sm text-slate-700">{suggestion.text}</p>
                              {suggestion.rationales.length ? (
                                <ul className="mt-2 space-y-1 text-xs text-slate-500">
                                  {suggestion.rationales.slice(0, 3).map((rationale) => (
                                    <li key={rationale}>{rationale}</li>
                                  ))}
                                </ul>
                              ) : null}
                              {suggestion.type === 'opener' || suggestion.type === 'nudge' ? (
                                <button
                                  type="button"
                                  onClick={() => applyAgentSuggestion(selectedThread.matchId, suggestion)}
                                  className="mt-2 rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white"
                                >
                                  Use draft
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {selectedJourneyModel ? (
                    <MatchJourneyCard model={selectedJourneyModel} className="mt-3" />
                  ) : null}
                  {selectedJourneyModel ? (
                    <MatchNextStepCard
                      model={selectedJourneyModel}
                      className="mt-3"
                      showPrimaryAction={false}
                    />
                  ) : null}
                  {selectedMomentumModel ? (
                    <ConversationMomentumCard
                      model={selectedMomentumModel}
                      experimentHint={selectedConversationHint}
                      className="mt-3"
                      onQuickStart={(quickStart) =>
                        handlePlanQuickStart(quickStart.prompt, quickStart.mode)
                      }
                      quickStartDisabled={planBusy || feedbackBusy}
                      showPrimaryAction={false}
                    />
                  ) : null}
                  {selectedPlanReadinessModel && shouldShowSelectedPlanReadiness ? (
                    <PlanReadinessCard
                      model={selectedPlanReadinessModel}
                      experimentHint={selectedProposalHint}
                      className="mt-3"
                      onQuickStart={(quickStart) =>
                        handlePlanQuickStart(quickStart.prompt, quickStart.mode)
                      }
                      quickStartDisabled={planBusy || feedbackBusy}
                      showPrimaryAction={false}
                    />
                  ) : null}
                  {selectedPlanModel ? (
                    <MatchPlanCard
                      model={selectedPlanModel}
                      className="mt-3"
                      onQuickStart={(quickStart) =>
                        handlePlanQuickStart(quickStart.prompt, quickStart.mode)
                      }
                      quickStartDisabled={planBusy || feedbackBusy}
                      onConfirmPlan={handleConfirmPlan}
                      confirmBusy={planBusy}
                      confirmError={planError}
                      onSubmitFeedback={handleSubmitPlanFeedback}
                      feedbackBusy={feedbackBusy}
                      feedbackError={feedbackError}
                    />
                  ) : null}
                  {selectedPlanResponseModel ? (
                    <PlanResponseCard
                      model={selectedPlanResponseModel}
                      className="mt-3"
                      busyState={planResponseBusy}
                      error={planResponseError}
                      onViewed={() => handlePlanResponseViewed()}
                      onRespond={(intent) => handlePlanResponse(intent)}
                    />
                  ) : null}
                  {selectedDateDayModel ? (
                    <DateDayCard
                      model={selectedDateDayModel}
                      className="mt-3"
                      title={`${selectedThread.partnerName} date-day loop`}
                      busyState={dateDayBusy}
                      error={dateDayError}
                      onViewed={() => handleDateDayViewed()}
                      onSignal={(kind) => handleDateDaySignal(kind)}
                    />
                  ) : null}
                  {selectedOutcomeResolutionModel ? (
                    <OutcomeResolutionCard
                      model={selectedOutcomeResolutionModel}
                      className="mt-3"
                      title={`${selectedThread.partnerName} outcome resolution`}
                      busyState={outcomeResolutionBusy}
                      error={outcomeResolutionError}
                      onViewed={() => handleOutcomeResolutionViewed()}
                      onRespond={(intent) => handleOutcomeResolution(intent)}
                    />
                  ) : null}
                  {selectedOutcomeAlignmentModel ? (
                    <OutcomeAlignmentCard
                      model={selectedOutcomeAlignmentModel}
                      className="mt-3"
                      title={`${selectedThread.partnerName} mutual next step`}
                    />
                  ) : null}
                  {selectedNextStepModel ? (
                    <NextStepCard
                      model={selectedNextStepModel}
                      className="mt-3"
                      title={`${selectedThread.partnerName} next-step guidance`}
                      busyState={nextStepBusy}
                      error={nextStepError}
                      onViewed={() => handleNextStepViewed()}
                      onRespond={(intent) => handleNextStep(intent)}
                      reportBlockHref={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                        selectedThread.matchId,
                      )}`}
                    />
                  ) : null}
                  {selectedOutcomeModel ? (
                    <MatchOutcomeCard
                      model={selectedOutcomeModel}
                      className="mt-3"
                      onQuickStart={(quickStart) =>
                        handlePlanQuickStart(quickStart.prompt, quickStart.mode)
                      }
                      quickStartDisabled={feedbackBusy}
                      showPrimaryAction={false}
                    />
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
