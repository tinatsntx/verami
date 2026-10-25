import clsx from "clsx";
import { Link } from "react-router-dom";

export type Step = { id: string; title: string; description: string; path: string };

export function StepIndicator({ steps, currentStep, onStepChange }: { steps: Step[]; currentStep: string; onStepChange?: (step: Step) => void }) {
  const index = Math.max(0, steps.findIndex((step) => step.id === currentStep));
  return (
    <details key={currentStep} className="group mb-5 rounded-2xl border border-brand-100 bg-white">
      <summary className="cursor-pointer rounded-2xl px-4 py-3 text-sm font-semibold text-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 sm:px-6">
        Viewing {index + 1} of {steps.length} · {steps[index]?.title}
        <span className="ml-2 text-xs font-normal text-slate-500">View steps</span>
        <span className="mt-3 flex gap-1" aria-hidden="true">
          {steps.map((step, position) => (
            <span key={step.id} className={clsx("h-1 flex-1 rounded-full", position <= index ? "bg-brand-600" : "bg-slate-100")} />
          ))}
        </span>
      </summary>
      <ol className="grid gap-1 border-t border-brand-100 p-3 sm:grid-cols-3" aria-label="Progress">
        {steps.map((step, position) => (
          <li key={step.id}>
            <Link to={step.path} aria-current={step.id === currentStep ? "step" : undefined} aria-label={`Go to ${step.title}`}
              onClick={onStepChange ? (event) => { event.preventDefault(); onStepChange(step); } : undefined}
              className={clsx("flex min-h-12 items-center gap-3 rounded-xl p-3 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600", step.id === currentStep ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-50")}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-current text-xs">{position + 1}</span>
              <span className="text-sm font-medium">{step.title}</span>
            </Link>
          </li>
        ))}
      </ol>
    </details>
  );
}
