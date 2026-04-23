import {
  conciergeActionTypeLabels,
  conciergeActionStatusLabels,
  guidedNudgeWorkflowStatusLabels,
  operatorDraftOverrideReasonLabels,
  promptFamilyLabels,
  warmIntroWorkflowStatusLabels,
  type OperatorDraftProvenanceRecord,
  type ConciergeActionRecord,
  type ConciergeActionTimelineEvent,
} from '../../lib/conciergeActionability';

type ConciergeActionTimelineCardProps = {
  history: ConciergeActionRecord[];
  timeline: ConciergeActionTimelineEvent[];
};

function formatEventTitle(event: ConciergeActionTimelineEvent): string {
  if (event.eventType === 'concierge_action.create') {
    return 'Action created';
  }
  if (event.eventType === 'concierge_action.update') {
    return 'Action updated';
  }
  if (event.eventType === 'concierge_intro.viewed') {
    return 'Warm intro viewed';
  }
  if (event.eventType === 'concierge_intro.responded') {
    return 'Warm intro response captured';
  }
  if (event.eventType === 'concierge_intro.help_requested') {
    return 'Warm intro help requested';
  }
  if (event.eventType === 'concierge_intro.mutual_interest') {
    return 'Mutual interest recorded';
  }
  if (event.eventType === 'concierge_intro.opener_ready') {
    return 'Opening move ready';
  }
  if (event.eventType === 'concierge_intro.chat_started') {
    return 'Chat started after intro';
  }
  if (event.eventType === 'concierge_intro.superseded') {
    return 'Warm intro superseded';
  }
  if (event.eventType === 'plan.response_viewed') {
    return 'Plan viewed';
  }
  if (event.eventType === 'plan.response_submitted') {
    return 'Plan response captured';
  }
  if (event.eventType === 'plan.response_help_requested') {
    return 'Plan help requested';
  }
  if (event.eventType === 'plan.response_needs_new_time') {
    return 'Different time requested';
  }
  if (event.eventType === 'plan.response_not_ready') {
    return 'More chat or pause requested';
  }
  if (event.eventType === 'plan.reconfirm_requested') {
    return 'Plan reconfirmation requested';
  }
  if (event.eventType === 'plan.day_of_viewed') {
    return 'Date-day check-in viewed';
  }
  if (event.eventType === 'plan.day_of_still_on') {
    return 'Still-on signal saved';
  }
  if (event.eventType === 'plan.day_of_running_late') {
    return 'Running-late signal saved';
  }
  if (event.eventType === 'plan.day_of_needs_new_time') {
    return 'New-time signal saved';
  }
  if (event.eventType === 'plan.day_of_help_requested') {
    return 'Date-day help requested';
  }
  if (event.eventType === 'plan.day_of_no_show_reported') {
    return 'Possible no-show reported';
  }
  if (event.eventType === 'plan.outcome_viewed') {
    return 'Outcome loop viewed';
  }
  if (event.eventType === 'plan.outcome_submitted') {
    return 'Outcome captured';
  }
  if (event.eventType === 'plan.outcome_second_date_interested') {
    return 'Second-date interest recorded';
  }
  if (event.eventType === 'plan.outcome_not_sure_yet') {
    return 'Not-sure-yet outcome recorded';
  }
  if (event.eventType === 'plan.outcome_graceful_close') {
    return 'Graceful close recorded';
  }
  if (event.eventType === 'plan.outcome_recovery_requested') {
    return 'Outcome recovery requested';
  }
  if (event.eventType === 'plan.outcome_help_requested') {
    return 'Outcome help requested';
  }
  if (event.eventType === 'plan.outcome_safety_flagged') {
    return 'Outcome safety follow-up recorded';
  }
  if (event.eventType === 'next_step.viewed') {
    return 'Next-step loop viewed';
  }
  if (event.eventType === 'next_step.intent_submitted') {
    return 'Next-step choice saved';
  }
  if (event.eventType === 'next_step.second_date_help_requested') {
    return 'Second-date help requested';
  }
  if (event.eventType === 'next_step.keep_light_selected') {
    return 'Keep-it-light path selected';
  }
  if (event.eventType === 'next_step.more_time_selected') {
    return 'More-time path selected';
  }
  if (event.eventType === 'next_step.closure_help_requested') {
    return 'Closure help requested';
  }
  if (event.eventType === 'next_step.concierge_help_requested') {
    return 'Concierge next-step help requested';
  }
  return event.eventType.replaceAll('_', ' ');
}

