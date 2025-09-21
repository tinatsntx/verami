import { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { INTAKE_STEPS } from "./IntakeLayout";

export function AccountStep() {
  const navigate = useNavigate();
  const {
    draft,
    updateDraft,
    validateSection,
    setCurrentStep,
    saveDraft,
    loadingDraft,
    saving,
    validationErrors,
    loadDraft,
  } = useIntakeWizard();
  const currentIndex = INTAKE_STEPS.findIndex((step) => step.id === "account");
  const next = INTAKE_STEPS[currentIndex + 1];
  const canContinue = Boolean(draft.account.email && draft.account.otpConsent);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("account")) return;
    if (next) {
      setCurrentStep(next.id);
      navigate(next.path);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Set up your account</legend>
        <div className="space-y-1">
          <label htmlFor="email" className="block text-sm font-medium text-slate-700">
            Email address
          </label>
          <input
            required
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
            value={draft.account.email}
            onChange={(event) => updateDraft("account", { email: event.target.value })}
            onBlur={(event) => loadDraft(event.target.value)}
          />
          <p className="text-xs text-slate-500">We’ll send a one-time code to confirm you own this inbox.</p>
        </div>
        <div className="space-y-1">
          <label htmlFor="phone" className="block text-sm font-medium text-slate-700">
            Mobile number <span className="text-slate-400">(optional)</span>
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
            value={draft.account.phone ?? ""}
            onChange={(event) => updateDraft("account", { phone: event.target.value })}
          />
          <p className="text-xs text-slate-500">Optional: share if you’d like SMS updates or concierge outreach.</p>
        </div>
        <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <input
            type="checkbox"
            className="mt-1 h-5 w-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            checked={draft.account.otpConsent}
            onChange={(event) => updateDraft("account", { otpConsent: event.target.checked })}
          />
          <span>I consent to Duet sending one-time passcodes to verify this contact information.</span>
        </label>
      </fieldset>

      {validationErrors.account && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.account}
        </p>
      )}
      {loadingDraft && <p className="text-sm text-slate-500">Loading any saved details…</p>}

      <WizardNavigation
        onNext={() => undefined}
        nextLabel={next ? `Continue to ${next.title}` : "Next"}
        onSave={saveDraft}
        saving={saving}
        disableNext={!canContinue}
      />
    </form>
  );
}