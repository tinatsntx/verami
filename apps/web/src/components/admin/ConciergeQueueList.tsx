import {
  conciergeQueueBucketLabels,
  type AdminJourneyExperimentSummary,
  type ConciergeQueueCoverage,
  type ConciergeQueueBucket,
  type QueueMatch,
  type QueueMember,
} from '../../lib/conciergeActionability';

type ConciergeQueueListProps = {
  coverage?: ConciergeQueueCoverage | null;
  bucketCounts: Record<ConciergeQueueBucket, number>;
  members: QueueMember[];
  matches: QueueMatch[];
  selectedBucket: ConciergeQueueBucket;
  selectedMemberId?: string | null;
  selectedMatchId?: string | null;
  queueStrategyExperiment?: AdminJourneyExperimentSummary | null;
  onSelectBucket: (bucket: ConciergeQueueBucket) => void;
  onSelectMember: (memberId: string, matchId?: string | null) => void;
  onSelectMatch: (matchId: string) => void;
};

function formatPriority(priority: QueueMember['queueState']['priority']): string {
  if (priority === 'high') {
    return 'High priority';
  }
  if (priority === 'normal') {
    return 'Normal priority';
  }
  return 'Light priority';
}

function formatBucketCountLabel(count: number): string {
  return count === 1 ? '1 item' : `${count} items`;
}

function formatExperimentKeyLabel(key: AdminJourneyExperimentSummary['key']): string {
  if (key === 'concierge_queue_strategy_v1') {
    return 'Concierge queue strategy';
  }
  if (key === 'warm_intro_guidance_v1') {
    return 'Warm intro guidance';
  }
  if (key === 'conversation_reengagement_v1') {
    return 'Conversation re-engagement';
  }
  return 'Proposal assist';
}

