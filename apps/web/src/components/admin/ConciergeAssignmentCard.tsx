import {
  conciergeActionStatusLabels,
  type ConciergeActionRecord,
  type ConciergeActionTargetType,
} from "../../lib/conciergeActionability";

type ConciergeAssignmentCardProps = {
  targetType: ConciergeActionTargetType;
  targetLabel: string;
  viewerAdminId: string | null;
  action: ConciergeActionRecord | null;
  actionCount: number;
  onClaim: () => void;
  onStartNew: () => void;
};

export function ConciergeAssignmentCard({
  targetType,
  targetLabel,
  viewerAdminId,
  action,
  actionCount,
  onClaim,
  onStartNew,
}: ConciergeAssignmentCardProps) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Assignment and status
          </p>
          <h3 className="text-lg font-semibold text-slate-900">
            {targetType === "member" ? "Member action owner" : "Match action owner"}
          </h3>
          <p className="text-sm text-slate-600">{targetLabel || "Select a member or match to manage action state."}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onStartNew}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"
          >
            Start new action
          </button>
          <button
            type="button"
            onClick={onClaim}
            disabled={!viewerAdminId}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Claim to me
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Current owner</p>
          <p className="mt-2 text-sm font-semibold text-slate-900">{action?.assignedTo ?? "Unassigned"}</p>
          <p className="mt-1 text-xs text-slate-500">{viewerAdminId ? `Viewer admin ID: ${viewerAdminId}` : "Viewer ID unavailable"}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Current status</p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {action ? conciergeActionStatusLabels[action.status] : "No saved action"}
          </p>
          <p className="mt-1 text-xs text-slate-500">{actionCount} saved action thread(s)</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Last touched</p>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {action?.updatedAt ? new Date(action.updatedAt).toLocaleString() : "Not yet saved"}
          </p>
          <p className="mt-1 text-xs text-slate-500">{action?.summary ?? "Create an action to start the operator trail."}</p>
        </div>
      </div>
    </article>
  );
}
