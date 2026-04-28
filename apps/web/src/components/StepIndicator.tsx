import { CheckIcon } from "@heroicons/react/20/solid";
import clsx from "clsx";
import { Link } from "react-router-dom";

export type Step = {
  id: string;
  title: string;
  description: string;
  path: string;
};

export function StepIndicator({ steps, currentStep }: { steps: Step[]; currentStep: string }) {
  return (
    <ol className="mb-6 flex flex-wrap items-center gap-3 text-sm" aria-label="Progress">
      {steps.map((step, index) => {
        const isActive = step.id === currentStep;
        const isCompleted = steps.findIndex((s) => s.id === currentStep) > index;
        return (
          <li key={step.id} className="flex items-center gap-2">
            <Link
              to={step.path}
              className={clsx(
                "group flex items-center gap-2 rounded-xl px-2 py-1 transition hover:bg-white hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600",
              )}
              aria-current={isActive ? "step" : undefined}
              aria-label={`Go to ${step.title}`}
            >
              <span
                className={clsx(
                  "grid h-7 w-7 shrink-0 place-items-center rounded-full border text-sm font-semibold",
                  isActive && "border-brand-600 bg-brand-100 text-brand-700",
                  isCompleted && "border-emerald-500 bg-emerald-500 text-white",
                  !isActive && !isCompleted && "border-slate-300 text-slate-500",
                )}
              >
                {isCompleted ? <CheckIcon className="h-4 w-4" aria-hidden="true" /> : index + 1}
              </span>
              <span className="flex flex-col">
                <span className={clsx("font-medium", isActive ? "text-brand-700" : "text-slate-600")}>
                  {step.title}
                </span>
                <span className="text-xs text-slate-500">{step.description}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