function formatExperimentVariantLabel(experiment: AdminJourneyExperimentSummary): string {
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

function formatExperimentOutcomeLabel(value: string | null): string {
  if (!value) {
    return 'No outcome yet';
  }
  return value.replaceAll('.', ' · ').replaceAll('_', ' ');
}

export function ConciergeQueueList({
  coverage,
  bucketCounts,
  members,
  matches,
  selectedBucket,
  selectedMemberId = null,
  selectedMatchId = null,
  queueStrategyExperiment = null,
  onSelectBucket,
  onSelectMember,
  onSelectMatch,
}: ConciergeQueueListProps) {
  const visibleMembers = members.filter((item) => item.queueState.bucket === selectedBucket);
  const visibleMatches = matches.filter((item) => item.queueState.bucket === selectedBucket);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Queue buckets
        </p>
        {queueStrategyExperiment ? (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-800">
              Active queue strategy
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {formatExperimentKeyLabel(queueStrategyExperiment.key)} ·{' '}
              {formatExperimentVariantLabel(queueStrategyExperiment)}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Latest outcome: {formatExperimentOutcomeLabel(queueStrategyExperiment.latestOutcomeType)}
            </p>
          </div>
        ) : null}
        {coverage ? (
          <div
            className={`mt-3 rounded-xl border p-3 ${
              coverage.scanTruncated
                ? 'border-amber-200 bg-amber-50'
                : 'border-emerald-200 bg-emerald-50'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-600">
              Queue coverage
            </p>
            <p className="mt-1 text-xs text-slate-700">
              Showing {coverage.returnedMatches} prioritized{' '}
              {coverage.returnedMatches === 1 ? 'match' : 'matches'} and{' '}
              {coverage.returnedMembers} {coverage.returnedMembers === 1 ? 'member' : 'members'} from{' '}
              {coverage.scannedMatches} scanned of {coverage.totalCandidateMatches} candidate matches.
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              Bucket counts reflect returned items only.
              {coverage.scanTruncated
                ? ` Candidate scanning reached its ${coverage.scanLimit}-match cap.`
                : coverage.returnTruncated
                  ? ` Results are prioritized to ${coverage.matchReturnLimit} matches and ${coverage.memberReturnLimit} members.`
                  : ' The full candidate set is visible.'}
            </p>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-600">
              Queue coverage unavailable
            </p>
            <p className="mt-1 text-xs text-slate-700">
              This backend response predates coverage reporting. Showing {matches.length} returned{' '}
              {matches.length === 1 ? 'match' : 'matches'} and {members.length} returned{' '}
              {members.length === 1 ? 'member' : 'members'}; bucket counts reflect returned items only.
            </p>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {(Object.keys(conciergeQueueBucketLabels) as ConciergeQueueBucket[]).map((bucket) => (
            <button
              key={bucket}
              type="button"
              onClick={() => onSelectBucket(bucket)}
              className={[
                'rounded-md border px-3 py-1.5 text-xs font-semibold',
                selectedBucket === bucket
                  ? 'border-[var(--verami-color-primary)] bg-[color:rgba(20,184,166,0.08)] text-[var(--verami-color-primary)]'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400',
              ].join(' ')}
            >
              {conciergeQueueBucketLabels[bucket]} · {bucketCounts[bucket] ?? 0}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Member queue
          </p>
          <span className="text-xs text-slate-500">
            {formatBucketCountLabel(visibleMembers.length)}
          </span>
        </div>
        <div className="mt-3 space-y-2">
          {visibleMembers.length ? (
            visibleMembers.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectMember(item.id, item.relatedMatchId)}
                className={[
                  'w-full rounded-xl border px-3 py-2 text-left',
                  selectedMemberId === item.id
                    ? 'border-[var(--verami-color-primary)] bg-[color:rgba(20,184,166,0.08)]'
                    : 'border-slate-200 bg-slate-50 hover:border-slate-300',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{item.displayName}</p>
                  <span className="text-xs text-slate-500">
                    {formatPriority(item.queueState.priority)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {item.activeConversationCount} active · {item.pendingPlanCount} planning ·{' '}
                  {item.cooledConversationCount} cooled
                </p>
                <p className="mt-1 text-xs text-slate-500">{item.queueState.reasonSummary}</p>
                {item.followThrough ? (
                  <p className="mt-1 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
                    {item.followThrough.primaryStatus.replaceAll('_', ' ')}
                  </p>
                ) : null}
                {item.warmIntroLoop ? (
                  <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--verami-color-primary)]">
                    {item.warmIntroLoop.label}
                  </p>
                ) : null}
                <p className="mt-2 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
                  {item.queueState.latestAction?.assignedTo
                    ? `Assigned to ${item.queueState.latestAction.assignedTo}`
                    : 'Unassigned'}
                </p>
              </button>
            ))
          ) : (
            <p className="text-sm text-slate-500">No member items match this queue bucket.</p>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Match queue
          </p>
          <span className="text-xs text-slate-500">
            {formatBucketCountLabel(visibleMatches.length)}
          </span>
        </div>
        <div className="mt-3 space-y-2">
          {visibleMatches.length ? (
            visibleMatches.map((item) => (
              <button
                key={item.matchId}
                type="button"
                onClick={() => onSelectMatch(item.matchId)}
                className={[
                  'w-full rounded-xl border px-3 py-2 text-left',
                  selectedMatchId === item.matchId
                    ? 'border-[var(--verami-color-primary)] bg-[color:rgba(20,184,166,0.08)]'
                    : 'border-slate-200 bg-slate-50 hover:border-slate-300',
                ].join(' ')}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{item.label}</p>
                  <span className="text-xs text-slate-500">
                    {formatPriority(item.queueState.priority)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {item.messageCount} messages · {item.planStatus ?? 'no plan'} ·{' '}
                  {item.stakeStatus ?? 'no stake'}
                </p>
                <p className="mt-1 text-xs text-slate-500">{item.queueState.reasonSummary}</p>
                {item.followThrough ? (
                  <p className="mt-1 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
                    {item.followThrough.primaryStatus.replaceAll('_', ' ')}
                  </p>
                ) : null}
                {item.warmIntroLoop ? (
                  <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--verami-color-primary)]">
                    {item.warmIntroLoop.label}
                  </p>
                ) : null}
                <p className="mt-2 text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
                  {item.queueState.latestAction?.assignedTo
                    ? `Assigned to ${item.queueState.latestAction.assignedTo}`
                    : 'Unassigned'}
                </p>
              </button>
            ))
          ) : (
            <p className="text-sm text-slate-500">No match items match this queue bucket.</p>
          )}
        </div>
      </div>
    </div>
  );
}
