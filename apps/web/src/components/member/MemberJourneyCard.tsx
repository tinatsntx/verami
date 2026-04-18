import { Link } from "react-router-dom";

import type { MemberJourneyModel, MemberJourneyStepStatus } from "../../lib/memberJourney";

type MemberJourneyCardProps = {
  model: MemberJourneyModel;
  className?: string;
  compact?: boolean;
};

function statusLabel(status: MemberJourneyStepStatus): string {
  if (status === "complete") {
    return "Ready";
  }
  if (status === "attention") {
    return "Needs care";
  }
  return "Coming up";
}

function statusClasses(status: MemberJourneyStepStatus): string {
  if (status === "complete") {
    return "bg-emerald-100 text-emerald-700";
  }
  if (status === "attention") {
    return "bg-amber-100 text-amber-800";
  }
  return "bg-slate-100 text-slate-600";
}

export function MemberJourneyCard({ model, className = "", compact = false }: MemberJourneyCardProps) {
  return (
    <article
      className={[
        "rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]",
        className,
      ]
        .join(" ")
        .trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-900">{model.title}</h2>
          <p className="max-w-3xl text-sm text-slate-600">{model.summary}</p>
        </div>
        {model.nextAction?.href ? (
          <Link
            to={model.nextAction.href}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            {model.nextAction.label}
          </Link>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {model.steps.map((step) => (
          <div
            key={step.id}
            className={[
              "rounded-2xl border p-3 transition",
              step.isCurrent
                ? "border-[var(--verami-color-primary)] bg-[rgba(79,70,229,0.06)]"
                : "border-slate-200 bg-slate-50",
            ].join(" ")}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">{step.shortLabel}</p>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {step.isCurrent ? (
                  <span className="rounded-full bg-[var(--verami-color-primary)] px-2 py-0.5 text-[11px] font-semibold text-white">
                    Current
                  </span>
                ) : null}
                <span className={["rounded-full px-2 py-0.5 text-[11px] font-semibold", statusClasses(step.status)].join(" ")}>
                  {statusLabel(step.status)}
                </span>
              </div>
            </div>
            <p className="mt-2 text-sm font-semibold text-slate-900">{step.label}</p>
            {!compact ? <p className="mt-1 text-xs text-slate-600">{step.summary}</p> : null}
          </div>
        ))}
      </div>

      {model.nextAction?.detail ? (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Next best move</p>
          <p className="mt-1 text-sm text-slate-700">{model.nextAction.detail}</p>
        </div>
      ) : null}
    </article>
  );
}
