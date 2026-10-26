import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import {
  fetchDashboardSummary,
  logDashboardJourneyExperimentExposure,
  type DashboardSummary,
} from '../../api/dashboard';
import { ConversationMomentumCard } from '../../components/member/ConversationMomentumCard';
import { DateDayCard } from '../../components/member/DateDayCard';
import { IntroResolutionCard } from '../../components/member/IntroResolutionCard';
import { MemberJourneyCard } from '../../components/member/MemberJourneyCard';
import { ConnectionArtwork } from '../../components/ConnectionArtwork';
import { MatchOutcomeCard } from '../../components/member/MatchOutcomeCard';
import { NextStepCard } from '../../components/member/NextStepCard';
import { OutcomeAlignmentCard } from '../../components/member/OutcomeAlignmentCard';
import { OutcomeResolutionCard } from '../../components/member/OutcomeResolutionCard';
import { PlanReadinessCard } from '../../components/member/PlanReadinessCard';
import { PlanResponseCard } from '../../components/member/PlanResponseCard';
import {
  buildConversationMomentumModel,
  buildConversationMomentumWarmIntro,
  conversationMomentumPriority,
} from '../../lib/conversationMomentum';
import { buildDateDayModel } from '../../lib/dateDayJourney';
import { buildIntroResolutionConciergePrompt } from '../../lib/introResolution';
import {
  buildJourneyExperimentHint,
  getJourneyExperimentContext,
} from '../../lib/journeyExperiments';
import { buildDashboardMemberJourney } from '../../lib/memberJourney';
import { buildMatchOutcomeModel, buildMatchPlanModel } from '../../lib/planJourney';
import { buildNextStepAlignmentModel } from '../../lib/nextStepAlignment';
import { buildOutcomeAlignmentModel } from '../../lib/outcomeAlignment';
import { buildOutcomeResolutionModel } from '../../lib/outcomeResolution';
import { buildPlanReadinessModel, planReadinessPriority } from '../../lib/planReadiness';
import { buildPlanResponseModel } from '../../lib/planResponse';

