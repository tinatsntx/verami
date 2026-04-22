import {
  buildMatchFollowThroughSummary,
  promptFamilyLabels,
  type ConciergeActionability,
  type MatchDossier,
  type MatchFollowThroughSummary,
  type MemberDossier,
} from '../../lib/conciergeActionability';
import { planReadinessTone, type PlanReadinessModel } from '../../lib/planReadiness';
import { buildWhyThisMatchBullets } from '../../lib/suggestions';

type MatchDossierCardProps = {
  dossier: MatchDossier;
  member: MemberDossier | null;
  actionability: ConciergeActionability | null;
  followThrough?: MatchFollowThroughSummary | null;
  planReadiness?: PlanReadinessModel | null;
  selectedMemberId?: string | null;
  onSelectMember?: (memberId: string) => void;
};

function formatStatusLabel(value: string | null | undefined): string {
  if (!value) {
    return 'Unknown';
  }
  return value
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatLifecycleLabel(value: string): string {
  return value
    .replace(/^intro_/, '')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatPlanResponseLabel(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDateDayLabel(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatOutcomeResolutionLabel(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatOutcomeAlignmentLabel(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatNextStepLabel(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatExperimentKeyLabel(value: MatchDossier['experiments'][number]['key']): string {
  if (value === 'warm_intro_guidance_v1') {
    return 'Warm intro guidance';
  }
  if (value === 'conversation_reengagement_v1') {
    return 'Conversation re-engagement';
  }
  if (value === 'proposal_assist_v1') {
    return 'Proposal assist';
  }
  if (value === 'chemistry_rerank_v1') {
    return 'Chemistry rerank';
  }
  return 'Concierge queue strategy';
}

function formatExperimentVariantLabel(experiment: MatchDossier['experiments'][number]): string {
  const variantLabel = experiment.variant
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
  const copyFamilyLabel =
    experiment.copyFamily && experiment.copyFamily !== experiment.variant
      ? experiment.copyFamily
          .replaceAll('_', ' ')
          .replace(/\b\w/g, (letter) => letter.toUpperCase())
      : null;
  return copyFamilyLabel ? `${variantLabel} (${copyFamilyLabel})` : variantLabel;
}

function formatExperimentSurfaceLabel(value: string | null): string {
  if (!value) {
    return 'No exposure logged yet';
  }
  const [, surface] = value.split(':');
  return (surface ?? value).replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatExperimentOutcomeLabel(value: string | null): string {
  if (!value) {
    return 'No outcome logged yet';
  }
  return value.replaceAll('.', ' · ').replaceAll('_', ' ');
}

function formatChemistryStateLabel(
  value: MatchDossier['chemistryInfluence'][number]['state'],
): string {
  if (value === 'applied') {
    return 'Applied';
  }
  if (value === 'eligible') {
    return 'Eligible';
  }
  return 'Inactive';
}

function formatChemistryReasonLabel(
  value: MatchDossier['chemistryInfluence'][number]['reason'],
): string {
  if (value === 'applied') {
    return 'Bounded assist applied';
  }
  if (value === 'control') {
    return 'Control variant held baseline order';
  }
  if (value === 'outside_window') {
    return 'Signal stayed outside the bounded rerank window';
  }
  if (value === 'low_signal') {
    return 'Signal was too weak to influence order';
  }
  if (value === 'feature_disabled') {
    return 'Feature flag disabled reranking';
  }
  return 'No member-safe rerank signal was available';
}

function priorityClasses(priority: ConciergeActionability['priority'] | undefined): string {
  if (priority === 'high') {
    return 'bg-rose-100 text-rose-800';
  }
  if (priority === 'normal') {
    return 'bg-amber-100 text-amber-900';
  }
  return 'bg-slate-100 text-slate-700';
}

function decisionQualityClasses(quality: ConciergeActionability['decisionQuality']): string {
  if (quality === 'safety_first') {
    return 'bg-rose-100 text-rose-800';
  }
  if (quality === 'mixed_signals' || quality === 'stale_context') {
    return 'bg-amber-100 text-amber-900';
  }
  if (quality === 'needs_human_judgment') {
    return 'bg-sky-100 text-sky-800';
  }
  return 'bg-emerald-100 text-emerald-800';
}

function planReadinessClasses(planReadiness: PlanReadinessModel): string {
  const tone = planReadinessTone(planReadiness.state);
  if (tone === 'emerald') {
    return 'bg-emerald-100 text-emerald-800';
  }
  if (tone === 'amber') {
    return 'bg-amber-100 text-amber-900';
  }
  if (tone === 'rose') {
    return 'bg-rose-100 text-rose-700';
  }
  if (tone === 'slate') {
    return 'bg-slate-200 text-slate-700';
  }
  return 'bg-indigo-100 text-indigo-700';
}

export function MatchDossierCard({
  dossier,
  member,
  actionability,
  followThrough = null,
  planReadiness = null,
  selectedMemberId = null,
  onSelectMember,
}: MatchDossierCardProps) {
  const whyMatched =
    dossier.members.length >= 2
      ? buildWhyThisMatchBullets(
          dossier.members[0].snapshotSummary,
          dossier.members[1].snapshotSummary,
        )
      : [];
  const followThroughSummary = followThrough ?? buildMatchFollowThroughSummary(dossier);

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Match dossier
          </p>
          <h3 className="text-lg font-semibold text-slate-900">
            {dossier.members.map((item) => item.displayName).join(' + ')}
          </h3>
          <p className="text-sm text-slate-600">
            {formatStatusLabel(dossier.match.status)} · {dossier.conversation.messageCount} messages
            ·{' '}
            {dossier.match.lastActivityAt
              ? new Date(dossier.match.lastActivityAt).toLocaleString()
              : 'No activity yet'}
          </p>
        </div>
        {actionability ? (
          <div className="space-y-2 text-right">
            <span
              className={[
                'inline-flex rounded-full px-2 py-1 text-xs font-semibold',
                priorityClasses(actionability.priority),
              ].join(' ')}
            >
              {formatStatusLabel(actionability.state)}
            </span>
            <p className="text-xs text-slate-500">
              {promptFamilyLabels[actionability.suggestedPromptFamily]}
            </p>
            <p className="text-xs text-slate-500">
              Queue {formatStatusLabel(dossier.queueState.bucket)} ·{' '}
              {dossier.queueState.latestAction?.assignedTo ?? 'unassigned'}
            </p>
          </div>
        ) : null}
      </div>

      {actionability ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Best next concierge action
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {actionability.recommendedAction}
          </p>
          <p className="mt-1 text-sm text-slate-600">{actionability.reasonSummary}</p>
          {actionability.chemistryContext ? (
            <p className="mt-2 text-xs text-slate-500">{actionability.chemistryContext}</p>
          ) : null}
          {actionability.experimentContext ? (
            <p className="mt-2 text-xs text-slate-500">{actionability.experimentContext}</p>
          ) : null}
          <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                Decision-quality check
              </p>
              <span
                className={[
                  'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                  decisionQualityClasses(actionability.decisionQuality),
                ].join(' ')}
              >
                {formatStatusLabel(actionability.decisionQuality)}
              </span>
            </div>
            <p className="mt-2 text-sm text-slate-700">{actionability.decisionQualitySummary}</p>
            {actionability.decisionQualityCaution ? (
              <p className="mt-2 text-xs text-slate-500">
                Operator caution: {actionability.decisionQualityCaution}
              </p>
            ) : null}
            <p className="mt-2 text-xs font-semibold text-slate-600">
              Best draft posture: {actionability.operatorDraftPostureSummary}
            </p>
          </div>
        </div>
      ) : null}

      {planReadiness && planReadiness.state !== 'conversation_closed' ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              Plan readiness / proposal assist
            </p>
            <span
              className={[
                'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                planReadinessClasses(planReadiness),
              ].join(' ')}
            >
              {planReadiness.label}
            </span>
          </div>
          <p className="mt-2 text-sm font-semibold text-slate-900">{planReadiness.title}</p>
          <p className="mt-1 text-sm text-slate-600">{planReadiness.summary}</p>
          <p className="mt-2 text-xs text-slate-500">{planReadiness.whyThisSuggestion}</p>
          {planReadiness.notes.length ? (
            <ul className="mt-2 space-y-1 text-xs text-slate-600">
              {planReadiness.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {dossier.experiments.length ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Active experiment context
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {dossier.experiments.map((experiment) => (
              <div
                key={`${experiment.userId}-${experiment.key}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <p className="text-sm font-semibold text-slate-900">
                  {formatExperimentKeyLabel(experiment.key)} · {experiment.userLabel}
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  {formatExperimentVariantLabel(experiment)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Exposure: {formatExperimentSurfaceLabel(experiment.latestExposureSurface)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Outcome: {formatExperimentOutcomeLabel(experiment.latestOutcomeType)}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {dossier.chemistryInfluence.length ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Chemistry influence
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {dossier.chemistryInfluence.map((entry) => (
              <div
                key={`${entry.memberId}-${entry.counterpartId}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">
                    {entry.memberName} for {entry.counterpartName}
                  </p>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                    {formatChemistryStateLabel(entry.state)}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-600">
                  {formatChemistryReasonLabel(entry.reason)}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  Boost band: {formatStatusLabel(entry.boostBand)} · Confidence:{' '}
                  {entry.confidenceBucket
                    ? formatStatusLabel(entry.confidenceBucket)
                    : 'Not surfaced'}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {dossier.warmIntroLoop ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Warm intro conversion
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-900">{dossier.warmIntroLoop.label}</p>
          <p className="mt-1 text-sm text-slate-600">{dossier.warmIntroLoop.summary}</p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {dossier.warmIntroLoop.memberStates.map((state) => (
              <div
                key={`${state.memberId}-${state.memberSide}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <p className="text-sm font-semibold text-slate-900">{state.memberName}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {formatLifecycleLabel(state.lifecycleStatus)}
                  {state.responseIntent ? ` · ${formatStatusLabel(state.responseIntent)}` : ''}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Viewed {state.viewedAt ? new Date(state.viewedAt).toLocaleString() : 'not yet'}
                </p>
                {state.respondedAt ? (
                  <p className="text-xs text-slate-500">
                    Responded {new Date(state.respondedAt).toLocaleString()}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
          {dossier.warmIntroLoop.conversionSignals.length ? (
            <ul className="mt-3 space-y-1 text-xs text-slate-600">
              {dossier.warmIntroLoop.conversionSignals.map((signal) => (
                <li key={signal}>{signal}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {dossier.plan?.responseLoop ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Plan response / reschedule loop
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {formatPlanResponseLabel(dossier.plan.responseLoop.status)}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {dossier.plan.responseLoop.needsNewTimeMemberIds.length
              ? 'At least one member asked for a different time before this plan can hold.'
              : dossier.plan.responseLoop.helpRequestedMemberIds.length
                ? 'A member explicitly asked concierge for help before they can answer this plan cleanly.'
                : dossier.plan.responseLoop.notReadyMemberIds.length
                  ? 'A member wants more conversation before confirming this plan.'
                  : dossier.plan.responseLoop.status === 'reconfirming_plan'
                    ? 'The plan changed after earlier replies, so at least one member still needs to reconfirm.'
                    : dossier.plan.responseLoop.waitingOnMemberIds.length
                      ? 'The current plan is still waiting on a live member response.'
                      : dossier.plan.responseLoop.status === 'plan_confirmed'
                        ? 'Both sides have current confirmation on file for this plan.'
                        : 'No open plan-response blocker is active.'}
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {dossier.plan.responseLoop.memberStates.map((state) => (
              <div
                key={`${state.memberId}-${state.respondedAt ?? state.viewedAt ?? state.status}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <p className="text-sm font-semibold text-slate-900">{state.memberName}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {formatPlanResponseLabel(state.status)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Viewed {state.viewedAt ? new Date(state.viewedAt).toLocaleString() : 'not yet'}
                </p>
                {state.respondedAt ? (
                  <p className="text-xs text-slate-500">
                    Responded {new Date(state.respondedAt).toLocaleString()}
                    {state.intent ? ` · ${formatPlanResponseLabel(state.intent)}` : ''}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {dossier.plan?.dayOfLoop ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Date-day check-in / recovery loop
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {formatDateDayLabel(dossier.plan.dayOfLoop.status)}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {dossier.plan.dayOfLoop.noShowReportedMemberIds.length
              ? 'A member logged a possible no-show, so the next operator action should stay supportive and factual.'
              : dossier.plan.dayOfLoop.helpRequestedMemberIds.length
                ? 'A member explicitly asked concierge for same-day help before the current plan can settle cleanly.'
                : dossier.plan.dayOfLoop.needsNewTimeMemberIds.length
                  ? 'A member said today no longer works, so the plan needs a clean recovery window instead of vague reassurance.'
                  : dossier.plan.dayOfLoop.runningLateMemberIds.length
                    ? 'A same-day delay is on file, so the thread needs honest logistics recovery instead of generic encouragement.'
                    : dossier.plan.dayOfLoop.waitingOnMemberIds.length
                      ? 'At least one member still owes a same-day check-in on the live plan.'
                      : dossier.plan.dayOfLoop.allSet
                        ? 'Both members have current same-day confirmation on file for this plan.'
                        : 'The date-day loop is active for this match.'}
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {dossier.plan.dayOfLoop.memberStates.map((state) => (
              <div
                key={`${state.memberId}-${state.signaledAt ?? state.viewedAt ?? state.status}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <p className="text-sm font-semibold text-slate-900">{state.memberName}</p>
                <p className="mt-1 text-xs text-slate-600">{formatDateDayLabel(state.status)}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Viewed {state.viewedAt ? new Date(state.viewedAt).toLocaleString() : 'not yet'}
                </p>
                {state.signaledAt ? (
                  <p className="text-xs text-slate-500">
                    Signal {new Date(state.signaledAt).toLocaleString()}
                    {state.kind ? ` · ${formatDateDayLabel(state.kind)}` : ''}
                  </p>
                ) : null}
                {state.feedbackSubmitted ? (
                  <p className="text-xs text-slate-500">Private reflection already saved.</p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {dossier.plan?.outcomeLoop ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Outcome resolution / second-date loop
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {formatOutcomeResolutionLabel(dossier.plan.outcomeLoop.status)}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {dossier.plan.outcomeLoop.unsafeMemberIds.length
              ? 'A member logged a private safety concern after the plan window, so operator follow-up should stay support-first.'
              : dossier.plan.outcomeLoop.helpRequestedMemberIds.length
                ? 'A member explicitly asked concierge for help deciding what to do after the plan window.'
                : dossier.plan.outcomeLoop.interestedMemberIds.length === dossier.members.length &&
                    dossier.members.length > 0
                  ? 'Both members privately recorded interest in another date.'
                  : dossier.plan.outcomeLoop.gracefulCloseMemberIds.length ===
                        dossier.members.length && dossier.members.length > 0
                    ? 'Both sides privately resolved toward a calm close.'
                    : dossier.plan.outcomeLoop.waitingOnMemberIds.length
                      ? 'At least one member still owes a private outcome answer for this plan.'
                      : dossier.plan.outcomeLoop.didNotHappenMemberIds.length
                        ? 'The private outcome loop says the plan did not happen cleanly and needs recovery or closure guidance.'
                        : dossier.plan.outcomeLoop.happenedMemberIds.length
                          ? 'The private outcome loop says the plan happened, but the next step is not fully aligned yet.'
                          : 'The outcome-resolution loop is available for this match.'}
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {dossier.plan.outcomeLoop.memberStates.map((state) => (
              <div
                key={`${state.memberId}-${state.respondedAt ?? state.viewedAt ?? state.status}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <p className="text-sm font-semibold text-slate-900">{state.memberName}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {formatOutcomeResolutionLabel(state.status)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Viewed {state.viewedAt ? new Date(state.viewedAt).toLocaleString() : 'not yet'}
                </p>
                {state.respondedAt ? (
                  <p className="text-xs text-slate-500">
                    Responded {new Date(state.respondedAt).toLocaleString()}
                    {state.intent ? ` · ${formatOutcomeResolutionLabel(state.intent)}` : ''}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {dossier.plan?.alignmentLoop ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Mutual outcome alignment
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {formatOutcomeAlignmentLabel(dossier.plan.alignmentLoop.status)}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {dossier.plan.alignmentLoop.unsafeMemberIds.length
              ? 'A private safety concern is on file, so operator follow-up should stay support-first and not revive the match.'
              : dossier.plan.alignmentLoop.helpRequestedMemberIds.length
                ? 'The shared post-date picture points toward concierge help or recovery instead of another-date momentum.'
                : dossier.plan.alignmentLoop.mutualSecondDateReady
                  ? 'Both members privately landed on another-date interest, so a low-pressure second-date bridge is now truthful.'
                  : dossier.plan.alignmentLoop.oneSidedInterest
                    ? 'The private follow-through is asymmetric, so operator language should stay neutral instead of presenting a clean mutual green light.'
                    : dossier.plan.alignmentLoop.waitingOnMemberIds.length
                      ? 'At least one member still has not saved a private post-date outcome, so mutual next-step guidance is not settled yet.'
                      : dossier.plan.alignmentLoop.status === 'graceful_close_ready'
                        ? 'The mutual follow-through points toward a calm close rather than another date.'
                        : dossier.plan.alignmentLoop.status === 'mutual_not_sure'
                          ? 'Both members are still in a soft-hold zone, so the next move should keep pressure low.'
                          : 'The mutual post-date alignment summary is available for this match.'}
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {dossier.plan.alignmentLoop.memberStates.map((state) => (
              <div
                key={`${state.memberId}-${state.respondedAt ?? state.viewedAt ?? state.status}-alignment`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <p className="text-sm font-semibold text-slate-900">{state.memberName}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {formatOutcomeResolutionLabel(state.status)}
                  {state.intent ? ` · ${formatOutcomeResolutionLabel(state.intent)}` : ''}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Viewed {state.viewedAt ? new Date(state.viewedAt).toLocaleString() : 'not yet'}
                </p>
                {state.respondedAt ? (
                  <p className="text-xs text-slate-500">
                    Responded {new Date(state.respondedAt).toLocaleString()}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {dossier.plan?.nextStepLoop ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Next-step alignment / second-date or closure
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {formatNextStepLabel(dossier.plan.nextStepLoop.status)}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {dossier.plan.nextStepLoop.status === 'ready_for_second_date_proposal'
              ? 'The shared next-step loop supports a low-pressure second-date proposal and at least one member explicitly wants help shaping it.'
              : dossier.plan.nextStepLoop.status === 'second_date_possible'
                ? 'The shared next-step loop supports another date, but it still needs a gentle, non-assumptive approach.'
                : dossier.plan.nextStepLoop.status === 'keep_it_light_for_now'
                  ? 'The shared next-step loop says the match should stay lighter for now instead of forcing a more committed push.'
                  : dossier.plan.nextStepLoop.status === 'waiting_on_more_time'
                    ? 'The shared next-step loop still needs time, so concierge should leave room instead of chasing immediate clarity.'
                    : dossier.plan.nextStepLoop.status === 'graceful_close_recommended'
                      ? 'The shared next-step loop points toward a respectful close rather than more momentum.'
                      : dossier.plan.nextStepLoop.status === 'concierge_follow_up_available'
                        ? 'The shared next-step loop points toward concierge help, support, or recovery instead of a clean do-it-yourself decision.'
                        : dossier.plan.nextStepLoop.status === 'safety_follow_up_active'
                          ? 'The shared next-step loop is support-first, so any follow-up should stay private and member-led.'
                          : dossier.plan.nextStepLoop.status === 'conversation_closed'
                            ? 'The next-step workflow is no longer active because the match is no longer live.'
                            : 'The next-step workflow is not active yet for this match.'}
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {dossier.plan.nextStepLoop.memberStates.map((state) => (
              <div
                key={`${state.memberId}-${state.respondedAt ?? state.viewedAt ?? state.intent ?? state.memberName}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <p className="text-sm font-semibold text-slate-900">{state.memberName}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {state.intent
                    ? formatNextStepLabel(state.intent)
                    : 'No private next-step choice saved'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Viewed {state.viewedAt ? new Date(state.viewedAt).toLocaleString() : 'not yet'}
                </p>
                {state.respondedAt ? (
                  <p className="text-xs text-slate-500">
                    Responded {new Date(state.respondedAt).toLocaleString()}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        {dossier.members.map((participant) => (
          <button
            key={participant.id}
            type="button"
            onClick={() => onSelectMember?.(participant.id)}
            className={[
              'rounded-xl border p-3 text-left',
              selectedMemberId === participant.id
                ? 'border-[var(--verami-color-primary)] bg-[color:rgba(20,184,166,0.08)]'
                : 'border-slate-200 bg-slate-50',
            ].join(' ')}
          >
            <p className="text-sm font-semibold text-slate-900">{participant.displayName}</p>
            <p className="mt-1 text-xs text-slate-600">
              {participant.verificationLabel} · {participant.membershipTier.replaceAll('_', ' ')}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {[participant.city, participant.state].filter(Boolean).join(', ') ||
                'Location not saved'}
            </p>
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Why they were matched
          </p>
          <ul className="mt-2 space-y-1 text-sm text-slate-700">
            {(whyMatched.length
              ? whyMatched
              : (member?.relationshipProfile.summaryBullets ?? [])
            ).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Conversation state
          </p>
          <div className="mt-2 space-y-1 text-sm text-slate-700">
            <p>
              {dossier.conversation.reciprocalExchange
                ? 'Reciprocal exchange is visible.'
                : 'Still one-sided or not started.'}
            </p>
            <p>
              {dossier.conversation.lastMessage
                ? `Last message came from ${dossier.conversation.lastMessage.senderName}.`
                : 'No visible message history yet.'}
            </p>
            {dossier.conversation.lastMessage ? (
              <p className="text-xs text-slate-500">{dossier.conversation.lastMessage.text}</p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Plan
          </p>
          <div className="mt-2 space-y-1 text-sm text-slate-700">
            {dossier.plan ? (
              <>
                <p>{dossier.plan.activity ?? 'Plan activity still fuzzy'}</p>
                <p>{dossier.plan.venue ?? 'Venue still fuzzy'}</p>
                <p>
                  {dossier.plan.startsAt
                    ? new Date(dossier.plan.startsAt).toLocaleString()
                    : 'Time still fuzzy'}
                </p>
                <p>Updated {new Date(dossier.plan.updatedAt).toLocaleString()}</p>
                <p>{dossier.plan.feedbacks.length} private reflection(s)</p>
              </>
            ) : (
              <p>No plan is confirmed yet.</p>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Date Stakes
          </p>
          <div className="mt-2 space-y-1 text-sm text-slate-700">
            {dossier.dateStake ? (
              <>
                <p>{formatStatusLabel(dossier.dateStake.status)}</p>
                <p>
                  ${(dossier.dateStake.amountCents / 100).toFixed(2)} {dossier.dateStake.currency}
                </p>
                <p>Grace window {dossier.dateStake.graceWindowHours}h</p>
              </>
            ) : (
              <p>No active Date Stake record.</p>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Safety visibility
          </p>
          <div className="mt-2 space-y-1 text-sm text-slate-700">
            <p>{dossier.safety.pairReportCount} pair report(s)</p>
            <p>{dossier.safety.openModerationCases} open moderation case(s)</p>
          </div>
        </div>
      </div>

      {followThroughSummary ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Follow-through summary
          </p>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Trajectory so far
              </p>
              <p className="mt-2 text-sm font-semibold text-slate-900">
                {followThroughSummary.trajectory}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {formatStatusLabel(followThroughSummary.primaryStatus)} ·{' '}
                {formatStatusLabel(followThroughSummary.queueBucket)} ·{' '}
                {formatStatusLabel(followThroughSummary.stalenessBucket)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Current friction point
              </p>
              <p className="mt-2 text-sm font-semibold text-slate-900">
                {followThroughSummary.currentFrictionPoint}
              </p>
              <p className="mt-2 text-xs text-slate-500">{followThroughSummary.reasonSummary}</p>
            </div>
          </div>
          <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              Recommended next action
            </p>
            <p className="mt-2 text-sm font-semibold text-slate-900">
              {followThroughSummary.recommendedActionText}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              {formatStatusLabel(followThroughSummary.recommendedAction)}
            </p>
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Safety / trust flags
              </p>
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {(followThroughSummary.safetyFlags.length || followThroughSummary.trustFlags.length
                  ? [...followThroughSummary.safetyFlags, ...followThroughSummary.trustFlags]
                  : ['No extra safety or trust flag is active in the shared summary.']
                ).map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Last meaningful progress
              </p>
              <p className="mt-2 text-sm font-semibold text-slate-900">
                {followThroughSummary.lastMeaningfulEvent}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {followThroughSummary.lastMeaningfulAt
                  ? new Date(followThroughSummary.lastMeaningfulAt).toLocaleString()
                  : 'No saved follow-through timestamp yet'}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {dossier.plan?.feedbacks.length ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Private reflections on file
          </p>
          <div className="mt-2 grid gap-2 md:grid-cols-2">
            {dossier.plan.feedbacks.map((feedback) => (
              <div
                key={`${feedback.memberId ?? feedback.memberName}-${feedback.submittedAt}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <p className="text-sm font-semibold text-slate-900">{feedback.memberName}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {feedback.followUpInterest ? `Follow-up ${feedback.followUpInterest}. ` : ''}
                  {typeof feedback.connection === 'number'
                    ? `Connection ${feedback.connection}/5. `
                    : ''}
                  {typeof feedback.feltSafe === 'number' ? `Safety ${feedback.feltSafe}/5.` : ''}
                </p>
                {feedback.notes ? (
                  <p className="mt-1 text-xs text-slate-500">{feedback.notes}</p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}
