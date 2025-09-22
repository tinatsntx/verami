import clsx from "clsx";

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
            <span
              className={clsx(
                "grid h-7 w-7 place-items-center rounded-full border text-sm font-semibold",
                isActive && "border-brand-600 bg-brand-100 text-brand-700",
                isCompleted && "border-brand-600 bg-brand-600 text-white",
                !isActive && !isCompleted && "border-slate-300 text-slate-500",
              )}
              aria-current={isActive ? "step" : undefined}
            >
              {index + 1}
            </span>
            <div className="flex flex-col">
              <span className={clsx("font-medium", isActive ? "text-brand-700" : "text-slate-600")}>{step.title}</span>
              <span className="text-xs text-slate-500">{step.description}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}