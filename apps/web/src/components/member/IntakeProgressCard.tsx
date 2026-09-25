import { Link } from "react-router-dom";
import type { Step } from "../StepIndicator";
import type { IntakeProgressModel } from "../../lib/memberJourney";

type IntakeProgressCardProps = {
  model: IntakeProgressModel;
  className?: string;
  onStepChange?: (step: Step) => void;
};

export function IntakeProgressCard({ model, className = "", onStepChange }: IntakeProgressCardProps) {
  return (
    <article
      className={[
        "rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]",
        className,
      ]
        .join(" ")
        .trim()}
    >
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">{model.title}</h2>
        <p className="max-w-3xl text-sm text-slate-600">{model.summary}</p>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Current step</p>
          <p className="mt-2 text-sm font-semibold text-slate-900">{model.currentStepLabel}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Progress</p>
          <p className="mt-2 text-sm font-semibold text-slate-900">{model.progressLabel}</p>
          <p className="mt-1 text-xs text-slate-600">{model.completionLabel}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Resume later</p>
          <p className="mt-2 text-sm text-slate-700">{model.resumeLabel}</p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {model.steps.map((step) => (
          <Link
            key={step.id}
            to={step.path}
            aria-label={`Open ${step.title}`}
            aria-current={step.status === "current" ? "step" : undefined}
            onClick={onStepChange ? (event) => { event.preventDefault(); onStepChange(step); } : undefined}
            className={[
              "rounded-2xl border p-4 transition hover:border-brand-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600",
              step.status === "current"
                ? "border-[var(--verami-color-primary)] bg-[rgba(79,70,229,0.06)]"
                : "border-slate-200 bg-slate-50",
            ].join(" ")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-900">{step.title}</p>
              <div className="flex flex-wrap gap-1.5">
                <span
                  className={[
                    "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    step.required ? "bg-slate-200 text-slate-700" : "bg-emerald-100 text-emerald-700",
                  ].join(" ")}
                >
                  {step.required ? "Required" : "Optional"}
                </span>
                {step.status === "current" ? (
                  <span className="rounded-full bg-[var(--verami-color-primary)] px-2 py-0.5 text-[11px] font-semibold text-white">
                    Current
                  </span>
                ) : step.status === "complete" ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    Earlier step
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                    Up next
                  </span>
                )}
              </div>
            </div>
            <p className="mt-2 text-sm text-slate-700">{step.description}</p>
            <p className="mt-2 text-xs text-slate-500">{step.note}</p>
          </Link>
        ))}
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">After this</p>
        <p className="mt-1 text-sm text-slate-700">{model.afterCompletion}</p>
      </div>
    </article>
  );
}
