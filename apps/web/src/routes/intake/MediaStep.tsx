import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { useSession } from "../../hooks/useSession";
import {
  createIdAgeCheckSession,
  createSelfieSession,
  fetchIdentityStatus,
  type IdentityStatusResponse,
} from "../../api/identity";
import { QRCodeSVG } from "qrcode.react";
import { intakeSteps } from "../../config/intakeSteps";

export function MediaStep() {
  const navigate = useNavigate();
  const {
    draft,
    updateDraft,
    validateSection,
    setCurrentStep,
    saveDraft,
    saving,
    validationErrors,
    fieldErrors,
  } = useIntakeWizard();
  const currentIndex = intakeSteps.findIndex((step) => step.id === "media");
  const previous = intakeSteps[currentIndex - 1];
  const next = intakeSteps[currentIndex + 1];
  const photoError = fieldErrors["media.photos"] ?? Object.entries(fieldErrors).find(([key]) => key.startsWith("media.photos."))?.[1];
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const [identityStatus, setIdentityStatus] = useState<IdentityStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [selfieSession, setSelfieSession] = useState<{ token: string; captureUrl: string } | null>(null);
  const [idAgeCheckSession, setIdAgeCheckSession] = useState<{ token: string; captureUrl: string } | null>(null);
  const [creatingSession, setCreatingSession] = useState(false);
  const [creatingIdSession, setCreatingIdSession] = useState(false);
  const [selfieError, setSelfieError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const loadStatus = async () => {
      try {
        const data = await fetchIdentityStatus(userId);
        if (!cancelled) {
          setIdentityStatus(data);
          setStatusError(null);
        }
      } catch {
        if (!cancelled) {
          setStatusError("Unable to refresh selfie status. We'll keep trying in the background.");
        }
      }
    };
    loadStatus();
    const intervalId = window.setInterval(loadStatus, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [userId]);

  useEffect(() => {
    if (identityStatus?.selfieStatus === "approved") {
      setSelfieSession(null);
    }
  }, [identityStatus?.selfieStatus]);

  useEffect(() => {
    if (identityStatus?.idAgeCheck?.status === "passed") {
      setIdAgeCheckSession(null);
    }
  }, [identityStatus?.idAgeCheck?.status]);

  const selfieStatus = identityStatus?.selfieStatus ?? "none";
  const selfieStatusLabel = useMemo(() => {
    switch (selfieStatus) {
      case "approved":
        return "Approved";
      case "pending":
        return "Pending review";
      case "needs_manual_review":
        return "Pending review";
      case "rejected":
        return "Needs another selfie";
      case "uploading":
        return "Uploading";
      default:
        return "Not started";
    }
  }, [selfieStatus]);

  const selfieStatusClass = useMemo(() => {
    switch (selfieStatus) {
      case "approved":
        return "bg-emerald-100 text-emerald-800";
      case "pending":
        return "bg-amber-100 text-amber-800";
      case "needs_manual_review":
        return "bg-amber-100 text-amber-800";
      case "rejected":
        return "bg-red-100 text-red-700";
      default:
        return "bg-slate-200 text-slate-700";
    }
  }, [selfieStatus]);

  const ageGate = identityStatus?.ageGate;
  const ageGateEnabled = Boolean(ageGate?.enabled);
  const ageGateBucket = ageGate?.bucket ?? null;
  const ageGateBlocked = ageGate?.blocked ?? false;
  const idAgeCheck = identityStatus?.idAgeCheck;
  const idAgeCheckPassed = idAgeCheck?.status === "passed";
  const requiresIdAgeCheck = Boolean(ageGateEnabled && ageGate?.requiresIdAgeCheck && !idAgeCheckPassed);
  const canContinue = !ageGateEnabled || ageGateBucket === "likely_adult" || idAgeCheckPassed;

  const formattedSelfieReason = useMemo(() => {
    if (!identityStatus?.selfieReviewReason) {
      return null;
    }
    const reason = identityStatus.selfieReviewReason.trim().toLowerCase();
    if (reason === "resolution_too_low") {
      return "Image resolution was too low. Please retake in good lighting and keep your face close to the camera.";
    }
    if (reason === "too_dark") {
      return "Image was too dark. Please retake in brighter lighting.";
    }
    if (reason === "too_bright") {
      return "Image was too bright. Please retake in softer lighting.";
    }
    if (reason === "low_contrast") {
      return "Image contrast was too low. Please retake with your face clearly lit.";
    }
    if (reason === "blurry") {
      return "Image was blurry. Hold still and retake.";
    }
    return identityStatus.selfieReviewReason.replace(/_/g, " ");
  }, [identityStatus?.selfieReviewReason]);

  const handleCreateSelfieSession = useCallback(async () => {
    if (!userId) {
      setSelfieError("Please sign in again to start a selfie session.");
      return;
    }
    setCreatingSession(true);
    setSelfieError(null);
    try {
      const session = await createSelfieSession(userId);
      setSelfieSession({ token: session.token, captureUrl: session.captureUrl });
    } catch (error) {
      console.error(error);
      setSelfieError("We couldn't start a selfie session. Try again in a moment.");
    } finally {
      setCreatingSession(false);
    }
  }, [userId]);

  const handleCreateIdAgeCheckSession = useCallback(async () => {
    if (!userId) {
      setSelfieError("Please sign in again to continue with the ID check.");
      return;
    }
    setCreatingIdSession(true);
    setSelfieError(null);
    try {
      const response = await createIdAgeCheckSession(userId);
      if ("alreadyVerified" in response) {
        setIdAgeCheckSession(null);
        return;
      }
      setIdAgeCheckSession({ token: response.token, captureUrl: response.captureUrl });
    } catch (error) {
      console.error(error);
      setSelfieError("We couldn't start an ID check session. Try again in a moment.");
    } finally {
      setCreatingIdSession(false);
    }
  }, [userId]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("media")) return;
    if (!canContinue) {
      setSelfieError(
        requiresIdAgeCheck
          ? "Please complete the ID age check before continuing."
          : ageGateBucket === "likely_minor"
          ? "Verami is 18+ only. Please complete the safety retry step before continuing."
          : "We need one more selfie check before you continue.",
      );
      return;
    }
    if (next) {
      setCurrentStep(next.id);
      void saveDraft({ background: true });
      navigate(next.path);
    }
  };

  const removePhoto = (index: number) => {
    const nextPhotos = (draft.media.photos ?? []).filter((_, idx) => idx !== index);
    updateDraft("media", { photos: nextPhotos });
  };

  const addPhoto = (value: string) => {
    if (!value.trim()) return;
    updateDraft("media", { photos: [...(draft.media.photos ?? []), value.trim()] });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Let matches meet you</legend>

        <div className="space-y-2">
          <label htmlFor="photoUrl" className="block text-sm font-medium text-slate-700">
            Add photo URL (private until launch)
          </label>
          <div className="flex gap-2">
            <input
              id="photoUrl"
              name="photoUrl"
              type="url"
              placeholder="https://..."
              aria-invalid={photoError ? "true" : undefined}
              className={`flex-1 rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${photoError ? "border-red-500" : "border-slate-300"}`}
            />
            <button
              type="button"
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:border-brand-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              onClick={() => {
                const input = document.getElementById("photoUrl") as HTMLInputElement | null;
                if (!input) return;
                addPhoto(input.value);
                input.value = "";
              }}
            >
              Add
            </button>
          </div>
          <p className="text-xs text-slate-500">Drag-and-drop coming soon. For now share a private link (Google Drive, Dropbox, etc.).</p>
          {photoError && (
            <p className="text-sm text-red-600" role="alert">
              {photoError}
            </p>
          )}
          <ul className="space-y-2">
            {(draft.media.photos ?? []).map((photo, index) => (
              <li key={photo} className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-sm">
                <span className="truncate text-slate-600" title={photo}>
                  {photo}
                </span>
                <button
                  type="button"
                  onClick={() => removePhoto(index)}
                  className="text-sm font-medium text-brand-600 hover:text-brand-700"
                >
                  Remove
                </button>
              </li>
            ))}
            {!(draft.media.photos ?? []).length && <li className="text-sm text-slate-500">No media added yet.</li>}
          </ul>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          Video checks are requested later in the match flow if needed.
        </div>
      </fieldset>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Quick safety check</h3>
            <p className="text-sm text-slate-600">
              To help keep Verami 18+ and reduce fake profiles, we ask for a quick selfie.
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600">
              <li>Takes ~10 seconds</li>
              <li>Used only to verify eligibility (18+) and authenticity</li>
              <li>Not used for matching</li>
              <li>Not shown on your profile</li>
            </ul>
          </div>
          <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${selfieStatusClass}`}>
            {selfieStatusLabel}
          </span>
        </div>
        <p className="text-xs text-slate-500">Good lighting, no sunglasses, face centered.</p>
        {statusError && <p className="text-sm text-amber-600">{statusError}</p>}
        {ageGateEnabled && ageGateBucket === "unsure" && !requiresIdAgeCheck && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h4 className="text-base font-semibold text-slate-900">Let&apos;s try that again</h4>
            <p className="text-sm text-slate-700">We couldn&apos;t confirm eligibility from that selfie.</p>
            <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">
              <li>Remove hats/sunglasses</li>
              <li>Face the camera straight on</li>
            </ul>
            <button
              type="button"
              onClick={handleCreateSelfieSession}
              disabled={!userId || creatingSession}
              className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {creatingSession ? "Generating..." : "Retake selfie"}
            </button>
          </div>
        )}
        {ageGateEnabled && ageGateBucket === "likely_minor" && !requiresIdAgeCheck && (
          <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
            <h4 className="text-base font-semibold text-slate-900">Verami is 18+</h4>
            <p className="text-sm text-slate-700">We couldn&apos;t confirm that you&apos;re 18+.</p>
            {!ageGateBlocked && (
              <p className="text-xs text-slate-600">
                If you think this is a mistake, you can try one more selfie in better lighting.
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              {!ageGateBlocked && (
                <button
                  type="button"
                  onClick={handleCreateSelfieSession}
                  disabled={!userId || creatingSession}
                  className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {creatingSession ? "Generating..." : "Try again"}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate("/")}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-400"
              >
                Exit
              </button>
            </div>
          </div>
        )}
        {requiresIdAgeCheck && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h4 className="text-base font-semibold text-slate-900">One more quick step</h4>
            <p className="text-sm text-slate-700">
              To keep Verami 18+, we need a little more confirmation.
            </p>
            <p className="text-xs text-slate-600">
              Capture your ID and a quick selfie. This is used only for eligibility (18+) and authenticity.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleCreateIdAgeCheckSession}
                disabled={!userId || creatingIdSession}
                className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {creatingIdSession ? "Generating..." : "Start ID check"}
              </button>
            </div>
            {idAgeCheckSession && (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-white bg-white p-4 text-center shadow-sm">
                <QRCodeSVG value={idAgeCheckSession.captureUrl} size={180} />
                <p className="text-sm text-slate-600">Scan to continue the ID check on your phone.</p>
                <a
                  href={idAgeCheckSession.captureUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-semibold text-brand-600 hover:text-brand-700"
                >
                  Open ID check link
                </a>
              </div>
            )}
          </div>
        )}
        {idAgeCheck?.status === "passed" && (
          <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            Thanks. Your ID age check passed and you can continue.
          </p>
        )}
        {idAgeCheck?.status === "failed" && (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            We couldn&apos;t confirm 18+ eligibility from the ID check.
          </p>
        )}
        {selfieStatus === "rejected" && formattedSelfieReason && (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            Last review: {formattedSelfieReason}
          </p>
        )}
        {selfieStatus === "approved" ? (
          <p className="text-sm text-emerald-700">Thanks! Your selfie is approved - you're ready for concierge invitations.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleCreateSelfieSession}
                disabled={!userId || creatingSession}
                className="inline-flex items-center rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {creatingSession ? "Generating..." : "Generate QR code"}
              </button>
              <p className="text-xs text-slate-500">
                QR codes expire after 15 minutes. You can generate a new one anytime.
              </p>
            </div>
            {selfieSession && (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-white bg-white p-4 text-center shadow-sm">
                <QRCodeSVG value={selfieSession.captureUrl} size={180} />
                <p className="text-sm text-slate-600">Open your phone camera and scan the QR to launch the capture page.</p>
                <a
                  href={selfieSession.captureUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-semibold text-brand-600 hover:text-brand-700"
                >
                  Open capture link
                </a>
              </div>
            )}
            <p className="text-xs text-slate-500">
              Leave this page open. We'll refresh the status automatically once your selfie is uploaded and reviewed.
            </p>
          </div>
        )}
        {selfieError && (
          <p className="text-sm text-red-600" role="alert">
            {selfieError}
          </p>
        )}
      </section>

      {validationErrors.media && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.media}
        </p>
      )}

      <WizardNavigation
        onBack={previous ? () => { setCurrentStep(previous.id); navigate(previous.path); } : undefined}
        backLabel={previous ? `Back to ${previous.title}` : "Back"}
        onNext={() => undefined}
        nextLabel={next ? `Continue to ${next.title}` : "Continue"}
        onSave={() => saveDraft()}
        saving={saving}
        disableNext={!canContinue}
      />
    </form>
  );
}
