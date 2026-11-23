import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { HttpError } from '../../api/http';
import { readErrorEnvelope } from '../../api/errorEnvelope';
import { submitReport } from '../../api/reports';
import {
  fetchMatchChatMessages,
  sendMatchChatMessage,
  type MatchChatMessage,
  type MatchChatState,
} from '../../api/matches';
import {
  evaluateSentinelRisk,
  fetchAgentSuggestions,
  recordRiskInterstitial,
  sendAgentFeedback,
  type AgentSuggestion,
} from '../../api/agents';
import {
  confirmDashboardMatchPlan,
  fetchConciergeThread,
  fetchDashboardMatchProfile,
  fetchDashboardSummary,
  logDashboardDateDayViewed,
  logDashboardJourneyExperimentExposure,
  logDashboardNextStepViewed,
  logDashboardOutcomeResolutionViewed,
  logDashboardPlanResponseViewed,
  logDashboardWarmIntroViewed,
  respondToDashboardPlan,
  respondToDashboardWarmIntro,
  sendConciergeMessage,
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
} from '../../api/dashboard';
import { SafetyToolsCard } from '../../components/SafetyToolsCard';
import { ConvoStarters } from '../../components/ConvoStarters';
import { DraftWithVerami } from '../../components/DraftWithVerami';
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
import { Composer } from '../../components/messages/Composer';
import { ConversationLayout } from '../../components/messages/ConversationLayout';
import { MessageList, type ConversationMessage } from '../../components/messages/MessageList';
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
import { buildMatchJourneyModel, type MatchJourneyQuickStart } from '../../lib/matchJourney';
import { buildNextStepAlignmentModel } from '../../lib/nextStepAlignment';
import { buildMatchOutcomeModel, buildMatchPlanModel } from '../../lib/planJourney';
import { buildOutcomeAlignmentModel } from '../../lib/outcomeAlignment';
import { buildOutcomeResolutionModel } from '../../lib/outcomeResolution';
import { buildPlanReadinessModel } from '../../lib/planReadiness';
import { buildPlanResponseModel } from '../../lib/planResponse';
import {
  buildConvoStarters,
  buildWhyThisMatchBullets,
  type DraftRequest,
} from '../../lib/suggestions';

type ThreadMessage = {
  id: string;
  role: string;
  text: string;
  createdAt: string;
};

type ConversationKey = 'concierge' | string;

type PendingRiskInterstitial = {
  text: string;
  decision: 'challenge' | 'block';
  enforced: boolean;
  reasons: string[];
  remediations: string[];
  riskDecisionId: string;
};

function formatConversationTimestamp(value: string | null): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function isMembershipError(error: unknown): boolean {
  return error instanceof HttpError && error.response.status === 403;
}

async function resolveConciergeErrorMessage(error: unknown): Promise<string> {
  if (isMembershipError(error)) {
    const envelope = await readErrorEnvelope(error);
    const reason =
      typeof envelope?.details?.reason === 'string' ? envelope.details.reason.toLowerCase() : '';
    if (reason.includes('rcfa')) {
      return 'Complete RCFA in intake before using Concierge.';
    }
    if (
      reason.includes('step_up_verification_required') ||
      reason.includes('additional_verification_required')
    ) {
      return 'Complete verification before using Concierge.';
    }
    return envelope?.message ?? 'Concierge unlocks after membership is active.';
  }

  const envelope = await readErrorEnvelope(error);
  if (envelope?.message?.trim().length) {
    return envelope.message.trim();
  }
  return 'We couldn’t send your message.';
}

function threadCanMoveToPlanning(
  thread: DashboardSummary['messages']['matches'][number] | null,
): boolean {
  if (!thread?.lastMessage) {
    return false;
  }
  const lastMessageAt = new Date(thread.lastMessage.createdAt);
  if (Number.isNaN(lastMessageAt.getTime())) {
    return false;
  }
  const diffDays = (Date.now() - lastMessageAt.getTime()) / (1000 * 60 * 60 * 24);
  return thread.status === 'chat_open' && !thread.introWindowClosed && diffDays < 4;
}

