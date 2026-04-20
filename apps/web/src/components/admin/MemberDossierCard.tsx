import type { MemberDossier, MemberReliabilitySummary } from '../../lib/conciergeActionability';

type MemberDossierCardProps = {
  dossier: MemberDossier;
  reliability: MemberReliabilitySummary | null;
  selectedMatchId?: string | null;
  onSelectMatch?: (matchId: string) => void;
};

function formatMembership(tier: MemberDossier['member']['membershipTier']): string {
  if (tier === 'FREE_CORE') {
    return 'Free Core';
  }
  if (tier === 'FOUNDING') {
    return 'Founding';
  }
  return 'Member';
}

function formatStatusLabel(value: string | null | undefined): string {
  if (!value) {
    return 'Unknown';
  }
  return value
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function MemberDossierCard({
  dossier,
  reliability,
  selectedMatchId = null,
  onSelectMatch,
}: MemberDossierCardProps) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Member dossier
          </p>
          <h3 className="text-lg font-semibold text-slate-900">{dossier.member.displayName}</h3>
          <p className="text-sm text-slate-600">
            {[dossier.member.city, dossier.member.state].filter(Boolean).join(', ') ||
              'Location not saved'}{' '}
            · {formatMembership(dossier.member.membershipTier)} · {dossier.member.verificationLabel}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
            Intake {formatStatusLabel(dossier.member.intakeStatus)}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
            Launch {formatStatusLabel(dossier.member.launchMode)}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
            Face check {formatStatusLabel(dossier.member.faceCheckStatus)}
          </span>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Queue state
          </p>
          <div className="mt-2 space-y-1 text-sm text-slate-700">
            <p>
              {formatStatusLabel(dossier.queueState.bucket)} · {dossier.queueState.priority}{' '}
              priority
            </p>
            <p>{dossier.counts.activeConversationCount} active conversations</p>
            <p>{dossier.counts.pendingPlanCount} live plans or planning threads</p>
            <p>{dossier.counts.pendingReflectionCount} past plans still missing reflection</p>
            <p>{dossier.counts.cooledConversationCount} cooled conversations</p>
            <p>
              {dossier.queueState.latestAction?.assignedTo
                ? `Owner ${dossier.queueState.latestAction.assignedTo}`
                : 'Owner unassigned'}
            </p>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Private reliability
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {reliability?.summary ?? 'Signals are still early.'}
          </p>
          {reliability?.bullets.length ? (
            <ul className="mt-2 space-y-1 text-xs text-slate-600">
              {reliability.bullets.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Relationship profile
          </p>
          <div className="mt-2 space-y-1 text-sm text-slate-700">
            <p>{dossier.relationshipProfile.band.replaceAll('_', ' ')}</p>
            <p>
              Trust {dossier.relationshipProfile.trustScore} · Outcome{' '}
              {dossier.relationshipProfile.outcomeScore}
            </p>
            <p>Overall {dossier.relationshipProfile.overallScore}</p>
          </div>
        </div>
      </div>

      {dossier.followThrough ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Follow-through focus
          </p>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-sm font-semibold text-slate-900">
                {dossier.followThrough.trajectory}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {dossier.followThrough.focusMatchLabel
                  ? `Focus match: ${dossier.followThrough.focusMatchLabel}`
                  : 'No single focus match selected'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-sm font-semibold text-slate-900">
                {dossier.followThrough.currentFrictionPoint}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {dossier.followThrough.recommendedActionText}
              </p>
            </div>
          </div>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Safety / trust flags
              </p>
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {(dossier.followThrough.safetyFlags.length ||
                dossier.followThrough.trustFlags.length
                  ? [...dossier.followThrough.safetyFlags, ...dossier.followThrough.trustFlags]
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
                {dossier.followThrough.lastMeaningfulEvent}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {dossier.followThrough.lastMeaningfulAt
                  ? new Date(dossier.followThrough.lastMeaningfulAt).toLocaleString()
                  : 'No saved follow-through timestamp yet'}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {dossier.flags.length ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {dossier.flags.map((flag) => (
            <span
              key={flag}
              className="rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900"
            >
              {flag}
            </span>
          ))}
        </div>
      ) : null}

      {dossier.relationshipProfile.summaryBullets.length ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Internal summary
          </p>
          <ul className="mt-2 space-y-1 text-sm text-slate-700">
            {dossier.relationshipProfile.summaryBullets.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {dossier.warmIntroLoops.length ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Warm intro loops
          </p>
          <div className="mt-2 space-y-2">
            {dossier.warmIntroLoops.map((loop) => (
              <div
                key={`${loop.matchId}-${loop.label}`}
                className="rounded-lg border border-slate-200 bg-slate-50 p-2"
              >
                <p className="text-sm font-semibold text-slate-900">{loop.partnerName}</p>
                <p className="mt-1 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--verami-color-primary)]">
                  {loop.label}
                </p>
                <p className="mt-1 text-xs text-slate-600">{loop.summary}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Next best actions
          </p>
          <div className="mt-2 space-y-2">
            {dossier.nextBestActions.length ? (
              dossier.nextBestActions.map((action) => (
                <div
                  key={action.key}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-2"
                >
                  <p className="text-sm font-semibold text-slate-900">{action.title}</p>
                  <p className="mt-1 text-xs text-slate-600">{action.detail}</p>
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">No operator action is queued right now.</p>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Recent outcome memory
          </p>
          <div className="mt-2 space-y-2">
            {dossier.recentOutcomeHighlights.length ? (
              dossier.recentOutcomeHighlights.map((item) => (
                <div
                  key={`${item.matchId}-${item.submittedAt}`}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-2"
                >
                  <p className="text-sm font-semibold text-slate-900">{item.partnerName}</p>
                  <p className="mt-1 text-xs text-slate-600">
                    {item.followUpInterest ? `Follow-up: ${item.followUpInterest}. ` : ''}
                    {typeof item.connection === 'number' ? `Connection ${item.connection}/5. ` : ''}
                    {typeof item.feltSafe === 'number' ? `Safety ${item.feltSafe}/5.` : ''}
                  </p>
                  {item.notes ? <p className="mt-1 text-xs text-slate-500">{item.notes}</p> : null}
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">No private post-plan memory is saved yet.</p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Related matches
          </p>
          <span className="text-xs text-slate-500">{dossier.relatedMatches.length} in view</span>
        </div>
        <div className="mt-2 space-y-2">
          {dossier.relatedMatches.length ? (
            dossier.relatedMatches.map((match) => (
              <button
                key={match.matchId}
                type="button"
                onClick={() => onSelectMatch?.(match.matchId)}
                className={[
                  'w-full rounded-lg border px-3 py-2 text-left',
                  selectedMatchId === match.matchId
                    ? 'border-[var(--verami-color-primary)] bg-[color:rgba(20,184,166,0.08)]'
                    : 'border-slate-200 bg-slate-50 hover:border-slate-300',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{match.partnerName}</p>
                  <span className="text-xs text-slate-500">{formatStatusLabel(match.status)}</span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {match.messageCount} messages ·{' '}
                  {match.plan
                    ? match.plan.isPast
                      ? 'Past plan'
                      : formatStatusLabel(match.plan.status)
                    : 'No plan'}
                </p>
                {match.followThrough ? (
                  <p className="mt-1 text-xs text-slate-500">{match.followThrough.reasonSummary}</p>
                ) : null}
                {match.warmIntroLoop ? (
                  <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--verami-color-primary)]">
                    {match.warmIntroLoop.label}
                  </p>
                ) : null}
              </button>
            ))
          ) : (
            <p className="text-sm text-slate-500">No recent matches are tied to this member.</p>
          )}
        </div>
      </div>
    </article>
  );
}
