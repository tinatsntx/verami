import { useEffect } from "react";

type ToastProps = {
  message: string;
  onClose?: () => void;
  durationMs?: number;
};

const DEFAULT_DURATION_MS = 5000;

export function Toast({ message, onClose, durationMs = DEFAULT_DURATION_MS }: ToastProps) {
  useEffect(() => {
    if (!durationMs) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      onClose?.();
    }, durationMs);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [durationMs, onClose]);

  return (
    <div className="pointer-events-none fixed right-4 top-4 z-50 flex flex-col gap-2">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto flex min-w-[260px] items-start gap-3 rounded-lg bg-white px-4 py-3 text-sm text-slate-900 shadow-lg ring-1 ring-slate-200"
      >
        <p className="flex-1">{message}</p>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-sm font-medium text-brand-700 transition hover:text-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          >
            Dismiss
          </button>
        ) : null}
      </div>
    </div>
  );
}
