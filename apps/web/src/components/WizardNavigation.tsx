import clsx from "clsx";
import { useState, type ReactNode } from "react";

export type WizardNavigationProps = {
  onBack?: () => void;
  onNext?: () => void;
  nextLabel?: string;
  backLabel?: string;
  disableBack?: boolean;
  disableNext?: boolean;
  saving?: boolean;
  onSave?: () => void | Promise<void | boolean>;
  saveLabel?: string;
  endSlot?: ReactNode;
};

export function WizardNavigation({
  onBack,
  onNext,
  nextLabel = "Next",
  backLabel = "Back",
  disableBack,
  disableNext,
  saving,
  onSave,
  saveLabel = "Save draft",
  endSlot,
}: WizardNavigationProps) {
  const [saved, setSaved] = useState(false);
  const handleSave = async () => {
    setSaved(false);
    if (await onSave?.() !== false) setSaved(true);
  };
  return (
    <div className="mt-8 flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap gap-2">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className={clsx(
              "min-h-11 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
              disableBack && "cursor-not-allowed opacity-60",
            )}
            disabled={disableBack}
          >
            {backLabel}
          </button>
        )}
        {onSave && (
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="min-h-11 rounded-xl border border-transparent bg-white px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:opacity-60"
          >
            {saving ? "Saving..." : saveLabel}
          </button>
        )}
        {saved && <p role="status" className="w-full text-sm text-slate-600">Progress saved. Use Continue to move to the next step.</p>}
      </div>
      <div className="order-first flex items-center gap-3 sm:order-last">
        {endSlot}
        {onNext && (
          <button
            type="submit"
            onClick={onNext}
            className={clsx(
              "min-h-12 w-full rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 sm:w-auto",
              disableNext && "cursor-not-allowed bg-slate-300 text-slate-500 shadow-none hover:bg-slate-300",
            )}
            disabled={disableNext || saving}
          >
            {nextLabel}
          </button>
        )}
      </div>
    </div>
  );
}
