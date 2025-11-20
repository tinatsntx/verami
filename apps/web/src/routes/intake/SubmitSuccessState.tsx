import { Link } from "react-router-dom";

import { MembershipActions } from "../../components/MembershipActions";

const formatter = typeof Intl !== "undefined" ? new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
}) : null;

export function SubmitSuccessState({ submittedAt }: { submittedAt: string }) {
  const readable = safeFormat(submittedAt);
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
      <Link
        to="/concierge?autostart=1"
        className="inline-flex w-full justify-center rounded-md bg-emerald-600 px-4 py-2 text-center text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2 focus:ring-offset-emerald-50"
      >
        Launch concierge chat
      </Link>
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
