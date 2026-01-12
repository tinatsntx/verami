type JobSolicitationModalProps = {
  open: boolean;
  onEdit: () => void;
  onCancel: () => void;
  message?: string;
  onDispute?: () => void;
  disputeBusy?: boolean;
};

export function JobSolicitationModal({
  open,
  onEdit,
  onCancel,
  message,
  onDispute,
  disputeBusy
}: JobSolicitationModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-solicitation-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h3 id="job-solicitation-title" className="text-lg font-semibold text-slate-900">
          Keep it dating-focused
        </h3>
        <p className="mt-2 text-sm text-slate-600">
          {message ??
            "Verami isn't for recruiting, job referrals, or sales networking. Please edit your message to keep it about dating."}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            onClick={onCancel}
          >
            Cancel
          </button>
          {onDispute ? (
            <button
              type="button"
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              onClick={onDispute}
              disabled={disputeBusy}
            >
              {disputeBusy ? "Sending..." : "This is wrong"}
            </button>
          ) : null}
          <button
            type="button"
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
            onClick={onEdit}
          >
            Edit message
          </button>
        </div>
      </div>
    </div>
  );
}