function toRelative(nextIso: string | null): string | null {
  if (!nextIso) return null;
  const next = new Date(nextIso);
  if (Number.isNaN(next.getTime())) return null;
  const diffMs = next.getTime() - Date.now();
  if (diffMs <= 0) return 'now';
  const minutes = Math.ceil(diffMs / (1000 * 60));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.ceil(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.ceil(hours / 24);
  return `${days}d`;
}

function readinessLabel(percent: number): string {
  if (percent >= 90) return 'Near complete';
  if (percent >= 60) return 'In progress';
  if (percent >= 25) return 'Getting started';
  return 'Not started';
}

function relationshipBandLabel(band: DashboardSummary['relationshipProfile']['band']): string {
  if (band === 'HIGH_SIGNAL') return 'High signal';
  if (band === 'GROWING') return 'Growing';
  return 'Foundation';
}

function threadFeelsWarm(thread: DashboardSummary['messages']['matches'][number]): boolean {
  if (!thread.lastMessage || thread.status !== 'chat_open' || thread.introWindowClosed) {
    return false;
  }
  const lastMessageAt = new Date(thread.lastMessage.createdAt);
  if (Number.isNaN(lastMessageAt.getTime())) {
    return false;
  }
  const diffDays = (Date.now() - lastMessageAt.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays < 4;
}

function findFeaturedMomentum(summary: DashboardSummary) {
  return (
    summary.messages.matches
      .map((thread) => ({
        thread,
        model: buildConversationMomentumModel({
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
          plan: thread.plan ?? null,
          dateStake: thread.dateStake ?? null,
        }),
      }))
      .filter((entry) => entry.model.state !== 'conversation_closed')
      .sort(
        (left, right) =>
          conversationMomentumPriority(right.model.state) -
          conversationMomentumPriority(left.model.state),
      )[0] ?? null
  );
}

function findPlanLoopMatch(summary: DashboardSummary) {
  const rankedStates = [
    'follow_up_after_plan',
    'stake_pending',
    'stake_confirmed',
    'plan_confirmed',
    'ready_to_confirm_plan',
    'feedback_submitted',
  ] as const;

  const models = summary.messages.matches.map((thread) => ({
    thread,
    model: buildMatchPlanModel({
      partnerName: thread.partnerName,
      matchId: thread.matchId,
      thread: {
        status: thread.status,
        introWindowClosed: thread.introWindowClosed,
        planningEligible: threadFeelsWarm(thread),
      },
      dateStake: thread.dateStake ?? null,
      plan: thread.plan ?? null,
    }),
  }));

  for (const state of rankedStates) {
    const match = models.find((entry) => entry.model.state === state);
    if (match) {
      return match;
    }
  }
  return null;
}

function findFeaturedPlanResponse(summary: DashboardSummary) {
  const rankedStates = [
    'reconfirming_plan',
    'needs_new_time',
    'not_ready_to_confirm',
    'plan_response_ready',
    'awaiting_my_plan_response',
    'plan_confirmed',
    'follow_up_after_plan',
  ] as const;

  const models = summary.messages.matches
    .map((thread) => ({
      thread,
      model: buildPlanResponseModel({
        partnerName: thread.partnerName,
        plan: thread.plan ?? null,
      }),
    }))
    .filter(
      (
        entry,
      ): entry is {
        thread: DashboardSummary['messages']['matches'][number];
        model: NonNullable<ReturnType<typeof buildPlanResponseModel>>;
      } => Boolean(entry.model),
    );

  for (const state of rankedStates) {
    const match = models.find((entry) => entry.model.state === state);
    if (match) {
      return match;
    }
  }
  return null;
}

function findFeaturedDateDay(summary: DashboardSummary) {
  const rankedStates = [
    'possible_no_show_help_available',
    'needs_day_of_help',
    'running_late_or_change_requested',
    'day_of_check_in_needed',
    'all_set_for_plan',
    'plan_upcoming',
  ] as const;

  const models = summary.messages.matches
    .map((thread) => ({
      thread,
      model: buildDateDayModel({
        partnerName: thread.partnerName,
        plan: thread.plan ?? null,
      }),
    }))
    .filter(
      (
        entry,
      ): entry is {
        thread: DashboardSummary['messages']['matches'][number];
        model: NonNullable<ReturnType<typeof buildDateDayModel>>;
      } => Boolean(entry.model),
    );

  for (const state of rankedStates) {
    const match = models.find((entry) => entry.model.state === state);
    if (match) {
      return match;
    }
  }
  return null;
}

function findFeaturedOutcomeResolution(summary: DashboardSummary) {
  const rankedStates = [
    'safety_follow_up',
    'needs_recovery',
    'graceful_close',
    'interested_in_second_date',
    'not_sure_yet',
    'outcome_resolution_ready',
    'awaiting_my_outcome_resolution',
    'plan_did_not_happen',
    'plan_happened',
  ] as const;

  const models = summary.messages.matches
    .map((thread) => ({
      thread,
      model: buildOutcomeResolutionModel({
        partnerName: thread.partnerName,
        plan: thread.plan ?? null,
      }),
    }))
    .filter(
      (
        entry,
      ): entry is {
        thread: DashboardSummary['messages']['matches'][number];
        model: NonNullable<ReturnType<typeof buildOutcomeResolutionModel>>;
      } => Boolean(entry.model),
    );

  for (const state of rankedStates) {
    const match = models.find((entry) => entry.model.state === state);
    if (match) {
      return match;
    }
  }
  return null;
}

function findFeaturedOutcomeAlignment(summary: DashboardSummary) {
  const rankedStates = [
    'safety_follow_up',
    'needs_concierge_follow_up',
    'one_sided_interest',
    'awaiting_other_outcome',
    'mutual_not_sure',
    'graceful_close_ready',
    'mutual_second_date_ready',
  ] as const;

  const models = summary.messages.matches
    .map((thread) => ({
      thread,
      model: buildOutcomeAlignmentModel({
        partnerName: thread.partnerName,
        plan: thread.plan ?? null,
      }),
    }))
    .filter(
      (
        entry,
      ): entry is {
        thread: DashboardSummary['messages']['matches'][number];
        model: NonNullable<ReturnType<typeof buildOutcomeAlignmentModel>>;
      } => Boolean(entry.model),
    );

  for (const state of rankedStates) {
    const match = models.find((entry) => entry.model.state === state);
    if (match) {
      return match;
    }
  }
  return null;
}

function findFeaturedNextStep(summary: DashboardSummary) {
  const rankedStates = [
    'safety_follow_up_active',
    'concierge_follow_up_available',
    'graceful_close_recommended',
    'ready_for_second_date_proposal',
    'second_date_possible',
    'keep_it_light_for_now',
    'waiting_on_more_time',
  ] as const;

  const models = summary.messages.matches
    .map((thread) => ({
      thread,
      model: buildNextStepAlignmentModel({
        partnerName: thread.partnerName,
        matchId: thread.matchId,
        plan: thread.plan ?? null,
      }),
    }))
    .filter(
      (
        entry,
      ): entry is {
        thread: DashboardSummary['messages']['matches'][number];
        model: NonNullable<ReturnType<typeof buildNextStepAlignmentModel>>;
      } => Boolean(entry.model),
    );

  for (const state of rankedStates) {
    const match = models.find((entry) => entry.model.state === state);
    if (match) {
      return match;
    }
  }
  return null;
}

function findFeaturedPlanReadiness(summary: DashboardSummary) {
  return (
    summary.messages.matches
      .map((thread) => ({
        thread,
        model: buildPlanReadinessModel({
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
          plan: thread.plan ?? null,
          dateStake: thread.dateStake ?? null,
        }),
      }))
      .filter(
        (entry) =>
          entry.model.state !== 'conversation_closed' &&
          entry.model.state !== 'plan_already_exists',
      )
      .sort(
        (left, right) =>
          planReadinessPriority(right.model.state) - planReadinessPriority(left.model.state),
      )[0] ?? null
  );
}

function OverviewExperimentExposure(props: {
  matchId: string;
  keyName: 'warm_intro_guidance_v1' | 'conversation_reengagement_v1' | 'proposal_assist_v1';
  surface:
    | 'dashboard_overview_warm_intro'
    | 'dashboard_overview_conversation_momentum'
    | 'dashboard_overview_plan_readiness';
}) {
  const exposureKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const nextKey = `${props.keyName}:${props.surface}:${props.matchId}`;
    if (exposureKeyRef.current === nextKey) {
      return;
    }
    exposureKeyRef.current = nextKey;
    void logDashboardJourneyExperimentExposure(props.matchId, {
      key: props.keyName,
      surface: props.surface,
    }).catch(() => {});
  }, [props.keyName, props.matchId, props.surface]);

  return null;
}

