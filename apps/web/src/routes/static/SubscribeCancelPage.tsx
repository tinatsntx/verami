import { Link } from "react-router-dom";

import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { buildStaticMemberJourney } from "../../lib/memberJourney";

export function SubscribeCancelPage() {
  const journeyModel = buildStaticMemberJourney({
    title: "Member journey",
    summary:
      "Membership is optional planning infrastructure. If checkout stops, your core account path should still keep moving.",
    currentStepId: "plans",
    completedStepIds: ["join", "verify", "profile", "matches"],
    attentionStepIds: ["plans"],
    nextAction: {
      label: "Return to membership",
      detail: "Restart checkout later if you want more speed, or keep going on Free Core.",
      href: "/membership",
    },
  });

  return (
    <div className="mx-auto max-w-xl space-y-6 px-4 py-10">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Membership</p>
        <h1 className="text-3xl font-bold text-slate-900">Checkout canceled</h1>
        <p className="mt-2 text-base text-slate-600">
          No charges were made. Free Core still works, and you can restart checkout later if you want faster drops,
          higher queue priority, or quicker concierge handling.
        </p>
      </header>
      <MemberJourneyCard model={journeyModel} compact />
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          to="/membership"
          className="inline-flex flex-1 items-center justify-center rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
        >
          Restart checkout
        </Link>
        <Link
          to="/results"
          className="inline-flex flex-1 items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-sm hover:bg-slate-50"
        >
          Continue to matches
        </Link>
      </div>
    </div>
  );
}
