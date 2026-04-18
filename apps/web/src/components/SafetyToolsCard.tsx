type SafetyToolsCardProps = {
  title?: string;
  description: string;
  reportReason?: string;
  reportNotice?: string | null;
  reportBusy?: boolean;
  canReportLastMessage?: boolean;
  supportHref?: string;
  supportLabel?: string;
  className?: string;
  onReportReasonChange?: (value: string) => void;
  onReportProfile?: () => void;
  onReportLastMessage?: () => void;
};

export function SafetyToolsCard({
  title = "Safety tools",
  description,
  reportReason = "UNSAFE_BEHAVIOR",
  reportNotice = null,
  reportBusy = false,
  canReportLastMessage = false,
  supportHref = "mailto:support@verami.app?subject=Manual%20block%20request",
  supportLabel = "Request block help",
  className = "",
  onReportReasonChange,
  onReportProfile,
  onReportLastMessage,
}: SafetyToolsCardProps) {
  const showReportActions = Boolean((onReportProfile || onReportLastMessage) && onReportReasonChange);

  return (
    <section
      className={[
        "space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4",
        className,
      ]
        .join(" ")
        .trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="mt-1 text-sm text-slate-600">{description}</p>
        </div>
        <a
          href={supportHref}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
        >
          {supportLabel}
        </a>
      </div>

      {showReportActions ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <select
            aria-label="Safety report reason"
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
            value={reportReason}
            onChange={(event) => onReportReasonChange?.(event.target.value)}
            disabled={reportBusy}
          >
            <option value="UNSAFE_BEHAVIOR">Unsafe behavior</option>
            <option value="HARASSMENT">Harassment</option>
            <option value="JOB_SOLICITATION">Job solicitation / recruiting / networking</option>
            <option value="NETWORKING_SALES">Networking / sales</option>
          </select>
          {onReportProfile ? (
            <button
              type="button"
              className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              disabled={reportBusy}
              onClick={onReportProfile}
            >
              Report profile
            </button>
          ) : null}
          {onReportLastMessage ? (
            <button
              type="button"
              className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              disabled={reportBusy || !canReportLastMessage}
              onClick={onReportLastMessage}
            >
              Report last message
            </button>
          ) : null}
          {reportNotice ? <span className="text-xs text-slate-500">{reportNotice}</span> : null}
        </div>
      ) : (
        <p className="text-xs text-slate-500">
          Reporting and manual block support stay separate from compatibility and never change your match ranking.
        </p>
      )}
    </section>
  );
}
