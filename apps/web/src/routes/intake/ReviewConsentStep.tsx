import { FormEvent, useMemo } from "react";
import { useNavigate } from "react-router-dom";

import { WizardNavigation } from "../../components/WizardNavigation";
import { FEATURE_RCFA_ENABLED } from "../../config/featureFlags";
import { intakeSteps } from "../../config/intakeSteps";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { SubmitErrorState } from "./SubmitErrorState";
import { SubmitSuccessState } from "./SubmitSuccessState";

export function ReviewConsentStep() {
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
    submitDraft,
    submitStatus,
    submitResult,
    submitError,
    submitRetryable,
  } = useIntakeWizard();
  const currentIndex = intakeSteps.findIndex((step) => step.id === "review");
  const previous = intakeSteps[currentIndex - 1];
  const canSubmit = Boolean(draft.review.matchmakingConsent && draft.review.verificationConsent);
  const locationLabel = useMemo(() => {
    const parts = [draft.location.city, draft.location.postalCode].filter(Boolean);
    return parts.length ? parts.join(", ") : "-";
  }, [draft.location.city, draft.location.postalCode]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("review")) return;
    await submitDraft();
  };

  if (submitStatus === "success" && submitResult) {
    return (
      <section className="space-y-4">
        <section className="space-y-3 rounded-lg border border-brand-200 bg-brand-50 p-4">
          <h2 className="text-lg font-semibold text-brand-900">After you submit</h2>
          {FEATURE_RCFA_ENABLED ? (
            <p className="text-sm text-brand-800">
              The next readiness step is RCFA Quick check-in: 44 one-at-a-time prompts that help improve curation.
              This is non-diagnostic. After RCFA, Chemistry is available as optional photo-based polish before
              membership and matches.
            </p>
          ) : (
            <p className="text-sm text-brand-800">
              After profile setup, you'll move into membership and your first curated introductions.
            </p>
          )}
          <p className="text-xs text-brand-700">You can submit now, pause, and resume the next step later if needed.</p>
        </section>
        <SubmitSuccessState submittedAt={submitResult.submittedAt} />
      </section>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <section className="space-y-3 rounded-lg border border-brand-200 bg-brand-50 p-4">
        <h2 className="text-lg font-semibold text-brand-900">After you submit</h2>
        {FEATURE_RCFA_ENABLED ? (
          <p className="text-sm text-brand-800">
            The next readiness step is RCFA Quick check-in: 44 one-at-a-time prompts that help improve curation. This
            is non-diagnostic. After RCFA, Chemistry is available as optional photo-based polish before membership and matches.
          </p>
        ) : (
          <p className="text-sm text-brand-800">
            After profile setup, you'll move into membership and your first curated introductions.
          </p>
        )}
        <p className="text-xs text-brand-700">You can submit now, pause, and resume the next step later if needed.</p>
      </section>

      {submitStatus === "error" && submitError && (
        <SubmitErrorState
          message={submitError}
          onRetry={submitRetryable ? () => void submitDraft() : undefined}
        />
      )}

      <section className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
        <h2 className="text-lg font-semibold text-slate-900">Quick review</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Name</dt>
            <dd className="text-sm text-slate-800">{draft.basics.displayName || "-"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Intent</dt>
            <dd className="text-sm capitalize text-slate-800">{draft.basics.relationshipIntent || "-"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">City</dt>
            <dd className="text-sm text-slate-800">{locationLabel}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Values focus</dt>
            <dd className="text-sm text-slate-800">{(draft.preferences.values ?? []).join(", ") || "-"}</dd>
          </div>
        </dl>
        <button
          type="button"
          onClick={() => {
            if (previous) {
              setCurrentStep(previous.id);
              navigate(previous.path);
            }
          }}
          className="text-sm font-medium text-brand-600 hover:text-brand-700"
        >
          Edit earlier responses
        </button>
      </section>

      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Consent</legend>
        <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm">
          <input
            type="checkbox"
            aria-invalid={fieldErrors["review.matchmakingConsent"] ? "true" : undefined}
            className={`mt-1 h-5 w-5 rounded border ${
              fieldErrors["review.matchmakingConsent"] ? "border-red-500" : "border-slate-300"
            } text-brand-600 focus:ring-brand-500`}
            checked={Boolean(draft.review.matchmakingConsent)}
            onChange={(event) => updateDraft("review", { matchmakingConsent: event.target.checked })}
          />
          <span>I consent to Verami using this information to surface matches and share a short intro with prospects.</span>
        </label>
        {fieldErrors["review.matchmakingConsent"] && (
          <p className="text-sm text-red-600" role="alert">
            {fieldErrors["review.matchmakingConsent"]}
          </p>
        )}
        <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm">
          <input
            type="checkbox"
            aria-invalid={fieldErrors["review.verificationConsent"] ? "true" : undefined}
            className={`mt-1 h-5 w-5 rounded border ${
              fieldErrors["review.verificationConsent"] ? "border-red-500" : "border-slate-300"
            } text-brand-600 focus:ring-brand-500`}
            checked={Boolean(draft.review.verificationConsent)}
            onChange={(event) => updateDraft("review", { verificationConsent: event.target.checked })}
          />
          <span>
            I consent to phone verification and, when member photo review is enabled, baseline selfie review. Any
            live Face Check is separate and follows the requirement shown for matching or messaging.
          </span>
        </label>
        {fieldErrors["review.verificationConsent"] && (
          <p className="text-sm text-red-600" role="alert">
            {fieldErrors["review.verificationConsent"]}
          </p>
        )}
        <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm">
          <input
            type="checkbox"
            className="mt-1 h-5 w-5 rounded border border-slate-300 text-brand-600 focus:ring-brand-500"
            checked={Boolean(draft.review.videoCheckOk)}
            onChange={(event) => updateDraft("review", { videoCheckOk: event.target.checked })}
          />
          <span>If a match requests a quick video check, I'm open to it (I can decline later).</span>
        </label>
        <div className="space-y-1">
          <label htmlFor="notes" className="block text-sm font-medium text-slate-700">
            Anything else you want your matchmaker to know?
          </label>
          <textarea
            id="notes"
            name="notes"
            rows={4}
            aria-invalid={fieldErrors["review.notesForMatchmaker"] ? "true" : undefined}
            className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
              fieldErrors["review.notesForMatchmaker"] ? "border-red-500" : "border-slate-300"
            }`}
            value={draft.review.notesForMatchmaker ?? ""}
            onChange={(event) => updateDraft("review", { notesForMatchmaker: event.target.value })}
          />
          {fieldErrors["review.notesForMatchmaker"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["review.notesForMatchmaker"]}
            </p>
          )}
        </div>
      </fieldset>

      {validationErrors.review && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.review}
        </p>
      )}

      <WizardNavigation
        onBack={
          previous
            ? () => {
                setCurrentStep(previous.id);
                navigate(previous.path);
              }
            : undefined
        }
        backLabel="Back"
        onNext={() => undefined}
        nextLabel={submitStatus === "submitting" ? "Finishing profile setup..." : "Finish profile setup"}
        onSave={() => saveDraft()}
        saving={saving}
        disableNext={!canSubmit || submitStatus === "submitting"}
        saveLabel="Save and return later"
      />
    </form>
  );
}
