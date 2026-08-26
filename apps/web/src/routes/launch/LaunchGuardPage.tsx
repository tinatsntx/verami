import { useLocation, useNavigate } from "react-router-dom";

import { launchCopy } from "../../content/launchCopy";
import {
  hasConfirmedOutsideTexasSignal,
  hasTexasAdmissionSignal,
  isTexasLocation,
  isTexasState,
} from "../../lib/launchRegion";
import { readLaunchGateState } from "../../lib/launchGateStorage";

export function LaunchGuardPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const callbackUrl = params.get("callbackUrl");
  const callbackQueryIndex = callbackUrl?.indexOf("?") ?? -1;
  const callbackParams =
    callbackUrl && callbackUrl.startsWith("/") && callbackQueryIndex >= 0
      ? new URLSearchParams(callbackUrl.slice(callbackQueryIndex + 1))
      : null;
  const zip = [params.get("zip"), callbackParams?.get("zip")]
    .map((value) => value?.trim() ?? "")
    .find((value) => /^\d{5}$/.test(value));
  const state = [params.get("state"), callbackParams?.get("state")]
    .map((value) => value?.trim() ?? "")
    .find((value) => isTexasState(value))
    ? "TX"
    : null;
  const storedLaunchGate = readLaunchGateState();
  const hasTexasEvidence =
    isTexasLocation({ state, zip }) ||
    isTexasState(storedLaunchGate?.verifiedState) ||
    hasTexasAdmissionSignal(storedLaunchGate?.reasonCodes);
  const canOfferWaitlist =
    !hasTexasEvidence &&
    hasConfirmedOutsideTexasSignal(storedLaunchGate?.mode, storedLaunchGate?.reasonCodes);
  const waitlistParams = new URLSearchParams();
  if (zip) {
    waitlistParams.set("zip", zip);
  }
  if (state) {
    waitlistParams.set("state", state);
  }
  const waitlistQuery = waitlistParams.toString();
  const waitlistPath = waitlistQuery ? `/waitlist?${waitlistQuery}` : "/waitlist";
  let callbackUrlWithLocation = callbackUrl;
  if (callbackUrlWithLocation && zip && !/(?:[?&])zip=/.test(callbackUrlWithLocation)) {
    callbackUrlWithLocation = `${callbackUrlWithLocation}${callbackUrlWithLocation.includes("?") ? "&" : "?"}zip=${encodeURIComponent(zip)}`;
  }
  if (callbackUrlWithLocation && state && !/(?:[?&])state=/.test(callbackUrlWithLocation)) {
    callbackUrlWithLocation = `${callbackUrlWithLocation}${callbackUrlWithLocation.includes("?") ? "&" : "?"}state=${encodeURIComponent(state)}`;
  }

  const goToLaunchGate = () => {
    if (callbackUrlWithLocation && callbackUrlWithLocation.startsWith("/")) {
      navigate(`/launch-gate?callbackUrl=${encodeURIComponent(callbackUrlWithLocation)}`, { replace: true });
      return;
    }
    if (zip) {
      const directParams = new URLSearchParams({ zip });
      if (state) {
        directParams.set("state", state);
      }
      navigate(`/launch-gate?${directParams.toString()}`, { replace: true });
      return;
    }
    if (state) {
      navigate(`/launch-gate?state=${encodeURIComponent(state)}`, { replace: true });
      return;
    }
    navigate("/launch-gate", { replace: true });
  };

  return (
    <main className="min-h-screen bg-[var(--verami-color-neutral-light)] px-4 py-10 sm:px-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        <h1 className="text-3xl font-semibold text-slate-900">{launchCopy.guard.title}</h1>
        <p className="text-sm text-slate-600 sm:text-base">
          {canOfferWaitlist ? launchCopy.guard.outsideBody : launchCopy.guard.body}
        </p>
        <button
          type="button"
          className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-700"
          onClick={goToLaunchGate}
        >
          {launchCopy.guard.primaryCta}
        </button>
        {canOfferWaitlist ? (
          <button
            type="button"
            className="w-fit text-sm font-semibold text-slate-600 underline"
            onClick={() => navigate(waitlistPath)}
          >
            {launchCopy.guard.secondaryCta}
          </button>
        ) : null}
      </div>
    </main>
  );
}
