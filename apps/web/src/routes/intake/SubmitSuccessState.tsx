import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { FEATURE_RCFA_ENABLED } from "../../config/featureFlags";

const formatter =
  typeof Intl !== "undefined"
    ? new Intl.DateTimeFormat(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

const AUTO_LAUNCH_SECONDS = 3;

export function SubmitSuccessState({ submittedAt }: { submittedAt: string }) {
  const readable = safeFormat(submittedAt);
  const navigate = useNavigate();
  const [autoLaunchEnabled, setAutoLaunchEnabled] = useState(true);
  const [secondsRemaining, setSecondsRemaining] = useState(AUTO_LAUNCH_SECONDS);
  const continuePath = FEATURE_RCFA_ENABLED ? "/intake/rcfa" : "/membership?next=%2Fresults";
  const countdownLabel = FEATURE_RCFA_ENABLED
    ? `Starting RCFA in ${secondsRemaining} second${secondsRemaining === 1 ? "" : "s"}...`
    : `Opening membership options in ${secondsRemaining} second${secondsRemaining === 1 ? "" : "s"}...`;
  const continueLabel = FEATURE_RCFA_ENABLED ? "Start RCFA Quick check-in" : "Continue to membership options";

  useEffect(() => {
    if (!autoLaunchEnabled) return;
    if (secondsRemaining <= 0) {
      navigate(continuePath);
      return;
    }
    const timer = window.setTimeout(() => {
      setSecondsRemaining((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [autoLaunchEnabled, continuePath, secondsRemaining, navigate]);

  return (
    <div
      role="status"
      className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
    >
      <p>
        <strong className="font-semibold">Intake submitted.</strong> We received your answers
        {readable ? ` on ${readable}` : "."}
      </p>
      <p className="text-emerald-900">
        {FEATURE_RCFA_ENABLED
          ? "Next up is RCFA Quick check-in: a short, non-diagnostic readiness step that improves curation. After RCFA, Chemistry is available as optional polish before membership options and matches."
          : "Next up is membership options, then your match results."}
      </p>
      {autoLaunchEnabled ? (
        <p className="text-xs text-emerald-700">{countdownLabel}</p>
      ) : (
        <p className="text-xs text-emerald-700">Auto-launch paused. You can continue whenever you're ready.</p>
      )}
      <Link
        to={continuePath}
        className="inline-flex w-full justify-center rounded-md bg-emerald-600 px-4 py-2 text-center text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 focus:ring-offset-emerald-50"
      >
        {continueLabel}
      </Link>
      <button
        type="button"
        onClick={() => setAutoLaunchEnabled(false)}
        className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
      >
        Pause and resume later
      </button>
    </div>
  );
}

function safeFormat(timestamp: string) {
  if (!formatter) return null;
  try {
    return formatter.format(new Date(timestamp));
  } catch {
    return null;
  }
}
