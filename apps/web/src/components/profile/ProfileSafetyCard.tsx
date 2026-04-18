import { Link } from "react-router-dom";

type NextAction = {
  key: string;
  title: string;
  detail: string;
  ctaLabel: string;
  ctaPath: string;
};

type ProfileSafetyCardProps = {
  profileReadinessPercent: number;
  verificationComplete: boolean;
  photoCount: number;
  photoLimit: number;
  membershipLabel: string;
  summaryBullet?: string | null;
  nextActions: NextAction[];
};

function readinessTone(profileReadinessPercent: number): string {
  if (profileReadinessPercent >= 85) {
    return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  }
  if (profileReadinessPercent >= 60) {
    return "bg-amber-50 text-amber-700 ring-amber-200";
  }
  return "bg-rose-50 text-rose-700 ring-rose-200";
}

export function ProfileSafetyCard({
  profileReadinessPercent,
  verificationComplete,
  photoCount,
  photoLimit,
  membershipLabel,
  summaryBullet,
  nextActions,
}: ProfileSafetyCardProps) {
  return (
    <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Trust, safety & next steps</h2>
          <p className="mt-1 text-sm text-slate-600">
            Keep your profile accurate, finish trust checks, and use the safety controls on each match if someone feels off.
          </p>
        </div>
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ${readinessTone(
            profileReadinessPercent,
          )}`}
        >
          {profileReadinessPercent}% ready
        </span>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Verification</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {verificationComplete ? "Ready for trust-gated features" : "Still needs attention"}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {verificationComplete
              ? "Phone and selfie review are in place."
              : "Complete phone and selfie checks so chat and trust features stay available."}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Photo lane</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {photoCount} of {photoLimit} photos in use
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Stronger photo coverage gives match curation and chemistry opt-in more to work with.
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current lane</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">{membershipLabel}</p>
          <p className="mt-1 text-xs text-slate-600">
            Upgrade only changes cadence and queue priority. Safety requirements stay the same for everyone.
          </p>
        </div>
      </div>

      {summaryBullet ? (
        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {summaryBullet}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          to="/dashboard/verification"
          className="rounded-xl bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] hover:opacity-95"
        >
          Review verification
        </Link>
        <Link
          to="/dashboard/privacy"
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
        >
          Open privacy controls
        </Link>
        <Link
          to="/membership"
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
        >
          Review membership
        </Link>
      </div>

      {nextActions.length ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Recommended next steps</p>
          {nextActions.map((action) => (
            <div
              key={action.key}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">{action.title}</p>
                <p className="text-xs text-slate-600">{action.detail}</p>
              </div>
              <Link
                to={action.ctaPath}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
              >
                {action.ctaLabel}
              </Link>
            </div>
          ))}
        </div>
      ) : null}

      <p className="mt-4 text-xs text-slate-500">
        Need distance from someone? Use the report tools on each match card, or{" "}
        <a
          href="mailto:support@verami.app?subject=Manual%20block%20request"
          className="font-semibold text-[var(--verami-color-primary)] hover:opacity-80"
        >
          ask support for manual block help
        </a>
        .
      </p>
    </article>
  );
}
