import { useEffect } from "react";

type ToastVariant = "info" | "success" | "error";

type ToastProps = {
  message: string;
  onClose?: () => void;
  durationMs?: number;
  variant?: ToastVariant;
};

const DEFAULT_DURATION_MS = 5000;

const CONTAINER_STYLES: Record<ToastVariant, string> = {
  info: "bg-white text-slate-900 ring-slate-200",
  success: "bg-emerald-50 text-emerald-900 ring-emerald-200",
  error: "bg-red-50 text-red-900 ring-red-200",
};

const BUTTON_STYLES: Record<ToastVariant, string> = {
  info: "text-brand-700 hover:text-brand-800 focus-visible:outline-brand-500",
  success: "text-emerald-700 hover:text-emerald-800 focus-visible:outline-emerald-500",
  error: "text-red-700 hover:text-red-800 focus-visible:outline-red-500",
};

export function Toast({ message, onClose, durationMs = DEFAULT_DURATION_MS, variant = "info" }: ToastProps) {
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
        className={`pointer-events-auto flex min-w-[260px] items-start gap-3 rounded-lg px-4 py-3 text-sm shadow-lg ring-1 ${CONTAINER_STYLES[variant]}`}
      >
        <p className="flex-1">{message}</p>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className={`rounded-md px-2 py-1 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${BUTTON_STYLES[variant]}`}
          >
            Dismiss
          </button>
        ) : null}
      </div>
    </div>
  );
}