function formatWorkflowStatusLabel(value: string | null): string | null {
  if (!value) {
    return null;
  }
  if (value in warmIntroWorkflowStatusLabels) {
    return warmIntroWorkflowStatusLabels[value as keyof typeof warmIntroWorkflowStatusLabels];
  }
  if (value in guidedNudgeWorkflowStatusLabels) {
    return guidedNudgeWorkflowStatusLabels[value as keyof typeof guidedNudgeWorkflowStatusLabels];
  }
  return value.replaceAll('_', ' ');
}

function formatDraftProvenance(value: OperatorDraftProvenanceRecord | null): string | null {
  if (!value?.chosenPromptFamily) {
    return null;
  }
  const chosen = promptFamilyLabels[value.chosenPromptFamily] ?? value.chosenPromptFamily;
  if (value.followedSuggestedFamily) {
    return `Draft provenance: followed recommended ${chosen}.`;
  }
  const suggested = value.suggestedPromptFamily
    ? (promptFamilyLabels[value.suggestedPromptFamily] ?? value.suggestedPromptFamily)
    : 'no recorded suggestion';
  const reason = value.overrideReason
    ? ` · ${operatorDraftOverrideReasonLabels[value.overrideReason]}`
    : '';
  return `Draft provenance: overrode ${suggested} with ${chosen}${reason}.`;
}

export function ConciergeActionTimelineCard({
  history,
  timeline,
}: ConciergeActionTimelineCardProps) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Action history
        </p>
        <h3 className="text-lg font-semibold text-slate-900">Timeline and saved threads</h3>
        <p className="text-sm text-slate-600">
          Durable concierge threads plus immutable audit events for the selected target.
        </p>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,0.9fr),minmax(0,1.1fr)]">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Saved action threads
          </p>
          <div className="mt-3 space-y-2">
            {history.length ? (
              history.map((item) => (
                <div key={item.id} className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900">{item.summary}</p>
                    <span className="text-xs text-slate-500">
                      {conciergeActionStatusLabels[item.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {conciergeActionTypeLabels[
                      item.actionType as keyof typeof conciergeActionTypeLabels
                    ] ?? item.actionType}
                    {' · '}
                    {item.assignedTo ? `Assigned to ${item.assignedTo}` : 'Unassigned'}
                    {' · '}
                    {new Date(item.updatedAt).toLocaleString()}
                  </p>
                  {item.workflowStatus ? (
                    <p className="mt-1 text-xs text-slate-500">
                      Workflow: {formatWorkflowStatusLabel(item.workflowStatus)}
                    </p>
                  ) : null}
                  {formatDraftProvenance(item.draftProvenance) ? (
                    <p className="mt-1 text-xs text-slate-500">
                      {formatDraftProvenance(item.draftProvenance)}
                    </p>
                  ) : null}
                  {item.reasonTags.length ? (
                    <p className="mt-1 text-xs text-slate-500">{item.reasonTags.join(', ')}</p>
                  ) : null}
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">No saved concierge actions yet.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Audit timeline
          </p>
          <div className="mt-3 space-y-2">
            {timeline.length ? (
              timeline.map((event) => (
                <div key={event.id} className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900">
                      {formatEventTitle(event)}
                    </p>
                    <span className="text-xs text-slate-500">
                      {new Date(event.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {event.actor}
                    {event.status ? ` · ${conciergeActionStatusLabels[event.status]}` : ''}
                    {event.workflowStatus
                      ? ` · ${formatWorkflowStatusLabel(event.workflowStatus)}`
                      : ''}
                  </p>
                  {event.summary ? (
                    <p className="mt-1 text-xs text-slate-500">{event.summary}</p>
                  ) : null}
                  {formatDraftProvenance(event.draftProvenance) ? (
                    <p className="mt-1 text-xs text-slate-500">
                      {formatDraftProvenance(event.draftProvenance)}
                    </p>
                  ) : null}
                  {event.notes ? (
                    <p className="mt-1 text-xs text-slate-500">{event.notes}</p>
                  ) : null}
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">
                Audit history will appear after the first saved action.
              </p>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
