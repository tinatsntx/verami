import { useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { launchCopy } from "../../content/launchCopy";
import { isTexasLocation, isTexasState } from "../../lib/launchRegion";
import { buildStaticMemberJourney } from "../../lib/memberJourney";
import { WaitlistForm } from "./WaitlistForm";
import "../../styles/warm-spark.css";

export function WaitlistPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const source = params.get("source") === "landing" ? "landing" : "app";
  const zip = useMemo(() => {
    const value = params.get("zip")?.trim() ?? "";
    return /^\d{5}$/.test(value) ? value : null;
  }, [params]);
  const state = useMemo(() => (isTexasState(params.get("state")) ? "TX" : null), [params]);
  const launchGateParams = new URLSearchParams();
  if (zip) {
    launchGateParams.set("zip", zip);
  }
  if (state) {
    launchGateParams.set("state", state);
  }
  const launchGateQuery = launchGateParams.toString();
  const launchGatePath = launchGateQuery ? `/launch-gate?${launchGateQuery}` : "/launch-gate";
  const hasTexasEvidence = isTexasLocation({ state, zip });

  if (hasTexasEvidence) {
    return (
      <main className="warm-spark spark-waitlist min-h-screen px-4 py-10 sm:px-8">
        <div className="spark-entry-panel mx-auto flex w-full max-w-3xl flex-col gap-6 bg-white p-8 sm:p-12">
          <span className="inline-flex w-fit items-center rounded-full border border-brand-200 bg-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-700">
            Texas public beta
          </span>
          <h1 className="text-3xl font-semibold text-slate-900">Texas access is open statewide.</h1>
          <p className="text-sm text-slate-600 sm:text-base">
            Continue through the launch gate to register or sign in. We’ll re-check your location and send you to the
            right next step.
          </p>
          <button
            type="button"
            className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
            onClick={() => navigate(launchGatePath)}
          >
            Continue to Texas access
          </button>
        </div>
      </main>
    );
  }

  const journey = buildStaticMemberJourney({
    title: "Where the waitlist fits",
    summary:
      "The waitlist is for people outside Texas. When Verami opens in your area, the next handoff is verification, profile signal, curated matches, planning, and safety support.",
    currentStepId: "join",
    attentionStepIds: ["join"],
    nextAction: {
      label: "Return to launch gate",
      detail: "Re-check Texas access anytime without losing your place on the waitlist.",
      href: launchGatePath,
    },
    customSummaries: {
      join: "Your place is saved for a future opening or a change in access status.",
    },
  });

  return (
    <main className="warm-spark spark-waitlist min-h-screen px-4 py-10 sm:px-8">
      <div className="spark-entry-panel mx-auto flex w-full max-w-3xl flex-col gap-8 bg-white p-8 sm:p-12">
        <Link to="/launch-gate" aria-label="Verami home" className="inline-flex w-fit min-h-11 items-center gap-2">
          <img src="/media/verami/verami_logo_mark.svg" alt="" className="h-9 w-9" />
          <span className="text-xl font-semibold text-brand-900">verami</span>
        </Link>
        <div className="space-y-3">
          <h1 className="text-3xl font-semibold text-slate-900">{launchCopy.waitlist.header.title}</h1>
          <p className="text-sm text-slate-600 sm:text-base">{launchCopy.waitlist.header.subhead}</p>
          <button
            type="button"
            className="w-fit text-sm font-semibold text-slate-600 underline"
            onClick={() => navigate(launchGatePath)}
          >
            {launchCopy.waitlist.success.secondaryCta}
          </button>
        </div>

        <WaitlistForm source={source} state={state} zip={zip} />
        <details className="spark-next-details">
          <summary>What happens after joining?</summary>
          <div className="mt-4"><MemberJourneyCard model={journey} compact /></div>
        </details>
      </div>
    </main>
  );
}