export function DashboardOverviewPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeMessageTab, setActiveMessageTab] = useState<'concierge' | 'matches'>('concierge');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetchDashboardSummary()
      .then((payload) => {
        if (!active) return;
        setSummary(payload);
      })
      .catch((err) => {
        if (!active) return;
        console.error('dashboard summary fetch failed', err);
        setError('We couldn’t load your account hub right now.');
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

  const focusItems = useMemo(() => summary?.nextBestActions.slice(0, 3) ?? [], [summary]);
  const journey = useMemo(() => (summary ? buildDashboardMemberJourney(summary) : null), [summary]);

  if (loading) {
    return (
      <section role="status" aria-label="Loading your account" className="space-y-4">
        <div className="h-20 animate-pulse rounded-3xl bg-slate-200" />
        <div className="h-32 animate-pulse rounded-3xl bg-slate-200" />
        <div className="h-32 animate-pulse rounded-3xl bg-slate-200" />
      </section>
    );
  }

  if (!summary) {
    return (
      <section role="alert" className="rounded-3xl border border-rose-200 bg-rose-50 p-5">
        <h1 className="text-xl font-semibold text-rose-900">Your Verami Hub</h1>
        <p className="mt-2 text-sm text-rose-700">{error ?? 'We couldn’t load this page.'}</p>
      </section>
    );
  }

  const snapshot = summary.profile.snapshotSummary;
  const conciergePreview =
    summary.messages.concierge?.lastMessage?.text ?? 'No concierge messages yet.';
  const firstMatchPreview = summary.messages.matches[0];
  const featuredAction = focusItems[0] ?? null;
  const featuredMomentum = findFeaturedMomentum(summary);
  const featuredPlanReadiness = findFeaturedPlanReadiness(summary);
  const featuredPlanResponse = findFeaturedPlanResponse(summary);
  const featuredDateDay = findFeaturedDateDay(summary);
  const featuredOutcomeResolution = findFeaturedOutcomeResolution(summary);
  const featuredOutcomeAlignment = findFeaturedOutcomeAlignment(summary);
  const featuredNextStep = findFeaturedNextStep(summary);
  const featuredWarmIntro =
    summary.messages.matches.find((thread) => thread.warmIntro)?.warmIntro ?? null;
  const featuredWarmIntroMatch =
    summary.messages.matches.find((thread) => thread.warmIntro) ?? null;
  const featuredWarmIntroConciergePrompt =
    featuredWarmIntro && featuredWarmIntroMatch
      ? buildIntroResolutionConciergePrompt(featuredWarmIntro, {
          partnerName: featuredWarmIntroMatch.partnerName,
        })
      : null;
  const featuredWarmIntroExperiment = getJourneyExperimentContext(
    featuredWarmIntroMatch?.experiments,
    'warm_intro_guidance_v1',
  );
  const featuredMomentumExperiment = getJourneyExperimentContext(
    featuredMomentum?.thread.experiments,
    'conversation_reengagement_v1',
  );
  const featuredMomentumHint = buildJourneyExperimentHint(featuredMomentumExperiment);
  const featuredProposalExperiment = getJourneyExperimentContext(
    featuredPlanReadiness?.thread.experiments,
    'proposal_assist_v1',
  );
  const featuredProposalHint = buildJourneyExperimentHint(featuredProposalExperiment);
  const planLoopMatch = findPlanLoopMatch(summary);
  const planLoopOutcome = planLoopMatch
    ? buildMatchOutcomeModel({
        partnerName: planLoopMatch.thread.partnerName,
        matchId: planLoopMatch.thread.matchId,
        thread: {
          status: planLoopMatch.thread.status,
          introWindowClosed: planLoopMatch.thread.introWindowClosed,
          planningEligible: threadFeelsWarm(planLoopMatch.thread),
          lastActivityAt:
            planLoopMatch.thread.lastMessage?.createdAt ?? planLoopMatch.thread.createdAt,
        },
        dateStake: planLoopMatch.thread.dateStake ?? null,
        plan: planLoopMatch.thread.plan ?? null,
      })
    : null;
  const hasStakeStatus = summary.dateStakes.activeCount > 0 || summary.dateStakes.pendingCount > 0;

  return (
    <section className="spark-overview space-y-4">
      <header className="spark-member-hero relative overflow-hidden rounded-3xl bg-[#252345] p-6 sm:p-8">
        <ConnectionArtwork className="pointer-events-none absolute -right-10 -top-8 h-56 w-64 text-brand-200 opacity-20" />
        <p className="relative mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-brand-200">
          Account Home
        </p>
        <h1 className="relative text-2xl font-semibold tracking-tight text-white">Your Verami Hub</h1>
        <p className="relative mt-2 max-w-lg text-sm leading-relaxed text-brand-100">
          Everything you need to date intentionally—profile, matches, messages, and help.
        </p>
      </header>

      {journey ? (
        <details className="spark-next-details">
          <summary>Your journey, at a glance</summary>
          <div className="mt-4"><MemberJourneyCard model={journey} compact /></div>
        </details>
      ) : null}

      <section className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">My next step</h2>
            <p className="text-sm text-slate-600">
              See what is live now and what moves you closest to a real date.
            </p>
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.9fr)]">
          <article className="rounded-2xl border border-slate-200 bg-gradient-to-br from-indigo-50 via-white to-rose-50 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              Priority now
            </p>
            {featuredAction ? (
              <>
                <p className="mt-2 text-lg font-semibold text-slate-900">{featuredAction.title}</p>
                <p className="mt-1 text-sm text-slate-600">{featuredAction.detail}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link
                    to={featuredAction.ctaPath}
                    className="inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
                  >
                    {featuredAction.ctaLabel}
                  </Link>
                  {featuredAction.conciergePrompt ? (
                    <Link
                      to={`/dashboard/messages?tab=concierge&conciergeMode=${encodeURIComponent(featuredAction.conciergeMode)}&conciergePrefill=${encodeURIComponent(featuredAction.conciergePrompt)}`}
                      className="inline-flex rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
                    >
                      Draft with concierge
                    </Link>
                  ) : null}
                </div>
              </>
            ) : (
              <>
                <p className="mt-2 text-lg font-semibold text-slate-900">
                  You’re caught up on the basics
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  Use Concierge or review your live matches if you want help moving a conversation
                  toward something real.
                </p>
              </>
            )}
          </article>

          <div className="space-y-3">
            {featuredPlanResponse ? (
              <PlanResponseCard
                model={featuredPlanResponse.model}
                title={`${featuredPlanResponse.thread.partnerName} plan response`}
              />
            ) : null}
            {featuredDateDay ? (
              <DateDayCard
                model={featuredDateDay.model}
                title={`${featuredDateDay.thread.partnerName} date-day loop`}
              />
            ) : null}
            {featuredOutcomeResolution ? (
              <OutcomeResolutionCard
                model={featuredOutcomeResolution.model}
                title={`${featuredOutcomeResolution.thread.partnerName} outcome resolution`}
              />
            ) : null}
            {featuredOutcomeAlignment ? (
              <OutcomeAlignmentCard
                model={featuredOutcomeAlignment.model}
                title={`${featuredOutcomeAlignment.thread.partnerName} mutual next step`}
              />
            ) : null}
            {featuredNextStep ? (
              <NextStepCard
                model={featuredNextStep.model}
                title={`${featuredNextStep.thread.partnerName} next-step guidance`}
                reportBlockHref={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                  featuredNextStep.thread.matchId,
                )}`}
              />
            ) : null}
            {planLoopMatch ? (
              planLoopOutcome ? (
                <MatchOutcomeCard
                  model={planLoopOutcome}
                  title="Plan loop"
                  showPrimaryAction={Boolean(planLoopOutcome.nextAction?.href)}
                />
              ) : (
                <article className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Plan loop
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {planLoopMatch.thread.partnerName}: {planLoopMatch.model.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{planLoopMatch.model.summary}</p>
                  {planLoopMatch.model.utility ? (
                    <p className="mt-2 text-xs text-slate-600">
                      {planLoopMatch.model.utility.timingLabel}:{' '}
                      {planLoopMatch.model.utility.detailSummary}
                    </p>
                  ) : null}
                  {planLoopMatch.model.reflection ? (
                    <p className="mt-2 text-xs text-slate-600">
                      {planLoopMatch.model.reflection.summary}
                    </p>
                  ) : null}
                  {planLoopMatch.model.nextAction?.href ? (
                    <Link
                      to={planLoopMatch.model.nextAction.href}
                      className="mt-3 inline-flex rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
                    >
                      {planLoopMatch.model.nextAction.label}
                    </Link>
                  ) : null}
                </article>
              )
            ) : null}
            {featuredMomentum ? (
              <>
                {featuredMomentumExperiment ? (
                  <OverviewExperimentExposure
                    matchId={featuredMomentum.thread.matchId}
                    keyName={featuredMomentumExperiment.key}
                    surface="dashboard_overview_conversation_momentum"
                  />
                ) : null}
                <ConversationMomentumCard
                  model={featuredMomentum.model}
                  title={`${featuredMomentum.thread.partnerName} conversation`}
                  experimentHint={featuredMomentumHint}
                />
              </>
            ) : null}
            {featuredPlanReadiness ? (
              <>
                {featuredProposalExperiment ? (
                  <OverviewExperimentExposure
                    matchId={featuredPlanReadiness.thread.matchId}
                    keyName={featuredProposalExperiment.key}
                    surface="dashboard_overview_plan_readiness"
                  />
                ) : null}
                <PlanReadinessCard
                  model={featuredPlanReadiness.model}
                  title={`${featuredPlanReadiness.thread.partnerName} proposal assist`}
                  experimentHint={featuredProposalHint}
                />
              </>
            ) : null}
            {featuredWarmIntro && featuredWarmIntroMatch ? (
              <>
                {featuredWarmIntroExperiment ? (
                  <OverviewExperimentExposure
                    matchId={featuredWarmIntroMatch.matchId}
                    keyName={featuredWarmIntroExperiment.key}
                    surface="dashboard_overview_warm_intro"
                  />
                ) : null}
                <IntroResolutionCard
                  packet={featuredWarmIntro}
                  partnerName={featuredWarmIntroMatch.partnerName}
                  title="Introduction status"
                  messagesHref={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                    featuredWarmIntroMatch.matchId,
                  )}`}
                  conciergeHref={
                    featuredWarmIntroConciergePrompt
                      ? `/dashboard/messages?tab=concierge&conciergeMode=${encodeURIComponent(
                          featuredWarmIntroConciergePrompt.mode,
                        )}&conciergePrefill=${encodeURIComponent(
                          featuredWarmIntroConciergePrompt.prompt,
                        )}`
                      : null
                  }
                  reportBlockHref={`/dashboard/messages?tab=matches&matchId=${encodeURIComponent(
                    featuredWarmIntroMatch.matchId,
                  )}`}
                />
              </>
            ) : null}
            {hasStakeStatus ? (
              <article className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                  Date Stakes status
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  {summary.dateStakes.activeCount} active · {summary.dateStakes.pendingCount}{' '}
                  pending
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Holds should read like plan follow-through, not just payments, so check them
                  before the details drift.
                </p>
              </article>
            ) : null}
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Today&apos;s Focus</h2>
            <p className="text-sm text-slate-600">Finish what matters most for better matches.</p>
          </div>
        </div>
        <div className="space-y-3">
          {focusItems.length ? (
            focusItems.map((item) => (
              <div key={item.key} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                <p className="mt-1 text-xs text-slate-600">{item.detail}</p>
                <Link
                  to={item.ctaPath}
                  className="mt-2 inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
                >
                  {item.ctaLabel}
                </Link>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-600">
              You’re up to date. Message concierge or review your latest matches.
            </p>
          )}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Profile readiness</h2>
              <p className="text-sm text-slate-600">
                This grows as you answer higher-signal questions. You’re always in control.
              </p>
            </div>
            <span className="rounded-full bg-[var(--verami-color-primary)] px-3 py-1 text-xs font-semibold text-white">
              {summary.profileReadinessPercent}%
            </span>
          </div>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-2 rounded-full bg-[var(--verami-color-primary)]"
              style={{ width: `${summary.profileReadinessPercent}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {readinessLabel(summary.profileReadinessPercent)}
          </p>
          <div className="mt-3 space-y-1 text-sm text-slate-700">
            <p>Intent: {snapshot.relationshipIntent ?? 'Not set'}</p>
            <p>
              Age range:{' '}
              {snapshot.ageRange
                ? `${snapshot.ageRange.min ?? '?'}–${snapshot.ageRange.max ?? '?'}`
                : 'Not set'}
            </p>
            <p>Distance: {snapshot.distanceKm != null ? `${snapshot.distanceKm} km` : 'Not set'}</p>
            <p>Dealbreakers: {snapshot.dealbreakers.length}</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              to="/dashboard/profile"
              className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
            >
              Edit profile
            </Link>
            <Link
              to="/intake/account"
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
            >
              Resume profile setup
            </Link>
          </div>
        </article>

        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-lg font-semibold text-slate-900">Messages</h2>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                activeMessageTab === 'concierge'
                  ? 'bg-[var(--verami-color-primary)] text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
              onClick={() => setActiveMessageTab('concierge')}
            >
              Concierge
            </button>
            <button
              type="button"
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                activeMessageTab === 'matches'
                  ? 'bg-[var(--verami-color-primary)] text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
              onClick={() => setActiveMessageTab('matches')}
            >
              Matches ({summary.counts.unreadMessages})
            </button>
          </div>
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            {activeMessageTab === 'concierge'
              ? conciergePreview
              : (firstMatchPreview?.lastMessage?.text ??
                'No match messages yet. They appear after a mutual chat opens.')}
          </div>
          <Link
            to="/dashboard/messages"
            className="mt-3 inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            Message Concierge
          </Link>
        </article>
      </section>

      <section className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Relationship profile</h2>
            <p className="text-sm text-slate-600">
              One view of the signals currently shaping your match quality and explanations.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              {relationshipBandLabel(summary.relationshipProfile.band)}
            </span>
            <span className="rounded-full bg-[var(--verami-color-primary)] px-3 py-1 text-xs font-semibold text-white">
              Score {summary.relationshipProfile.overallScore}
            </span>
          </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Trust</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">
              {summary.relationshipProfile.trustScore}
            </p>
            <p className="text-xs text-slate-600">
              Phone{' '}
              {summary.relationshipProfile.verification.phoneVerified ? 'verified' : 'pending'} •
              Selfie{' '}
              {summary.relationshipProfile.verification.selfieApproved ? 'approved' : 'pending'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Momentum</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">
              {summary.relationshipProfile.outcomeScore}
            </p>
            <p className="text-xs text-slate-600">
              {summary.relationshipProfile.behavior.messagesSent30} messages in 30d •{' '}
              {summary.relationshipProfile.behavior.successfulDates90} successful dates in 90d
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Signals</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              RCFA {summary.relationshipProfile.rcfa.interpretability ?? 'not ready'}
            </p>
            <p className="text-xs text-slate-600">
              Chemistry {summary.relationshipProfile.chemistry.hasInsights ? 'ready' : 'pending'} •
              Intent {summary.relationshipProfile.explicitSignals.relationshipIntent ?? 'not set'}
            </p>
          </div>
        </div>
        <ul className="mt-4 space-y-2 text-sm text-slate-700">
          {summary.relationshipProfile.summaryBullets.map((bullet) => (
            <li key={bullet} className="rounded-xl border border-slate-200 bg-white px-3 py-2">
              {bullet}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-slate-500">
          Match north-star:{' '}
          {summary.operatingMetrics.system.successfulDatesPer100VerifiedActiveUsers != null
            ? `${summary.operatingMetrics.system.successfulDatesPer100VerifiedActiveUsers} successful dates per 100 verified active users over ${summary.operatingMetrics.system.windowDays} days`
            : `waiting for enough verified activity over ${summary.operatingMetrics.system.windowDays} days`}
          .
        </p>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-base font-semibold text-slate-900">Matches</h2>
          <p className="mt-1 text-sm text-slate-600">
            Your batch is refreshed on your match cadence.
          </p>
          <p className="mt-3 text-sm text-slate-700">
            Open chats: {summary.messages.matches.length}
          </p>
          <p className="text-sm text-slate-700">Pending intros: {summary.counts.newMatches}</p>
          {summary.matchDrop?.nextDropAt ? (
            <p className="mt-1 text-xs text-slate-500">
              Next drop: {toRelative(summary.matchDrop.nextDropAt)}
            </p>
          ) : null}
          <Link
            to="/dashboard/matches"
            className="mt-3 inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            Review matches
          </Link>
        </article>

        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-base font-semibold text-slate-900">Verification &amp; Safety</h2>
          <p className="mt-2 text-sm text-slate-700">
            Phone: {summary.verification.phoneVerified ? 'Verified' : 'Not verified'}
          </p>
          <p className="text-sm text-slate-700">Selfie: {summary.verification.selfieStatus}</p>
          <Link
            to="/dashboard/verification"
            className="mt-3 inline-flex rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Manage verification
          </Link>
        </article>

        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-base font-semibold text-slate-900">Membership &amp; Date Stakes</h2>
          <p className="mt-2 text-sm text-slate-700">
            Tier: {summary.membership.tier.replace('_', ' ')}
          </p>
          <p className="text-sm text-slate-700">Status: {summary.membership.status}</p>
          <p className="text-sm text-slate-700">
            Date Stakes: {summary.dateStakes.activeCount} active, {summary.dateStakes.pendingCount}{' '}
            pending
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              to="/dashboard/stakes"
              className="inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
            >
              Open Date Stakes
            </Link>
            <Link
              to="/dashboard/payments"
              className="inline-flex rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
            >
              Review plans
            </Link>
          </div>
        </article>
      </section>
    </section>
  );
}
