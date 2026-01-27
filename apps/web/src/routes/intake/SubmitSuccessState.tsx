import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { MembershipActions } from "../../components/MembershipActions";

const formatter = typeof Intl !== "undefined" ? new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
}) : null;

const AUTO_LAUNCH_SECONDS = 3;
const RCFA_ENABLED =
  typeof import.meta !== "undefined" &&
  typeof (import.meta as any).env !== "undefined" &&
  (import.meta as any).env.VITE_FEATURE_RCFA_ENABLED === "1";

export function SubmitSuccessState({ submittedAt }: { submittedAt: string }) {
  const readable = safeFormat(submittedAt);
  const navigate = useNavigate();
  const [autoLaunchEnabled, setAutoLaunchEnabled] = useState(true);
  const [secondsRemaining, setSecondsRemaining] = useState(AUTO_LAUNCH_SECONDS);

  useEffect(() => {
    if (!autoLaunchEnabled) return;
    if (secondsRemaining <= 0) {
      navigate(RCFA_ENABLED ? "/intake/rcfa" : "/concierge?autostart=1&override=1");
      return;
    }
    const timer = window.setTimeout(() => {
      setSecondsRemaining((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [autoLaunchEnabled, secondsRemaining, navigate]);

  return (
    <div
      role="status"
      className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
    >
      <p>
        <strong className="font-semibold">Intake submitted.</strong> We received your answers{readable ? ` on ${readable}` : "."}
      </p>
      <p className="text-emerald-900">
        Our concierge now takes over. The unified profiler above keeps capturing any high-signal gaps, or jump straight into concierge chat when you are ready.
      </p>
      {autoLaunchEnabled ? (
        <p className="text-xs text-emerald-700">
          Launching concierge chat in {secondsRemaining} second{secondsRemaining === 1 ? "" : "s"}...
        </p>
      ) : (
        <p className="text-xs text-emerald-700">Auto-launch paused. You can start chat anytime.</p>
      )}
      <Link
        to={RCFA_ENABLED ? "/intake/rcfa" : "/concierge?autostart=1&override=1"}
        className="inline-flex w-full justify-center rounded-md bg-emerald-600 px-4 py-2 text-center text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 focus:ring-offset-emerald-50"
      >
        {RCFA_ENABLED ? "Continue to the RCFA check-in" : "Launch concierge chat now"}
      </Link>
      <button
        type="button"
        onClick={() => setAutoLaunchEnabled(false)}
        className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
      >
        Stay on this page
      </button>
      <MembershipActions />
    </div>
  );
}

function safeFormat(timestamp: string) {
  if (!formatter) return null;
  try {
    return formatter.format(new Date(timestamp));
  } catch (error) {
    return null;
  }
}