function threadIsStalled(thread: DashboardSummary['messages']['matches'][number] | null): boolean {
  if (!thread || thread.status !== 'chat_open' || thread.introWindowClosed) {
    return false;
  }
  if (!thread.lastMessage) {
    return true;
  }
  const lastMessageAt = new Date(thread.lastMessage.createdAt);
  if (Number.isNaN(lastMessageAt.getTime())) {
    return true;
  }
  const diffDays = (Date.now() - lastMessageAt.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= 4;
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

export function DashboardMessagesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [selectedConversation, setSelectedConversation] = useState<ConversationKey>('concierge');
  const [threadMessages, setThreadMessages] = useState<ThreadMessage[]>([]);
  const [selectedMatchMessages, setSelectedMatchMessages] = useState<MatchChatMessage[]>([]);
  const [selectedMatchCanChat, setSelectedMatchCanChat] = useState(false);
  const [selectedMatchChatState, setSelectedMatchChatState] = useState<MatchChatState | null>(null);
  const [selectedMatchLoading, setSelectedMatchLoading] = useState(false);
  const [selectedMatchSending, setSelectedMatchSending] = useState(false);
  const [selectedMatchInput, setSelectedMatchInput] = useState('');
  const [conciergeInput, setConciergeInput] = useState('');
  const [conciergeMode, setConciergeMode] = useState<'coach' | 'comms' | 'planner' | 'profile'>(
    'coach',
  );
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [conciergeLocked, setConciergeLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [matchProfileCache, setMatchProfileCache] = useState<Record<string, DashboardMatchProfile>>(
    {},
  );
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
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
  const [pendingRisk, setPendingRisk] = useState<PendingRiskInterstitial | null>(null);
  const [agentNudge, setAgentNudge] = useState<AgentSuggestion | null>(null);
  const [agentNudgeLoading, setAgentNudgeLoading] = useState(false);
  const [agentNudgeError, setAgentNudgeError] = useState<string | null>(null);
  const [respondingIntent, setRespondingIntent] = useState<
    'interested' | 'need_help' | 'not_now' | 'pass' | null
  >(null);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const keepPinnedToBottomRef = useRef(true);
  const experimentExposureLogRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setConciergeLocked(false);

    void Promise.allSettled([fetchDashboardSummary(), fetchConciergeThread(120)])
      .then(([summaryResult, threadResult]) => {
        if (!active) return;
        if (summaryResult.status === 'rejected') {
          console.error('dashboard messages summary load failed', summaryResult.reason);
          setError('We couldn’t load messages right now.');
          return;
        }

        setSummary(summaryResult.value);

        if (threadResult.status === 'fulfilled') {
          setThreadMessages(threadResult.value.thread?.messages ?? []);
          return;
        }

        if (isMembershipError(threadResult.reason)) {
          setConciergeLocked(true);
          setThreadMessages([]);
          return;
        }

        console.error('dashboard concierge thread load failed', threadResult.reason);
        setError('Concierge messages are temporarily unavailable.');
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

  useEffect(() => {
    if (!summary) {
      return;
    }
    const requestedMatchId = searchParams.get('matchId');
    const requestedTab = searchParams.get('tab');
    if (
      requestedMatchId &&
      sortedMatchThreads.some((thread) => thread.matchId === requestedMatchId)
    ) {
      setSelectedConversation(requestedMatchId);
      return;
    }
    if (requestedTab === 'matches' && sortedMatchThreads.length) {
      setSelectedConversation(sortedMatchThreads[0].matchId);
      return;
    }
    if (requestedTab === 'concierge') {
      setSelectedConversation('concierge');
      return;
    }
    if (
      selectedConversation !== 'concierge' &&
      sortedMatchThreads.some((thread) => thread.matchId === selectedConversation)
    ) {
      return;
    }
    setSelectedConversation(sortedMatchThreads[0]?.matchId ?? 'concierge');
  }, [searchParams, selectedConversation, sortedMatchThreads, summary]);

  useEffect(() => {
    keepPinnedToBottomRef.current = true;
    setShowJumpToLatest(false);
    setPendingRisk(null);
    setAgentNudge(null);
    setAgentNudgeError(null);
  }, [selectedConversation]);

  useEffect(() => {
    const prefill = searchParams.get('prefill');
    if (!prefill) {
      return;
    }
    const requestedMatchId = searchParams.get('matchId');
    if (requestedMatchId?.trim().length) {
      setSelectedConversation(requestedMatchId);
    }
    setSelectedMatchInput(prefill);
    const next = new URLSearchParams(searchParams);
    next.delete('prefill');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const conciergePrefill = searchParams.get('conciergePrefill');
    if (!conciergePrefill) {
      return;
    }
    const requestedMode = searchParams.get('conciergeMode');
    if (
      requestedMode === 'coach' ||
      requestedMode === 'comms' ||
      requestedMode === 'planner' ||
      requestedMode === 'profile'
    ) {
      setConciergeMode(requestedMode);
    }
    setSelectedConversation('concierge');
    setConciergeInput(conciergePrefill);
    const next = new URLSearchParams(searchParams);
    next.delete('conciergePrefill');
    next.delete('conciergeMode');
    next.set('tab', 'concierge');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const selectedMatchId = selectedConversation === 'concierge' ? null : selectedConversation;

  const selectedMatchThread = useMemo(() => {
    if (!selectedMatchId) {
      return null;
    }
    return sortedMatchThreads.find((thread) => thread.matchId === selectedMatchId) ?? null;
  }, [selectedMatchId, sortedMatchThreads]);

  const selectedMatchProfile = useMemo(() => {
    if (!selectedMatchId) {
      return null;
    }
    return matchProfileCache[selectedMatchId] ?? null;
  }, [matchProfileCache, selectedMatchId]);
  const selectedMatchPlanningEligible = Boolean(
    selectedMatchThread && threadCanMoveToPlanning(selectedMatchThread),
  );
  const selectedMatchPlan = selectedMatchProfile?.plan ?? selectedMatchThread?.plan ?? null;
  const selectedMatchDateStake =
    selectedMatchProfile?.dateStake ?? selectedMatchThread?.dateStake ?? null;
  const selectedMatchWarmIntro =
    selectedMatchProfile?.warmIntro ?? selectedMatchThread?.warmIntro ?? null;
  const selectedMatchExperiments =
    selectedMatchProfile?.experiments ?? selectedMatchThread?.experiments ?? null;
  const selectedMatchWarmIntroExperiment = getJourneyExperimentContext(
    selectedMatchExperiments,
    'warm_intro_guidance_v1',
  );
  const selectedMatchWarmIntroHint = buildJourneyExperimentHint(selectedMatchWarmIntroExperiment);
  const selectedMatchConversationExperiment = getJourneyExperimentContext(
    selectedMatchExperiments,
    'conversation_reengagement_v1',
  );
  const selectedMatchConversationHint = buildJourneyExperimentHint(
    selectedMatchConversationExperiment,
  );
  const selectedMatchProposalExperiment = getJourneyExperimentContext(
    selectedMatchExperiments,
    'proposal_assist_v1',
  );
  const selectedMatchProposalHint = buildJourneyExperimentHint(selectedMatchProposalExperiment);
  const selectedMatchWarmIntroConciergePrompt =
    selectedMatchWarmIntro && selectedMatchThread
      ? buildIntroResolutionConciergePrompt(selectedMatchWarmIntro, {
          partnerName: selectedMatchThread.partnerName,
        })
      : null;
  const conciergeAgentMode = summary?.agentFlags?.concierge.mode ?? 'off';
  const conciergeInboxEnabled = conciergeAgentMode === 'inbox' || conciergeAgentMode === 'all';
  const sentinelRiskMode = summary?.agentFlags?.sentinel.riskEngineMode ?? 'observe';

  useEffect(() => {
    const viewerEmail = summary?.user.email?.trim() ?? '';
    if (!selectedMatchId || !viewerEmail.length) {
      setSelectedMatchMessages([]);
      setSelectedMatchCanChat(false);
      setSelectedMatchChatState(null);
      return;
    }
    let active = true;
    setSelectedMatchLoading(true);
    setMatchError(null);
    void fetchMatchChatMessages(selectedMatchId, 120)
      .then((response) => {
        if (!active) return;
        setSelectedMatchMessages(response.messages);
        setSelectedMatchCanChat(response.chat.canChat);
        setSelectedMatchChatState(response.chat);
      })
      .catch((err) => {
        if (!active) return;
        console.error('dashboard match conversation load failed', err);
        setSelectedMatchMessages([]);
        setSelectedMatchCanChat(false);
        setSelectedMatchChatState(null);
        setMatchError('We couldn’t load this match conversation right now.');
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
        console.error('dashboard messages profile load failed', err);
        setProfileError('We couldn’t load this match profile detail right now.');
      });

    return () => {
      active = false;
    };
  }, [matchProfileCache, selectedMatchId]);

  const sendConcierge = async (
    text: string,
    mode: 'coach' | 'comms' | 'planner' | 'profile',
    options?: {
      context?: Record<string, unknown>;
      selectedActionKey?: string;
    },
  ) => {
    const trimmed = text.trim();
    if (!trimmed.length) return;
    if (conciergeLocked) {
      setError('Concierge unlocks in Member lanes.');
      return;
    }
    setSending(true);
    setError(null);
    const localUserMessage: ThreadMessage = {
      id: `local-${Date.now()}`,
      role: 'user',
      text: trimmed,
      createdAt: new Date().toISOString(),
    };
    setThreadMessages((current) => [...current, localUserMessage]);
    setConciergeInput('');

    try {
      const response = await sendConciergeMessage({
        text: trimmed,
        mode,
        context: options?.context,
        selectedActionKey: options?.selectedActionKey,
      });
      setThreadMessages((current) => [
        ...current.filter((message) => message.id !== localUserMessage.id),
        localUserMessage,
        response.threadMessage,
      ]);
    } catch (err) {
      setThreadMessages((current) =>
        current.filter((message) => message.id !== localUserMessage.id),
      );
      setError(await resolveConciergeErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const sendMatchMessage = async (
    options: {
      skipRiskCheck?: boolean;
      riskAcknowledged?: boolean;
      riskDecisionId?: string;
      bodyOverride?: string;
    } = {},
  ) => {
    const viewerEmail = summary?.user.email?.trim() ?? '';
    if (!selectedMatchId || !viewerEmail.length) {
      setMatchError('We couldn’t identify your account email for messaging.');
      return;
    }
    const trimmed = (options.bodyOverride ?? selectedMatchInput).trim();
    if (!trimmed.length) return;

    setSelectedMatchSending(true);
    setMatchError(null);
    try {
      if (!options.skipRiskCheck && sentinelRiskMode !== 'off') {
        const risk = await evaluateSentinelRisk({
          action: 'message',
          text: trimmed,
          context: {
            matchId: selectedMatchId,
            source: 'dashboard_messages_send',
          },
        });
        if (risk.decision === 'challenge' || risk.decision === 'block') {
          setPendingRisk({
            text: trimmed,
            decision: risk.decision,
            enforced: risk.enforced,
            reasons: risk.reasons,
            remediations: risk.remediations,
            riskDecisionId: risk.riskDecisionId,
          });
          return;
        }
      }

      const result = await sendMatchChatMessage(viewerEmail, selectedMatchId, trimmed, {
        riskAcknowledged: options.riskAcknowledged,
        riskDecisionId: options.riskDecisionId,
      });
      if (!result.ok) {
        if (result.riskDecisionId && (result.code === 'MESSAGE_REQUIRES_SAFETY_CONFIRMATION' || result.code === 'message_requires_safety_confirmation')) {
          setPendingRisk({
            text: trimmed,
            decision: 'challenge',
            enforced: true,
            reasons: result.reasons ?? [],
            remediations: result.remediations ?? [],
            riskDecisionId: result.riskDecisionId,
          });
          return;
        }
        if (result.userMessage?.trim().length) {
          setMatchError(result.userMessage.trim());
        } else if (result.code === 'chat_not_ready') {
          setMatchError('Both people need to confirm chat before messaging.');
        } else {
          setMatchError('We couldn’t send your match message right now.');
        }
        return;
      }

      setSelectedMatchMessages((current) => [...current, result.message]);
      setSelectedMatchInput('');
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
                ? (() => {
                    const viewerMessageCount =
                      thread.viewerMessageCount ??
                      selectedMatchMessages.filter((message) => message.isYou).length;
                    const otherMemberMessageCount =
                      thread.otherMemberMessageCount ??
                      selectedMatchMessages.filter((message) => !message.isYou).length;
                    const messageCount =
                      thread.messageCount ?? viewerMessageCount + otherMemberMessageCount;
                    return {
                      ...thread,
                      unread: false,
                      messageCount: messageCount + 1,
                      viewerMessageCount: viewerMessageCount + 1,
                      otherMemberMessageCount,
                      lastMessage: {
                        id: result.message.id,
                        text: result.message.body,
                        createdAt: result.message.createdAt,
                        isYou: true,
                      },
                    };
                  })()
                : thread,
            ),
          },
        };
      });
    } catch (err) {
      console.error('dashboard match message send failed', err);
      setMatchError('We couldn’t send your match message right now.');
    } finally {
      setSelectedMatchSending(false);
    }
  };

  const continueAfterRiskInterstitial = async () => {
    if (!pendingRisk) {
      return;
    }
    if (pendingRisk.decision === 'block' && pendingRisk.enforced) {
      setPendingRisk(null);
      return;
    }
    const current = pendingRisk;
    setPendingRisk(null);
    await recordRiskInterstitial({
      action: 'bypassed',
      riskDecisionId: current.riskDecisionId,
    }).catch((error) => {
      console.error('risk interstitial bypass record failed', error);
    });
    await sendMatchMessage({
      skipRiskCheck: true,
      riskAcknowledged: true,
      riskDecisionId: current.riskDecisionId,
      bodyOverride: current.text,
    });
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
  }, [
    selectedMatchMessages,
    selectedMatchProfile?.snapshotSummary.interests,
    selectedMatchProfile?.snapshotSummary.values,
    selectedMatchThread,
  ]);

  const requestAgentNudge = async () => {
    if (!selectedMatchThread || agentNudgeLoading) {
      return;
    }
    setAgentNudgeLoading(true);
    setAgentNudgeError(null);
    try {
      const response = await fetchAgentSuggestions({
        surface: 'inbox',
        matchId: selectedMatchThread.matchId,
        partnerName: selectedMatchThread.partnerName,
        lastMessage:
          selectedMatchMessages[selectedMatchMessages.length - 1]?.body ??
          selectedMatchThread.lastMessage?.text ??
          null,
        profile: {
          interests: selectedMatchProfile?.snapshotSummary.interests ?? [],
          values: selectedMatchProfile?.snapshotSummary.values ?? [],
        },
        types: ['nudge'],
      });
      const suggestion = response.suggestions.find((item) => item.type === 'nudge') ?? null;
      setAgentNudge(response.enabled ? suggestion : null);
    } catch (error) {
      console.error('agent stalled-chat nudge failed', error);
      setAgentNudgeError('Vera could not draft a nudge right now.');
    } finally {
      setAgentNudgeLoading(false);
    }
  };

  const insertAgentNudge = (suggestion: AgentSuggestion) => {
    setSelectedMatchInput(suggestion.text);
    void sendAgentFeedback({
      trackingId: suggestion.trackingId,
      suggestionId: suggestion.id,
      outcome: 'accepted',
    }).catch((error) => {
      console.error('agent nudge feedback failed', error);
    });
  };

  const whyThisMatchBullets = useMemo(
    () => {
      const baseBullets = buildWhyThisMatchBullets(
        summary?.profile.snapshotSummary,
        selectedMatchProfile?.snapshotSummary,
      );
      const chemistryBullet = buildChemistryRerankWhyThisMatchBullet(
        selectedMatchProfile?.chemistryRerank ?? selectedMatchThread?.chemistryRerank ?? null,
      );
      return chemistryBullet ? [...baseBullets, chemistryBullet] : baseBullets;
    },
    [
      selectedMatchProfile?.chemistryRerank,
      selectedMatchProfile?.snapshotSummary,
      selectedMatchThread?.chemistryRerank,
      summary?.profile.snapshotSummary,
    ],
  );

  const generateDraftsWithVerami = async (request: DraftRequest): Promise<string[]> => {
    if (conciergeLocked) {
      return [];
    }

    try {
      const response = await sendConciergeMessage({
        mode: 'comms',
        text: request.userIntent?.trim().length
          ? request.userIntent
          : `Create three message drafts for goal=${request.goal}, tone=${request.tone}, length=${request.length}.`,
        context: {
          source: 'dashboard_messages_draft',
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

      const suggestionDrafts = (response.suggestions ?? [])
        .map((value) => value.trim())
        .filter(Boolean);
      if (suggestionDrafts.length) {
        return suggestionDrafts.slice(0, 3);
      }

      return response.assistantText
        .split(/\n+/)
        .map((line) => line.replace(/^\d+[).:-]?\s*/, '').trim())
        .filter((line) => line.length > 0)
        .slice(0, 3);
    } catch (err) {
      setMatchError(await resolveConciergeErrorMessage(err));
      return [];
    }
  };

  const messagesForThread = useMemo<ConversationMessage[]>(() => {
    if (selectedConversation === 'concierge') {
      return threadMessages.map((message) => ({
        id: message.id,
        text: message.text,
        createdAt: message.createdAt,
        direction: message.role === 'assistant' ? 'incoming' : 'outgoing',
        senderName: message.role === 'assistant' ? 'Verami Concierge' : 'You',
        avatarUrl: message.role === 'assistant' ? '/media/verami/brand-2026-11/verami-icon-flat.svg' : null,
      }));
    }
    return selectedMatchMessages.map((message) => ({
      id: message.id,
      text: message.body,
      createdAt: message.createdAt,
      direction: message.isYou ? 'outgoing' : 'incoming',
      senderName: message.isYou ? 'You' : (selectedMatchThread?.partnerName ?? 'Match'),
      avatarUrl: message.isYou ? null : (selectedMatchProfile?.photos[0] ?? null),
    }));
  }, [
    selectedConversation,
    selectedMatchMessages,
    selectedMatchProfile?.photos,
    selectedMatchThread?.partnerName,
    threadMessages,
  ]);

  const scrollToLatest = (behavior: ScrollBehavior) => {
    const node = threadScrollRef.current;
    if (!node) {
      return;
    }
    node.scrollTo({ top: node.scrollHeight, behavior });
  };

  useEffect(() => {
    if (!keepPinnedToBottomRef.current) {
      return;
    }
    requestAnimationFrame(() => scrollToLatest('auto'));
  }, [messagesForThread.length, selectedConversation]);

  const composerValue = selectedConversation === 'concierge' ? conciergeInput : selectedMatchInput;
  const setComposerValue = (value: string) => {
    if (selectedConversation === 'concierge') {
      setConciergeInput(value);
      return;
    }
    setSelectedMatchInput(value);
  };

  const composerDisabled =
    selectedConversation === 'concierge'
      ? conciergeLocked || sending
      : selectedMatchSending || !selectedMatchCanChat || !selectedMatchThread;

  const composerPlaceholder =
    selectedConversation === 'concierge'
      ? 'Ask Verami Concierge for coaching, comms, or planning help…'
      : selectedMatchCanChat
        ? 'Write your message…'
        : 'Chat opens once both people confirm.';
  const selectedMatchPlanModel = useMemo(
    () =>
      selectedMatchThread
        ? buildMatchPlanModel({
            partnerName: selectedMatchThread.partnerName,
            matchId: selectedMatchThread.matchId,
            thread: {
              status: selectedMatchThread.status,
              introWindowClosed: selectedMatchThread.introWindowClosed,
              planningEligible: selectedMatchPlanningEligible,
              lastActivityAt:
                selectedMatchMessages[selectedMatchMessages.length - 1]?.createdAt ??
                selectedMatchThread.lastMessage?.createdAt ??
                selectedMatchThread.createdAt,
            },
            dateStake: selectedMatchDateStake,
            plan: selectedMatchPlan,
            paths: {
              messages: null,
            },
          })
        : null,
    [
      selectedMatchDateStake,
      selectedMatchMessages,
      selectedMatchPlan,
      selectedMatchPlanningEligible,
      selectedMatchThread,
    ],
  );
  const selectedMatchPlanResponseModel = useMemo(
    () =>
      selectedMatchThread
        ? buildPlanResponseModel({
            partnerName: selectedMatchThread.partnerName,
            plan: selectedMatchPlan,
          })
        : null,
    [selectedMatchPlan, selectedMatchThread],
  );
  const selectedMatchDateDayModel = useMemo(
    () =>
      selectedMatchThread
        ? buildDateDayModel({
            partnerName: selectedMatchThread.partnerName,
            plan: selectedMatchPlan,
          })
        : null,
    [selectedMatchPlan, selectedMatchThread],
  );
  const selectedMatchOutcomeResolutionModel = useMemo(
    () =>
      selectedMatchThread
        ? buildOutcomeResolutionModel({
            partnerName: selectedMatchThread.partnerName,
            plan: selectedMatchPlan,
          })
        : null,
    [selectedMatchPlan, selectedMatchThread],
  );
  const selectedMatchOutcomeAlignmentModel = useMemo(
    () =>
      selectedMatchThread
        ? buildOutcomeAlignmentModel({
            partnerName: selectedMatchThread.partnerName,
            plan: selectedMatchPlan,
          })
        : null,
    [selectedMatchPlan, selectedMatchThread],
  );
  const selectedMatchNextStepModel = useMemo(
    () =>
      selectedMatchThread
        ? buildNextStepAlignmentModel({
            partnerName: selectedMatchThread.partnerName,
            matchId: selectedMatchThread.matchId,
            plan: selectedMatchPlan,
          })
        : null,
    [selectedMatchPlan, selectedMatchThread],
  );
  const selectedMatchOutcomeModel = useMemo(
    () =>
      selectedMatchThread
        ? buildMatchOutcomeModel({
            partnerName: selectedMatchThread.partnerName,
            matchId: selectedMatchThread.matchId,
            thread: {
              status: selectedMatchThread.status,
              introWindowClosed: selectedMatchThread.introWindowClosed,
              planningEligible: selectedMatchPlanningEligible,
              lastActivityAt:
                selectedMatchMessages[selectedMatchMessages.length - 1]?.createdAt ??
                selectedMatchThread.lastMessage?.createdAt ??
                selectedMatchThread.createdAt,
            },
            dateStake: selectedMatchDateStake,
            plan: selectedMatchPlan,
            paths: {
              messages: null,
            },
          })
        : null,
    [
      selectedMatchDateStake,
      selectedMatchMessages,
      selectedMatchPlan,
      selectedMatchPlanningEligible,
      selectedMatchThread,
    ],
  );
  const memberJourney = useMemo(
    () =>
      summary
        ? buildDashboardMemberJourney(
            summary,
            selectedConversation === 'concierge'
              ? 'matches'
              : selectedMatchPlanModel &&
                  selectedMatchPlanModel.state !== 'no_plan_yet' &&
                  selectedMatchPlanModel.state !== 'conversation_closed'
                ? 'plans'
                : selectedMatchCanChat
                  ? 'plans'
                  : 'matches',
          )
        : null,
    [selectedConversation, selectedMatchCanChat, selectedMatchPlanModel, summary],
  );
  const selectedMatchJourney = useMemo(
    () =>
      selectedMatchThread
        ? buildMatchJourneyModel({
            partnerName: selectedMatchThread.partnerName,
            matchId: selectedMatchThread.matchId,
            membership: summary?.membership ?? null,
            verification: summary?.verification ?? null,
            thread: {
              status: selectedMatchThread.status,
              introWindowClosed: selectedMatchThread.introWindowClosed,
              unread: selectedMatchThread.unread,
              hasMessages: Boolean(selectedMatchThread.lastMessage),
              planningEligible: selectedMatchPlanningEligible,
              lastActivityAt:
                selectedMatchThread.lastMessage?.createdAt ?? selectedMatchThread.createdAt,
            },
            chat: selectedMatchChatState
              ? {
                  youConfirmed: selectedMatchChatState.youConfirmed,
                  themConfirmed: selectedMatchChatState.themConfirmed,
                  canChat: selectedMatchChatState.canChat,
                  windowClosed: selectedMatchChatState.windowClosed,
                }
              : null,
            messages: selectedMatchMessages,
            dateStake: selectedMatchDateStake,
            paths: {
              messages: null,
            },
          })
        : null,
    [
      selectedMatchChatState,
      selectedMatchMessages,
      selectedMatchPlanningEligible,
      selectedMatchDateStake,
      selectedMatchThread,
      summary?.membership,
      summary?.verification,
    ],
  );
  const selectedMatchMomentumModel = useMemo(
    () =>
      selectedMatchThread
        ? buildConversationMomentumModel({
            partnerName: selectedMatchThread.partnerName,
            matchId: selectedMatchThread.matchId,
            conversation: {
              status: selectedMatchThread.status,
              createdAt: selectedMatchThread.createdAt,
              chatOpenedAt:
                selectedMatchChatState?.chatOpenedAt ?? selectedMatchThread.chatOpenedAt ?? null,
              introWindowClosed: selectedMatchThread.introWindowClosed,
              unread: selectedMatchThread.unread,
              lastMessageAt:
                selectedMatchMessages[selectedMatchMessages.length - 1]?.createdAt ??
                selectedMatchThread.lastMessage?.createdAt ??
                null,
              lastMessageIsYou:
                selectedMatchMessages.length > 0
                  ? (selectedMatchMessages[selectedMatchMessages.length - 1]?.isYou ?? null)
                  : (selectedMatchThread.lastMessage?.isYou ?? null),
              messageCount:
                selectedMatchMessages.length || selectedMatchThread.messageCount || null,
              viewerMessageCount:
                selectedMatchMessages.filter((message) => message.isYou).length ||
                selectedMatchThread.viewerMessageCount ||
                null,
              otherMemberMessageCount:
                selectedMatchMessages.filter((message) => !message.isYou).length ||
                selectedMatchThread.otherMemberMessageCount ||
                null,
            },
            warmIntro: buildConversationMomentumWarmIntro(selectedMatchWarmIntro),
            plan: selectedMatchPlan,
            dateStake: selectedMatchDateStake,
            paths: {
              messages: null,
            },
          })
        : null,
    [
      selectedMatchChatState?.chatOpenedAt,
      selectedMatchDateStake,
      selectedMatchMessages,
      selectedMatchPlan,
      selectedMatchThread,
      selectedMatchWarmIntro,
    ],
  );
  const selectedMatchPlanReadinessModel = useMemo(
    () =>
      selectedMatchThread
        ? buildPlanReadinessModel({
            partnerName: selectedMatchThread.partnerName,
            matchId: selectedMatchThread.matchId,
            conversation: {
              status: selectedMatchThread.status,
              createdAt: selectedMatchThread.createdAt,
              chatOpenedAt:
                selectedMatchChatState?.chatOpenedAt ?? selectedMatchThread.chatOpenedAt ?? null,
              introWindowClosed: selectedMatchThread.introWindowClosed,
              unread: selectedMatchThread.unread,
              lastMessageAt:
                selectedMatchMessages[selectedMatchMessages.length - 1]?.createdAt ??
                selectedMatchThread.lastMessage?.createdAt ??
                null,
              lastMessageIsYou:
                selectedMatchMessages.length > 0
                  ? (selectedMatchMessages[selectedMatchMessages.length - 1]?.isYou ?? null)
                  : (selectedMatchThread.lastMessage?.isYou ?? null),
              messageCount:
                selectedMatchMessages.length || selectedMatchThread.messageCount || null,
              viewerMessageCount:
                selectedMatchMessages.filter((message) => message.isYou).length ||
                selectedMatchThread.viewerMessageCount ||
                null,
              otherMemberMessageCount:
                selectedMatchMessages.filter((message) => !message.isYou).length ||
                selectedMatchThread.otherMemberMessageCount ||
                null,
            },
            warmIntro: buildConversationMomentumWarmIntro(selectedMatchWarmIntro),
            plan: selectedMatchPlan,
            dateStake: selectedMatchDateStake,
            paths: {
              messages: null,
            },
          })
        : null,
    [
      selectedMatchChatState?.chatOpenedAt,
      selectedMatchDateStake,
      selectedMatchMessages,
      selectedMatchPlan,
      selectedMatchThread,
      selectedMatchWarmIntro,
    ],
  );
  const shouldShowSelectedPlanReadiness = Boolean(
    selectedMatchPlanReadinessModel &&
      selectedMatchPlanReadinessModel.state !== 'conversation_closed' &&
      selectedMatchPlanReadinessModel.state !== 'plan_already_exists',
  );

  useEffect(() => {
    if (!selectedMatchThread || !selectedMatchWarmIntro || !selectedMatchWarmIntroExperiment) {
      return;
    }
    const exposureId = buildJourneyExperimentExposureId({
      matchId: selectedMatchThread.matchId,
      key: selectedMatchWarmIntroExperiment.key,
      surface: 'dashboard_messages_warm_intro',
    });
    if (experimentExposureLogRef.current.has(exposureId)) {
      return;
    }
    experimentExposureLogRef.current.add(exposureId);
    void logDashboardJourneyExperimentExposure(selectedMatchThread.matchId, {
      key: selectedMatchWarmIntroExperiment.key,
      surface: 'dashboard_messages_warm_intro',
    }).catch(() => {
      experimentExposureLogRef.current.delete(exposureId);
    });
  }, [selectedMatchThread, selectedMatchWarmIntro, selectedMatchWarmIntroExperiment]);

  useEffect(() => {
    if (!selectedMatchThread || !selectedMatchMomentumModel || !selectedMatchConversationExperiment) {
      return;
    }
    const exposureId = buildJourneyExperimentExposureId({
      matchId: selectedMatchThread.matchId,
      key: selectedMatchConversationExperiment.key,
      surface: 'dashboard_messages_conversation_momentum',
    });
    if (experimentExposureLogRef.current.has(exposureId)) {
      return;
    }
    experimentExposureLogRef.current.add(exposureId);
    void logDashboardJourneyExperimentExposure(selectedMatchThread.matchId, {
      key: selectedMatchConversationExperiment.key,
      surface: 'dashboard_messages_conversation_momentum',
    }).catch(() => {
      experimentExposureLogRef.current.delete(exposureId);
    });
  }, [selectedMatchConversationExperiment, selectedMatchMomentumModel, selectedMatchThread]);

  useEffect(() => {
    if (!selectedMatchThread || !shouldShowSelectedPlanReadiness || !selectedMatchProposalExperiment) {
      return;
    }
    const exposureId = buildJourneyExperimentExposureId({
      matchId: selectedMatchThread.matchId,
      key: selectedMatchProposalExperiment.key,
      surface: 'dashboard_messages_plan_readiness',
    });
    if (experimentExposureLogRef.current.has(exposureId)) {
      return;
    }
    experimentExposureLogRef.current.add(exposureId);
    void logDashboardJourneyExperimentExposure(selectedMatchThread.matchId, {
      key: selectedMatchProposalExperiment.key,
      surface: 'dashboard_messages_plan_readiness',
    }).catch(() => {
      experimentExposureLogRef.current.delete(exposureId);
    });
  }, [selectedMatchProposalExperiment, selectedMatchThread, shouldShowSelectedPlanReadiness]);

  const selectedMatchLastIncomingMessage = useMemo(
    () => [...selectedMatchMessages].reverse().find((message) => !message.isYou) ?? null,
    [selectedMatchMessages],
  );

  useEffect(() => {
    setReportNotice(null);
  }, [selectedConversation]);

  useEffect(() => {
    setPlanError(null);
    setPlanResponseError(null);
    setDateDayError(null);
    setFeedbackError(null);
  }, [selectedConversation]);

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
    setMatchProfileCache((current) => {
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
    if (reportBusy || !selectedMatchThread) {
      return;
    }
    setReportBusy(true);
    setReportNotice(null);
    try {
      const response = await submitReport({
        targetType: 'profile',
        targetId:
          selectedMatchProfile?.partnerId ??
          selectedMatchThread.partnerId ??
          selectedMatchThread.matchId,
        reason: reportReason,
      });
      setReportNotice(
        response.reference
          ? `Report received. Reference: ${response.reference}.`
          : 'Report received.',
      );
    } catch (err) {
      console.error('dashboard messages report profile failed', err);
      setReportNotice('Could not submit report.');
    } finally {
      setReportBusy(false);
    }
  };

  const handleReportSelectedMessage = async () => {
    if (reportBusy || !selectedMatchLastIncomingMessage) {
      return;
    }
    setReportBusy(true);
    setReportNotice(null);
    try {
      const response = await submitReport({
        targetType: 'message',
        targetId: selectedMatchLastIncomingMessage.id,
        reason: reportReason,
      });
      setReportNotice(
        response.reference
          ? `Report received. Reference: ${response.reference}.`
          : 'Report received.',
      );
    } catch (err) {
      console.error('dashboard messages report message failed', err);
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
      setMatchProfileCache((current) =>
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
      console.error('dashboard messages warm intro viewed log failed', error);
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
      setMatchProfileCache((current) =>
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

      if (intent === 'need_help') {
        setSelectedConversation('concierge');
        setConciergeMode('comms');
        setConciergeInput(
          `Help me open with ${partnerName}. Keep it low-pressure, honest, and grounded in the warm intro guidance.`,
        );
        setSearchParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.set('tab', 'concierge');
            next.delete('matchId');
            return next;
          },
          { replace: true },
        );
      }
    } catch (error) {
      console.error('dashboard messages warm intro response failed', error);
    } finally {
      setRespondingIntent(null);
    }
  };

  const runSelectedPlanQuickStart = async (quickStart: MatchJourneyQuickStart) => {
    if (!selectedMatchThread) {
      return;
    }
    await sendConcierge(quickStart.prompt, quickStart.mode, {
      context: {
        source: 'dashboard_messages_plan_loop',
        quickStartKey: quickStart.key,
        planState: selectedMatchPlanModel?.state ?? null,
        planReadiness: selectedMatchPlanReadinessModel
          ? {
              state: selectedMatchPlanReadinessModel.state,
              label: selectedMatchPlanReadinessModel.label,
              summary: selectedMatchPlanReadinessModel.summary,
              suggestedPromptFamily: selectedMatchPlanReadinessModel.suggestedPromptFamily,
              whyThisSuggestion: selectedMatchPlanReadinessModel.whyThisSuggestion,
            }
          : null,
        match: {
          id: selectedMatchThread.matchId,
          name: selectedMatchThread.partnerName,
          lastMessage:
            selectedMatchMessages[selectedMatchMessages.length - 1]?.body ??
            selectedMatchThread.lastMessage?.text ??
            null,
        },
        stakeStatus: selectedMatchDateStake?.status ?? null,
        outcomeMemory: selectedMatchOutcomeModel
          ? {
              state: selectedMatchOutcomeModel.state,
              reliabilityStatus: selectedMatchOutcomeModel.reliabilityStatus,
              summary: selectedMatchOutcomeModel.summary,
              reliabilitySummary: selectedMatchOutcomeModel.reliabilitySummary,
              reliabilityNotes: selectedMatchOutcomeModel.reliabilityNotes,
              privateNotes: selectedMatchOutcomeModel.privateNotes,
              conciergeBrief: selectedMatchOutcomeModel.conciergeBrief,
            }
          : null,
      },
    });
  };

  const handleConfirmPlan = async (payload: {
    activity: string;
    venue: string;
    startsAt: string;
  }) => {
    if (!selectedMatchId || planBusy) {
      return;
    }
    setPlanBusy(true);
    setPlanError(null);
    try {
      const response = await confirmDashboardMatchPlan(selectedMatchId, payload);
      mergePlanIntoState(selectedMatchId, response.plan);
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
    if (!selectedMatchId || feedbackBusy) {
      return;
    }
    setFeedbackBusy(true);
    setFeedbackError(null);
    try {
      const response = await submitDashboardMatchPlanFeedback(selectedMatchId, payload);
      mergePlanIntoState(selectedMatchId, response.plan);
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
    if (!selectedMatchId || planResponseBusy) {
      return;
    }
    setPlanResponseBusy('view');
    setPlanResponseError(null);
    try {
      const response = await logDashboardPlanResponseViewed(selectedMatchId);
      if (response.plan) {
        mergePlanIntoState(selectedMatchId, response.plan);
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
    if (!selectedMatchId || planResponseBusy) {
      return;
    }
    setPlanResponseBusy(intent);
    setPlanResponseError(null);
    try {
      const response = await respondToDashboardPlan(selectedMatchId, intent);
      if (response.plan) {
        mergePlanIntoState(selectedMatchId, response.plan);
      }
      if (intent === 'ask_concierge_for_help' && selectedMatchThread) {
        setSelectedConversation('concierge');
        setConciergeMode('comms');
        setConciergeInput(
          `Help me respond to the current plan with ${selectedMatchThread.partnerName}. I want a calm, honest next step that leaves room for a different time or more chat first.`,
        );
        setSearchParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.set('tab', 'concierge');
            next.delete('matchId');
            return next;
          },
          { replace: true },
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
    if (!selectedMatchId || dateDayBusy) {
      return;
    }
    setDateDayBusy('view');
    setDateDayError(null);
    try {
      const response = await logDashboardDateDayViewed(selectedMatchId);
      if (response.plan) {
        mergePlanIntoState(selectedMatchId, response.plan);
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
    if (!selectedMatchId || dateDayBusy) {
      return;
    }
    setDateDayBusy(kind);
    setDateDayError(null);
    try {
      const response = await signalDashboardMatchDateDay(selectedMatchId, kind);
      if (response.plan) {
        mergePlanIntoState(selectedMatchId, response.plan);
      }
      if (kind === 'help_me' && selectedMatchThread) {
        setSelectedConversation('concierge');
        setConciergeMode('planner');
        setConciergeInput(
          `Help me navigate a same-day blocker with ${selectedMatchThread.partnerName}. Keep it calm, practical, and grounded in the current plan details.`,
        );
        setSearchParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.set('tab', 'concierge');
            next.delete('matchId');
            return next;
          },
          { replace: true },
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
    if (!selectedMatchId || outcomeResolutionBusy) {
      return;
    }
    setOutcomeResolutionBusy('view');
    setOutcomeResolutionError(null);
    try {
      const response = await logDashboardOutcomeResolutionViewed(selectedMatchId);
      if (response.plan) {
        mergePlanIntoState(selectedMatchId, response.plan);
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
    if (!selectedMatchId || outcomeResolutionBusy) {
      return;
    }
    setOutcomeResolutionBusy(intent);
    setOutcomeResolutionError(null);
    try {
      const response = await submitDashboardOutcomeResolution(selectedMatchId, intent);
      if (response.plan) {
        mergePlanIntoState(selectedMatchId, response.plan);
      }
      if (selectedMatchThread) {
        let nextMode: 'coach' | 'comms' | null = null;
        let nextPrompt: string | null = null;
        if (intent === 'happened_and_interested') {
          nextMode = 'comms';
          nextPrompt = `Help me send a low-pressure second-date follow-up to ${selectedMatchThread.partnerName}. Keep it grounded in the fact that the first plan already happened and do not assume they feel exactly the same.`;
        } else if (
          intent === 'happened_not_continuing' ||
          intent === 'did_not_happen_not_continuing'
        ) {
          nextMode = 'comms';
          nextPrompt = `Help me write a short, respectful close note to ${selectedMatchThread.partnerName}. Keep it calm, honest, and not accidentally reopen the thread.`;
        } else if (intent === 'did_not_happen_need_recovery' || intent === 'need_concierge_help') {
          nextMode = 'coach';
          nextPrompt = `Help me sort out what happened with ${selectedMatchThread.partnerName}. The plan did not land cleanly, and I want the calmest next step for recovery or closure.`;
        } else if (intent === 'felt_unsafe') {
          nextMode = 'coach';
          nextPrompt = `I felt unsafe after my interaction with ${selectedMatchThread.partnerName}. Help me think through a support-first next step without pressuring me to continue the thread.`;
        }
        if (nextMode && nextPrompt) {
          setSelectedConversation('concierge');
          setConciergeMode(nextMode);
          setConciergeInput(nextPrompt);
          setSearchParams((current) => {
            const next = new URLSearchParams(current);
            next.set('tab', 'concierge');
            next.delete('matchId');
            next.set('conciergeMode', nextMode);
            next.set('conciergePrefill', nextPrompt);
            return next;
          });
        }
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
    if (!selectedMatchId || nextStepBusy) {
      return;
    }
    setNextStepBusy('view');
    setNextStepError(null);
    try {
      const response = await logDashboardNextStepViewed(selectedMatchId);
      if (response.plan) {
        mergePlanIntoState(selectedMatchId, response.plan);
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
    if (!selectedMatchId || nextStepBusy) {
      return;
    }
    setNextStepBusy(intent);
    setNextStepError(null);
    try {
      const response = await submitDashboardNextStep(selectedMatchId, intent);
      if (response.plan) {
        mergePlanIntoState(selectedMatchId, response.plan);
      }
      if (selectedMatchThread) {
        let nextMode: 'coach' | 'comms' | null = null;
        let nextPrompt: string | null = null;
        if (intent === 'help_me_plan_second_date') {
          nextMode = 'comms';
          nextPrompt = `Help me draft one low-pressure second-date follow-up to ${selectedMatchThread.partnerName}. Keep it grounded in our first date and make the invite easy to answer without assuming certainty.`;
        } else if (intent === 'i_want_more_chat_first' || intent === 'not_ready_yet') {
          nextMode = 'comms';
          nextPrompt = `Help me write one low-pressure follow-up to ${selectedMatchThread.partnerName} that keeps things light after our first date instead of forcing clarity too quickly.`;
        } else if (intent === 'help_me_close_kindly') {
          nextMode = 'comms';
          nextPrompt = `Help me write a short, respectful close note to ${selectedMatchThread.partnerName} after our first date. Keep it clear, calm, and do not accidentally reopen the thread.`;
        } else if (intent === 'i_need_concierge_help') {
          nextMode = 'coach';
          nextPrompt = `Help me choose the calmest next step with ${selectedMatchThread.partnerName} after our first date. Keep it private, low-pressure, and grounded in what already happened.`;
        }
        if (nextMode && nextPrompt) {
          setSelectedConversation('concierge');
          setConciergeMode(nextMode);
          setConciergeInput(nextPrompt);
          setSearchParams((current) => {
            const next = new URLSearchParams(current);
            next.set('tab', 'concierge');
            next.delete('matchId');
            next.set('conciergeMode', nextMode);
            next.set('conciergePrefill', nextPrompt);
            return next;
          });
        }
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

  const conversationList = (
    <section className="space-y-2">
      <p className="px-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
        Conversations
      </p>
      <button
        type="button"
        onClick={() => {
          setSelectedConversation('concierge');
          setMatchError(null);
          setProfileError(null);
          const next = new URLSearchParams(searchParams);
          next.set('tab', 'concierge');
          next.delete('matchId');
          setSearchParams(next, { replace: true });
        }}
        className={[
          'w-full rounded-2xl border px-3 py-2 text-left transition',
          selectedConversation === 'concierge'
            ? 'border-[var(--verami-color-primary)] bg-indigo-50/70 shadow-sm'
            : 'border-slate-200 bg-white hover:border-slate-300',
        ].join(' ')}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-slate-900">Verami Concierge</p>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
            Coach
          </span>
        </div>
        <p className="mt-1 line-clamp-2 text-xs text-slate-600">
          {threadMessages[threadMessages.length - 1]?.text ??
            'Drafts only — you approve every message.'}
        </p>
        <p className="mt-1 text-[11px] text-slate-500">
          {formatConversationTimestamp(
            threadMessages[threadMessages.length - 1]?.createdAt ?? null,
          )}
        </p>
      </button>

      {sortedMatchThreads.map((thread) => {
        const threadProfile = matchProfileCache[thread.matchId];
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
          plan: thread.plan ?? threadProfile?.plan ?? null,
          dateStake: thread.dateStake ?? threadProfile?.dateStake ?? null,
          paths: {
            messages: null,
          },
        });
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
          dateStake: thread.dateStake ?? threadProfile?.dateStake ?? null,
        });
        const threadPlanModel = buildMatchPlanModel({
          partnerName: thread.partnerName,
          matchId: thread.matchId,
          thread: {
            status: thread.status,
            introWindowClosed: thread.introWindowClosed,
            planningEligible: threadCanMoveToPlanning(thread),
          },
          dateStake: thread.dateStake ?? threadProfile?.dateStake ?? null,
          plan: thread.plan ?? threadProfile?.plan ?? null,
        });
        const threadPlanResponseModel = buildPlanResponseModel({
          partnerName: thread.partnerName,
          plan: thread.plan ?? threadProfile?.plan ?? null,
        });
        return (
          <button
            key={thread.matchId}
            type="button"
            onClick={() => {
              setSelectedConversation(thread.matchId);
              setMatchError(null);
              setProfileError(null);
              const next = new URLSearchParams(searchParams);
              next.set('tab', 'matches');
              next.set('matchId', thread.matchId);
              setSearchParams(next, { replace: true });
            }}
            className={[
              'w-full rounded-2xl border px-3 py-2 text-left transition',
              selectedConversation === thread.matchId
                ? 'border-[var(--verami-color-primary)] bg-indigo-50/70 shadow-sm'
                : 'border-slate-200 bg-white hover:border-slate-300',
            ].join(' ')}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">{thread.partnerName}</p>
              {thread.introWindowClosed ? (
                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                  Expired
                </span>
              ) : thread.unread ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  New
                </span>
              ) : null}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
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
            <p className="mt-1 line-clamp-2 text-xs text-slate-600">
              {thread.lastMessage?.text ?? threadMomentum.summary}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {formatConversationTimestamp(thread.lastMessage?.createdAt ?? thread.createdAt)}
            </p>
          </button>
        );
      })}
    </section>
  );

  const headerTitle =
    selectedConversation === 'concierge'
      ? 'Verami Concierge'
      : (selectedMatchThread?.partnerName ?? 'Messages');
  const headerSubtitle =
    selectedConversation === 'concierge'
      ? 'Your concierge helps you start, follow up, and plan dates — drafts only.'
      : selectedMatchChatState?.windowClosed
        ? 'Intro window closed before first message. Safety tools still stay available.'
        : selectedMatchThread?.status === 'chat_open'
          ? 'Conversation is active. Use fit notes and safety tools before you send.'
          : 'Both people need to confirm chat before messaging. Safety tools are still live.';

  const threadHeader = (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold text-slate-900">{headerTitle}</h1>
        {selectedConversation !== 'concierge' && selectedMatchThread ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
            {selectedMatchChatState?.windowClosed
              ? 'Expired'
              : selectedMatchThread.status === 'chat_open'
                ? 'Matched'
                : 'Pending'}
          </span>
        ) : null}
      </div>
      <p className="text-sm text-slate-600">{headerSubtitle}</p>
      {selectedConversation !== 'concierge' && selectedMatchThread ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Link
            to={`/dashboard/matches?matchId=${encodeURIComponent(selectedMatchThread.matchId)}`}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            View profile
          </Link>
          <Link
            to={`/dashboard/stakes?matchId=${encodeURIComponent(selectedMatchThread.matchId)}`}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Date Stakes
          </Link>
          {selectedMatchProfile?.verification?.phoneVerified ? (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              Phone verified
            </span>
          ) : null}
          {selectedMatchProfile?.verification?.selfieVerified ? (
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
              Selfie verified
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const threadIntro =
    selectedConversation !== 'concierge' && selectedMatchThread ? (
      <div className="space-y-2">
        {selectedMatchJourney ? <MatchJourneyCard model={selectedMatchJourney} /> : null}
        {selectedMatchProfile ? (
          <article className="rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-3">
              {selectedMatchProfile.photos[0] ? (
                <img
                  src={selectedMatchProfile.photos[0]}
                  alt={selectedMatchProfile.displayName}
                  className="h-12 w-12 rounded-full border border-slate-200 object-cover"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              ) : null}
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {selectedMatchProfile.displayName}
                </p>
                <p className="text-xs text-slate-600">
                  {selectedMatchProfile.age ?? 'Age hidden'}
                  {selectedMatchProfile.city ? ` • ${selectedMatchProfile.city}` : ''}
                  {selectedMatchProfile.state ? `, ${selectedMatchProfile.state}` : ''}
                </p>
                <p className="text-xs text-slate-600">
                  Interests:{' '}
                  {selectedMatchProfile.snapshotSummary.interests.length
                    ? selectedMatchProfile.snapshotSummary.interests.slice(0, 2).join(', ')
                    : 'Not shared'}
                </p>
              </div>
            </div>
          </article>
        ) : null}
        {selectedMatchWarmIntro ? (
          <>
            <IntroResolutionCard
              packet={selectedMatchWarmIntro}
              partnerName={selectedMatchThread?.partnerName ?? null}
              className="mt-3"
              messagesHref={
                selectedMatchThread
                  ? `/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                      selectedMatchThread.matchId,
                    )}`
                  : null
              }
              conciergeHref={
                selectedMatchWarmIntroConciergePrompt
                  ? `/dashboard/messages?tab=concierge&conciergeMode=${encodeURIComponent(
                      selectedMatchWarmIntroConciergePrompt.mode,
                    )}&conciergePrefill=${encodeURIComponent(
                      selectedMatchWarmIntroConciergePrompt.prompt,
                    )}`
                  : null
              }
              reportBlockHref={
                selectedMatchThread
                  ? `/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                      selectedMatchThread.matchId,
                    )}`
                  : null
              }
            />
            <WarmIntroCard
              packet={selectedMatchWarmIntro}
              partnerName={selectedMatchThread?.partnerName ?? null}
              experimentHint={selectedMatchWarmIntroHint}
              onViewed={() => handleWarmIntroViewed(selectedMatchThread.matchId)}
              onRespond={(intent) =>
                handleWarmIntroResponse(
                  selectedMatchThread.matchId,
                  selectedMatchThread.partnerName,
                  intent,
                )
              }
              respondingIntent={respondingIntent}
              reportBlockHref={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                selectedMatchThread.matchId,
              )}`}
            />
          </>
        ) : null}
        <WhyThisMatch bullets={whyThisMatchBullets} title="Why Verami paired you" />
        <p className="text-xs text-slate-500">
          Treat this as a conversation starter, not a deterministic score.
        </p>
      </div>
    ) : null;

  const runSelectedMatchQuickStart = async (quickStart: MatchJourneyQuickStart) => {
    if (!selectedMatchThread) {
      return;
    }
    await sendConcierge(quickStart.prompt, quickStart.mode, {
      context: {
        source: 'dashboard_messages_next_step',
        quickStartKey: quickStart.key,
        planningState: selectedMatchJourney?.planningState ?? null,
        match: {
          id: selectedMatchThread.matchId,
          name: selectedMatchThread.partnerName,
          lastMessage:
            selectedMatchMessages[selectedMatchMessages.length - 1]?.body ??
            selectedMatchThread.lastMessage?.text ??
            null,
        },
        stakeStatus: selectedMatchProfile?.dateStake?.status ?? null,
        outcomeMemory: selectedMatchOutcomeModel
          ? {
              state: selectedMatchOutcomeModel.state,
              reliabilityStatus: selectedMatchOutcomeModel.reliabilityStatus,
              summary: selectedMatchOutcomeModel.summary,
              reliabilitySummary: selectedMatchOutcomeModel.reliabilitySummary,
              reliabilityNotes: selectedMatchOutcomeModel.reliabilityNotes,
              privateNotes: selectedMatchOutcomeModel.privateNotes,
              conciergeBrief: selectedMatchOutcomeModel.conciergeBrief,
            }
          : null,
      },
    });
  };

  const utilities =
    selectedConversation === 'concierge' ? (
      <section className="space-y-3">
        <article className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Concierge controls</h2>
          <p className="text-xs text-slate-600">
            Drafts only. Use coach mode for blockers, comms for message help, and planner mode once
            a warm match is ready to move toward a real date.
          </p>
          {summary?.nextBestActions?.length ? (
            <div className="mt-3 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                Recommended next actions
              </p>
              {summary.nextBestActions.slice(0, 3).map((action) => (
                <button
                  key={action.key}
                  type="button"
                  onClick={() =>
                    void sendConcierge(action.conciergePrompt, action.conciergeMode, {
                      selectedActionKey: action.key,
                    })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left transition hover:border-[var(--verami-color-primary)] hover:bg-white"
                >
                  <p className="text-sm font-semibold text-slate-900">{action.title}</p>
                  <p className="mt-1 text-xs text-slate-600">{action.detail}</p>
                </button>
              ))}
            </div>
          ) : null}
          <label
            className="mt-3 block text-xs font-semibold text-slate-600"
            htmlFor="concierge-mode"
          >
            Mode
          </label>
          <select
            id="concierge-mode"
            value={conciergeMode}
            onChange={(event) =>
              setConciergeMode(event.target.value as 'coach' | 'comms' | 'planner' | 'profile')
            }
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-700"
          >
            <option value="coach">Coach</option>
            <option value="comms">Comms</option>
            <option value="planner">Planner</option>
            <option value="profile">Profile</option>
          </select>
        </article>
        {conciergeLocked ? (
          <article className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Concierge is in Member lanes.</p>
            <Link
              to="/dashboard/payments"
              className="mt-2 inline-flex text-xs font-semibold underline"
            >
              View membership lanes
            </Link>
          </article>
        ) : null}
      </section>
    ) : (
      <section className="space-y-3">
        {selectedMatchThread ? (
          <SafetyToolsCard
            description={
              selectedMatchCanChat
                ? 'If something feels off during chat, report the profile or the latest incoming message, or ask support for a manual block.'
                : 'Before chat opens, you can still report this profile or ask support for a manual block.'
            }
            reportReason={reportReason}
            reportBusy={reportBusy}
            reportNotice={reportNotice}
            canReportLastMessage={Boolean(selectedMatchLastIncomingMessage)}
            onReportReasonChange={setReportReason}
            onReportProfile={() => void handleReportSelectedProfile()}
            onReportLastMessage={() => void handleReportSelectedMessage()}
          />
        ) : null}
        {selectedMatchThread ? (
          selectedMatchJourney ? (
            <MatchNextStepCard
              model={selectedMatchJourney}
              title="What happens next"
              onQuickStart={(quickStart) => void runSelectedMatchQuickStart(quickStart)}
              quickStartDisabled={sending || conciergeLocked}
              showPrimaryAction={false}
            />
          ) : null
        ) : null}
        {selectedMatchThread && selectedMatchMomentumModel ? (
          <ConversationMomentumCard
            model={selectedMatchMomentumModel}
            title="Conversation momentum"
            experimentHint={selectedMatchConversationHint}
            onQuickStart={(quickStart) => void runSelectedPlanQuickStart(quickStart)}
            quickStartDisabled={sending || conciergeLocked || planBusy || feedbackBusy}
            showPrimaryAction={false}
          />
        ) : null}
        {selectedMatchThread &&
        selectedMatchPlanReadinessModel &&
        shouldShowSelectedPlanReadiness ? (
          <PlanReadinessCard
            model={selectedMatchPlanReadinessModel}
            title="Plan readiness"
            experimentHint={selectedMatchProposalHint}
            onQuickStart={(quickStart) => void runSelectedPlanQuickStart(quickStart)}
            quickStartDisabled={sending || conciergeLocked || planBusy || feedbackBusy}
            showPrimaryAction={false}
          />
        ) : null}
        {selectedMatchThread && selectedMatchPlanModel ? (
          <MatchPlanCard
            model={selectedMatchPlanModel}
            onQuickStart={(quickStart) => void runSelectedPlanQuickStart(quickStart)}
            quickStartDisabled={sending || conciergeLocked || planBusy || feedbackBusy}
            onConfirmPlan={handleConfirmPlan}
            confirmBusy={planBusy}
            confirmError={planError}
            onSubmitFeedback={handleSubmitPlanFeedback}
            feedbackBusy={feedbackBusy}
            feedbackError={feedbackError}
          />
        ) : null}
        {selectedMatchThread && selectedMatchPlanResponseModel ? (
          <PlanResponseCard
            model={selectedMatchPlanResponseModel}
            busyState={planResponseBusy}
            error={planResponseError}
            onViewed={() => handlePlanResponseViewed()}
            onRespond={(intent) => handlePlanResponse(intent)}
          />
        ) : null}
        {selectedMatchThread && selectedMatchDateDayModel ? (
          <DateDayCard
            model={selectedMatchDateDayModel}
            title={`${selectedMatchThread.partnerName} date-day loop`}
            busyState={dateDayBusy}
            error={dateDayError}
            onViewed={() => handleDateDayViewed()}
            onSignal={(kind) => handleDateDaySignal(kind)}
          />
        ) : null}
        {selectedMatchThread && selectedMatchOutcomeResolutionModel ? (
          <OutcomeResolutionCard
            model={selectedMatchOutcomeResolutionModel}
            title={`${selectedMatchThread.partnerName} outcome resolution`}
            busyState={outcomeResolutionBusy}
            error={outcomeResolutionError}
            onViewed={() => handleOutcomeResolutionViewed()}
            onRespond={(intent) => handleOutcomeResolution(intent)}
          />
        ) : null}
        {selectedMatchThread && selectedMatchOutcomeAlignmentModel ? (
          <OutcomeAlignmentCard
            model={selectedMatchOutcomeAlignmentModel}
            title={`${selectedMatchThread.partnerName} mutual next step`}
          />
        ) : null}
        {selectedMatchThread && selectedMatchNextStepModel ? (
          <NextStepCard
            model={selectedMatchNextStepModel}
            title={`${selectedMatchThread.partnerName} next-step guidance`}
            busyState={nextStepBusy}
            error={nextStepError}
            onViewed={() => handleNextStepViewed()}
            onRespond={(intent) => handleNextStep(intent)}
            reportBlockHref={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
              selectedMatchThread.matchId,
            )}`}
          />
        ) : null}
        {selectedMatchThread && selectedMatchOutcomeModel ? (
          <MatchOutcomeCard
            model={selectedMatchOutcomeModel}
            onQuickStart={(quickStart) => void runSelectedPlanQuickStart(quickStart)}
            quickStartDisabled={sending || conciergeLocked || feedbackBusy}
            showPrimaryAction={false}
          />
        ) : null}
        {selectedMatchThread && conciergeInboxEnabled && threadIsStalled(selectedMatchThread) ? (
          <article className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Stalled chat nudge</h2>
              <button
                type="button"
                onClick={() => void requestAgentNudge()}
                disabled={agentNudgeLoading}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-wait disabled:opacity-60"
              >
                Suggest nudge
              </button>
            </div>
            {agentNudgeError ? <p className="mt-2 text-xs text-rose-600">{agentNudgeError}</p> : null}
            {agentNudge ? (
              <div className="mt-3 border-l-2 border-slate-200 pl-3">
                <p className="text-sm text-slate-700">{agentNudge.text}</p>
                <button
                  type="button"
                  onClick={() => insertAgentNudge(agentNudge)}
                  className="mt-2 rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Use draft
                </button>
              </div>
            ) : null}
          </article>
        ) : null}
        <ConvoStarters
          starters={convoStarters}
          onSelect={(value) => setSelectedMatchInput(value)}
          disabled={!selectedMatchCanChat}
        />
        {selectedMatchThread ? (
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
        ) : null}
      </section>
    );

  if (loading) {
    return <div className="h-56 animate-pulse rounded-3xl bg-slate-200" />;
  }

  return (
    <section className="space-y-3">
      <p className="text-sm text-slate-600">
        Your concierge helps you start, follow up, and plan dates — drafts only. You choose what to
        send.
      </p>

      {memberJourney ? <MemberJourneyCard model={memberJourney} compact /> : null}

      {pendingRisk ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-950">
            {pendingRisk.decision === 'block' && pendingRisk.enforced
              ? 'Sentinel blocked this send'
              : 'Sentinel safety pause'}
          </p>
          {pendingRisk.reasons.length ? (
            <ul className="mt-2 space-y-1 text-sm text-amber-900">
              {pendingRisk.reasons.map((reason) => (
                <li key={reason}>{reason.replaceAll('_', ' ')}</li>
              ))}
            </ul>
          ) : null}
          {pendingRisk.remediations.length ? (
            <ul className="mt-2 space-y-1 text-xs text-amber-800">
              {pendingRisk.remediations.map((remediation) => (
                <li key={remediation}>{remediation}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPendingRisk(null)}
              className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900"
            >
              Cancel
            </button>
            {!(pendingRisk.decision === 'block' && pendingRisk.enforced) ? (
              <button
                type="button"
                onClick={() => void continueAfterRiskInterstitial()}
                className="rounded-md bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Continue
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <ConversationLayout
        conversationList={conversationList}
        threadHeader={threadHeader}
        threadContent={
          <>
            <MessageList
              messages={messagesForThread}
              intro={threadIntro ?? undefined}
              setContainerRef={(node) => {
                threadScrollRef.current = node;
              }}
              onScrollStateChange={(atBottom) => {
                keepPinnedToBottomRef.current = atBottom;
                setShowJumpToLatest(!atBottom);
              }}
              emptyState={
                selectedConversation === 'concierge' ? (
                  <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                    No concierge history yet.
                  </p>
                ) : selectedMatchLoading ? (
                  <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                    Loading conversation…
                  </p>
                ) : (
                  <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
                    No messages yet. Send the first hello.
                  </p>
                )
              }
            />
            {showJumpToLatest ? (
              <button
                type="button"
                onClick={() => {
                  keepPinnedToBottomRef.current = true;
                  setShowJumpToLatest(false);
                  scrollToLatest('smooth');
                }}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 shadow-sm hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
              >
                Jump to latest
              </button>
            ) : null}
          </>
        }
        composer={
          <Composer
            value={composerValue}
            onChange={setComposerValue}
            disabled={composerDisabled}
            sending={selectedConversation === 'concierge' ? sending : selectedMatchSending}
            placeholder={composerPlaceholder}
            onSend={async () => {
              if (selectedConversation === 'concierge') {
                await sendConcierge(conciergeInput, conciergeMode);
                return;
              }
              await sendMatchMessage();
            }}
          />
        }
        utilities={utilities}
      />

      {selectedConversation !== 'concierge' && !selectedMatchCanChat && selectedMatchThread ? (
        <p className="text-xs text-slate-600">
          {selectedMatchChatState?.windowClosed
            ? 'This intro window closed before the first message. Wait for the next match drop.'
            : 'This conversation is not open yet. Both people need to confirm chat.'}
        </p>
      ) : null}
      {profileError ? <p className="text-sm text-rose-600">{profileError}</p> : null}
      {matchError ? <p className="text-sm text-rose-600">{matchError}</p> : null}
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
    </section>
  );
}
