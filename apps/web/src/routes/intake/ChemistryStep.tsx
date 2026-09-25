import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";

import {
  createDashboardChemistryMobileSession,
  fetchDashboardChemistry,
  resetDashboardChemistry,
  type DashboardChemistryModules,
  type DashboardChemistryState,
} from "../../api/dashboard";
import { readErrorEnvelope } from "../../api/errorEnvelope";
import { WizardNavigation } from "../../components/WizardNavigation";
import { markMembershipGateRequired } from "../../lib/postIntakeFlow";

const DEFAULT_CHEMISTRY_MODULES: DashboardChemistryModules = {
  visualAttraction: true,
  styleTrendFit: true,
  premiumPolishCues: true,
  bodyPresentation: false,
};

function formatDateTime(value: string | null): string {
  if (!value) {
    return "Not set";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Not set";
  }
  return parsed.toLocaleString();
}

function formatChemistryStatusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

export function ChemistryStep() {
  const navigate = useNavigate();
  const [chemistry, setChemistry] = useState<DashboardChemistryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [chemistryBusy, setChemistryBusy] = useState(false);
  const [chemistryError, setChemistryError] = useState<string | null>(null);
  const [chemistryNotice, setChemistryNotice] = useState<string | null>(null);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [chemistryModules, setChemistryModules] = useState<DashboardChemistryModules>(DEFAULT_CHEMISTRY_MODULES);
  const [bodyConsentConfirmed, setBodyConsentConfirmed] = useState(false);
  const [selectionEdited, setSelectionEdited] = useState(false);
  const [showBodyConsentModal, setShowBodyConsentModal] = useState(false);
  const [chemistrySessionLink, setChemistrySessionLink] = useState<{
    mobileDeepLink: string;
    mobileWebLink: string;
    expiresAt: string;
  } | null>(null);

  const loadChemistry = useCallback(async () => {
    const payload = await fetchDashboardChemistry();
    setChemistry(payload.chemistry);
    return payload.chemistry;
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setChemistryError(null);
    void loadChemistry()
      .catch((error) => {
        if (active) {
          console.error("intake chemistry fetch failed", error);
          setChemistryError("We couldn't load Chemistry right now. You can skip this for now and continue.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [loadChemistry]);

  useEffect(() => {
    if (!chemistry || selectionEdited) {
      return;
    }
    setChemistryModules({ ...chemistry.modules });
    setSelectedPhotoIds(
      chemistry.selectedPhotoIds.length
        ? [...chemistry.selectedPhotoIds]
        : chemistry.availablePhotos.map((photo) => photo.id),
    );
    setBodyConsentConfirmed(Boolean(chemistry.bodyConsentAt));
  }, [chemistry, selectionEdited]);

  useEffect(() => {
    if (!chemistry || chemistryBusy || chemistry.status !== "pending") {
      return;
    }
    const intervalId = window.setInterval(() => {
      void loadChemistry().catch((error) => {
        console.error("intake chemistry refresh failed", error);
      });
    }, 5000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [chemistry, chemistryBusy, loadChemistry]);

  const selectedPhotoIdSet = useMemo(() => new Set(selectedPhotoIds), [selectedPhotoIds]);
  const chemistryAvailable = chemistry?.enabled ?? false;
  const chemistryHasPhotos = Boolean(chemistry?.availablePhotos.length);
  const selectedAvailablePhotoIds = useMemo(() => {
    if (!chemistry) {
      return [];
    }
    const availablePhotoIdSet = new Set(chemistry.availablePhotos.map((photo) => photo.id));
    return selectedPhotoIds.filter((photoId) => availablePhotoIdSet.has(photoId));
  }, [chemistry, selectedPhotoIds]);
  const chemistrySelectedCount = chemistryHasPhotos ? selectedAvailablePhotoIds.length : chemistry?.selectedPhotoIds.length ?? 0;
  const chemistrySelectionSummaryLabel = chemistryHasPhotos
    ? `${selectedAvailablePhotoIds.length}/${chemistry?.availablePhotos.length ?? 0} selected`
    : chemistrySelectedCount > 0
    ? `${chemistrySelectedCount} previously selected`
    : "0 selected";
  const chemistryActive = Boolean(chemistryAvailable && chemistry?.consentAt && chemistry.status === "ready" && chemistry.hasInsights);
  const chemistryReadyForContinue = !selectionEdited && Boolean(
    chemistrySessionLink || chemistryActive || (chemistryAvailable && chemistry?.consentAt && chemistry.status === "pending"),
  );
  const chemistryCanReset = Boolean(
    chemistryAvailable &&
      chemistry &&
      (chemistry.status === "pending" || chemistry.status === "ready" || chemistry.consentAt),
  );
  const canStartChemistry =
    chemistryAvailable && chemistryHasPhotos && selectedAvailablePhotoIds.length > 0 && !chemistryBusy;

  const goToMembership = useCallback(() => {
    markMembershipGateRequired();
    navigate("/membership?next=%2Fresults");
  }, [navigate]);

  const goToProfile = useCallback(() => {
    navigate("/dashboard/profile");
  }, [navigate]);

  const handlePhotoToggle = (photoId: string) => {
    setSelectionEdited(true);
    setSelectedPhotoIds((current) =>
      current.includes(photoId) ? current.filter((value) => value !== photoId) : [...current, photoId],
    );
  };

  const confirmBodyPresentationConsent = () => {
    setSelectionEdited(true);
    setBodyConsentConfirmed(true);
    setShowBodyConsentModal(false);
    setChemistryModules((current) => ({ ...current, bodyPresentation: true }));
  };

  const handleBodyPresentationChange = (checked: boolean) => {
    if (checked) {
      if (bodyConsentConfirmed || chemistry?.bodyConsentAt) {
        setSelectionEdited(true);
        setChemistryModules((current) => ({ ...current, bodyPresentation: true }));
        return;
      }
      setShowBodyConsentModal(true);
      return;
    }
    setSelectionEdited(true);
    setChemistryModules((current) => ({ ...current, bodyPresentation: false }));
  };

  const handleStartChemistry = useCallback(async () => {
    if (!chemistryAvailable) {
      goToMembership();
      return;
    }
    setChemistryBusy(true);
    setChemistryError(null);
    setChemistryNotice(null);
    try {
      const session = await createDashboardChemistryMobileSession({
        selectedPhotoIds: selectedAvailablePhotoIds,
        modules: chemistryModules,
        bodyPresentationConfirmed:
          chemistryModules.bodyPresentation && (bodyConsentConfirmed || Boolean(chemistry?.bodyConsentAt)),
      });
      setChemistrySessionLink({
        mobileDeepLink: session.mobileDeepLink,
        mobileWebLink: session.mobileWebLink,
        expiresAt: session.expiresAt,
      });
      setChemistryNotice("Your Chemistry choices are saved. Open the scan below to finish turning on Chemistry.");
      await loadChemistry();
      setSelectionEdited(false);
    } catch (error) {
      console.error("intake chemistry session failed", error);
      const envelope = await readErrorEnvelope(error);
      setChemistryError(envelope?.message ?? "We couldn't start Chemistry right now. You can skip this for now and do it later.");
    } finally {
      setChemistryBusy(false);
    }
  }, [
    bodyConsentConfirmed,
    chemistry?.bodyConsentAt,
    chemistryAvailable,
    chemistryModules,
    goToMembership,
    loadChemistry,
    selectedAvailablePhotoIds,
  ]);

  const handleResetChemistry = useCallback(async () => {
    if (!chemistryCanReset) {
      return;
    }
    const confirmed = window.confirm("Delete your current Chemistry insights and start over?");
    if (!confirmed) {
      return;
    }
    setChemistryBusy(true);
    setChemistryError(null);
    setChemistryNotice(null);
    setChemistrySessionLink(null);
    try {
      await resetDashboardChemistry();
      await loadChemistry();
      setSelectionEdited(false);
      setChemistryNotice("Chemistry reset. Choose profile photos and start again whenever you're ready.");
    } catch (error) {
      console.error("intake chemistry reset failed", error);
      const envelope = await readErrorEnvelope(error);
      setChemistryError(envelope?.message ?? "We couldn't reset Chemistry right now. Try again in a moment.");
    } finally {
      setChemistryBusy(false);
    }
  }, [chemistryCanReset, loadChemistry]);

  const handleNext = () => {
    if (chemistryReadyForContinue || !chemistryAvailable) {
      goToMembership();
      return;
    }
    void handleStartChemistry();
  };

  const nextLabel = chemistryReadyForContinue || !chemistryAvailable ? "Continue to membership" : selectionEdited && chemistry?.consentAt ? "Save Chemistry changes" : "Continue with Chemistry";

  if (loading) {
    return <div className="rounded-lg border border-slate-200 bg-white p-6">Loading Chemistry…</div>;
  }

  return (
    <section className="min-w-0 space-y-6 rounded-lg border border-slate-200 bg-white p-3 sm:p-6">
      <header className="space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">Chemistry</h2>
        <p className="text-sm text-slate-700">
          Chemistry helps sharpen curated match drops using the profile photos you choose here. It reads first-pass
          attraction and style fit signals from selected profile photos only. You can skip this for now and finish it
          later from Profile.
        </p>
        <p className="text-xs text-slate-500">
          Verification and selfie-review photos are never used. Chemistry stays additive, internal, exportable, and
          deletable.
        </p>
      </header>

      {chemistryAvailable && chemistry ? (
        <>
          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">Included in Chemistry</p>
                <p className="mt-1 text-xs text-slate-500">
                  This is the standard Chemistry scan used to sharpen curated match drops.
                </p>
              </div>
              <span className="rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                {formatChemistryStatusLabel(chemistry.status)}
              </span>
            </div>
            <ul className="mt-3 space-y-2 text-sm text-slate-700">
              <li>Visual attraction cues: face, grooming, presence, and photo energy.</li>
              <li>Style &amp; trend fit: aesthetic, fashion-forwardness, polish, and vibe.</li>
              <li>Premium / polish cues: broad presentation only, never exact clothing prices.</li>
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-col items-start justify-between gap-3 sm:flex-row">
              <div>
                <p className="text-sm font-semibold text-slate-900">Body / physique presentation</p>
                <p className="mt-1 text-xs text-slate-500">
                  Keep this off by default, or add it with separate consent for broad chemistry presentation cues.
                </p>
              </div>
              <label className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={chemistryModules.bodyPresentation}
                  disabled={chemistryBusy}
                  onChange={(event) => handleBodyPresentationChange(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                Include body presentation
              </label>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">Select profile photos for Chemistry</p>
                <p className="mt-1 text-xs text-slate-500">
                  Only the profile photos checked here can be used for Chemistry.
                </p>
              </div>
              <span className="rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                {chemistrySelectionSummaryLabel}
              </span>
            </div>
            {chemistry.availablePhotos.length ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {chemistry.availablePhotos.map((photo, index) => {
                  const selected = selectedPhotoIdSet.has(photo.id);
                  return (
                    <label
                      key={photo.id}
                      className={`rounded-2xl border p-2 transition ${
                        selected ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="aspect-[4/5] overflow-hidden rounded-xl bg-slate-100">
                        <img
                          src={photo.url}
                          alt={`Chemistry profile option ${index + 1}`}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={chemistryBusy}
                          onChange={() => handlePhotoToggle(photo.id)}
                          className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                        />
                        <span className="text-xs font-semibold text-slate-700">
                          {selected ? "Selected for Chemistry" : "Exclude from Chemistry"}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="mt-3">
                <p className="text-sm text-slate-500">
                  {chemistrySelectedCount > 0
                    ? "Your previous Chemistry photo selection isn't available to edit here right now. Manage profile photos or reset Chemistry to start over."
                    : "No profile photos are available for Chemistry yet. You can skip this for now and add Chemistry later from Profile."}
                </p>
              </div>
            )}
          </section>
        </>
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm text-slate-700">
            Chemistry isn't available for this account right now. You can continue to membership and come back later.
          </p>
        </section>
      )}

      {chemistrySessionLink ? (
        <section className="grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-[180px,1fr]">
          <div className="hidden items-center justify-center rounded-xl border border-slate-200 bg-white p-2 md:flex">
            <QRCodeSVG value={chemistrySessionLink.mobileWebLink} size={168} includeMargin />
          </div>
          <div className="space-y-2 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">Continue Chemistry on your phone</p>
            <p>Tap the button below to finish with your selected photos.</p>
            <div className="flex flex-wrap gap-2">
              <a
                href={chemistrySessionLink.mobileWebLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
              >
                Open Chemistry scan
              </a>
            </div>
            <p className="text-xs text-slate-500">Session expires: {formatDateTime(chemistrySessionLink.expiresAt)}</p>
          </div>
        </section>
      ) : null}

      <div className="grid gap-2 text-xs text-slate-600 sm:grid-cols-2" aria-label="Saved Chemistry settings">
        <p>Status: {chemistry ? formatChemistryStatusLabel(chemistry.status) : "unavailable"}</p>
        <p>Consent captured: {formatDateTime(chemistry?.consentAt ?? null)}</p>
        <p>Saved profile photos: {chemistry?.consentAt ? chemistry.selectedPhotoIds.length : 0}</p>
        <p>Body consent captured: {formatDateTime(chemistry?.bodyConsentAt ?? null)}</p>
      </div>

      {selectionEdited ? <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">You have unsaved Chemistry choices. Use the continue button below to save them.</p> : null}
      {chemistryActive ? (
        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {selectionEdited ? "Your previous Chemistry results are active. Save your choices and finish a new scan to update them." : "Chemistry insights are active and can now help softly rerank curated match drops."}
        </p>
      ) : null}
      {chemistryAvailable && (chemistryCanReset || !chemistryHasPhotos) ? (
        <div className="flex flex-wrap gap-2">
          {chemistryCanReset ? (
            <button
              type="button"
              onClick={() => void handleResetChemistry()}
              disabled={chemistryBusy}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {chemistryBusy ? "Resetting..." : "Redo Chemistry"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={goToProfile}
            disabled={chemistryBusy}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:border-brand-400 hover:text-brand-700"
          >
            Manage in Profile
          </button>
        </div>
      ) : null}
      {chemistryNotice ? <p className="text-sm text-emerald-700">{chemistryNotice}</p> : null}
      {chemistryError ? <p className="text-sm text-rose-600">{chemistryError}</p> : null}
      {chemistryAvailable && chemistryHasPhotos && !selectedPhotoIds.length ? (
        <p className="text-sm text-slate-500">Choose at least one profile photo before continuing with Chemistry.</p>
      ) : null}

      <WizardNavigation
        onBack={() => navigate("/intake/rcfa")}
        backLabel="Back to RCFA"
        disableBack={chemistryBusy}
        onNext={handleNext}
        nextLabel={chemistryBusy ? "Starting..." : nextLabel}
        disableNext={chemistryBusy || (!chemistryReadyForContinue && chemistryAvailable && !canStartChemistry)}
      />
      <button
        type="button"
        onClick={goToMembership}
        disabled={chemistryBusy}
        className="min-h-11 w-full text-sm font-medium text-slate-600 hover:text-brand-700 disabled:opacity-60"
      >
        {selectionEdited ? "Continue without saving changes" : "Skip for now"}
      </button>

      {showBodyConsentModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="intake-chemistry-body-consent-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <h3 id="intake-chemistry-body-consent-title" className="text-lg font-semibold text-slate-900">
              Confirm body / physique presentation consent
            </h3>
            <p className="mt-2 text-sm text-slate-700">
              Body / physique presentation is more sensitive. If you turn this on, Verami may use your selected profile
              photos to estimate broad presentation cues for chemistry matching. We do not infer sensitive traits,
              health, ethnicity, or exact measurements. This can be deleted anytime.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                onClick={() => setShowBodyConsentModal(false)}
              >
                Keep off
              </button>
              <button
                type="button"
                className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-500"
                onClick={confirmBodyPresentationConsent}
              >
                I consent
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
