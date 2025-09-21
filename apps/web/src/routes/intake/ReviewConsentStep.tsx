import { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { INTAKE_STEPS } from "./IntakeLayout";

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
  } = useIntakeWizard();
  const currentIndex = INTAKE_STEPS.findIndex((step) => step.id === "review");
  const previous = INTAKE_STEPS[currentIndex - 1];
  const canSubmit = draft.review.consentToMatchmaking && draft.review.consentToVerification;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("review")) return;
    if (!canSubmit) return;
    console.info("Submitting intake", draft);
    // TODO: call /v1/concierge/intake completion endpoint once deterministic snapshot is ready
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <section className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
        <h2 className="text-lg font-semibold text-slate-900">Quick review</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Name</dt>
            <dd className="text-sm text-slate-800">{draft.basics.displayName || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Intent</dt>
            <dd className="text-sm capitalize text-slate-800">{draft.basics.relationshipIntent || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">City</dt>
            <dd className="text-sm text-slate-800">{draft.location.city || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-500">Values focus</dt>
            <dd className="text-sm text-slate-800">{draft.preferences.values.join(", ") || "—"}</dd>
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
            className="mt-1 h-5 w-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            checked={draft.review.consentToMatchmaking}
            onChange={(event) => updateDraft("review", { consentToMatchmaking: event.target.checked })}
          />
          <span>I consent to Duet using this information to surface matches and share a short intro with prospects.</span>
        </label>
        <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm">
          <input
            type="checkbox"
            className="mt-1 h-5 w-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            checked={draft.review.consentToVerification}
            onChange={(event) => updateDraft("review", { consentToVerification: event.target.checked })}
          />
          <span>I consent to optional identity checks (selfie/video) through Duet’s verification partners.</span>
        </label>
        <div className="space-y-1">
          <label htmlFor="notes" className="block text-sm font-medium text-slate-700">
            Anything else you want your matchmaker to know?
          </label>
          <textarea
            id="notes"
            name="notes"
            rows={4}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
            value={draft.review.notesForMatchmaker ?? ""}
            onChange={(event) => updateDraft("review", { notesForMatchmaker: event.target.value })}
          />
        </div>
      </fieldset>

      {validationErrors.review && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.review}
        </p>
      )}

      <WizardNavigation
        onBack={previous ? () => { setCurrentStep(previous.id); navigate(previous.path); } : undefined}
        backLabel={previous ? `Back to ${previous.title}` : "Back"}
        onNext={() => undefined}
        nextLabel="Submit intake"
        onSave={saveDraft}
        saving={saving}
        disableNext={!canSubmit}
      />
    </form>
  );
}