import { FormEvent, useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Toast } from "../../components/Toast";
import { WizardNavigation } from "../../components/WizardNavigation";
import { useEmailVerifyToast } from "../../hooks/useEmailVerifyToast";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { requestEmailVerification } from "../../utils/emailVerify";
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
    fieldErrors,
    loadDraft,
  } = useIntakeWizard();

  const [sendingVerification, setSendingVerification] = useState(false);
  const { toast, showSuccess, showError, dismiss } = useEmailVerifyToast();

  const currentIndex = INTAKE_STEPS.findIndex((step) => step.id === "account");
  const next = INTAKE_STEPS[currentIndex + 1];
  const emailValue = (draft.account.email ?? "").trim();
  const canContinue = Boolean(emailValue && draft.account.otpConsent);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("account")) return;
    if (next) {
      setCurrentStep(next.id);
      navigate(next.path);
    }
  };

  const handleSendVerification = useCallback(async () => {
    if (!emailValue) {
      showError("Enter your email before requesting verification.");
      return;
    }

    try {
      setSendingVerification(true);
      await requestEmailVerification(emailValue);
      showSuccess("Verification email sent. Check your inbox.");
    } catch (error) {
      console.error(error);
      showError("We couldn't send the verification email. Try again in a moment.");
    } finally {
      setSendingVerification(false);
    }
  }, [emailValue, showError, showSuccess]);

  return (
    <>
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
              aria-invalid={fieldErrors["account.email"] ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["account.email"] ? "border-red-500" : "border-slate-300"}`}
              value={draft.account.email ?? ""}
              onChange={(event) => updateDraft("account", { email: event.target.value })}
              onBlur={(event) => loadDraft(event.target.value)}
            />
            <p className="text-xs text-slate-500">We'll send a verification link to confirm you own this inbox.</p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleSendVerification}
                disabled={!emailValue || sendingVerification}
                className="inline-flex items-center rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {sendingVerification ? "Sending..." : "Send verification email"}
              </button>
              <span className="text-xs text-slate-500">Sent from no-reply@verami.app.</span>
            </div>
            {fieldErrors["account.email"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["account.email"]}
              </p>
            )}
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
              aria-invalid={fieldErrors["account.phone"] ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["account.phone"] ? "border-red-500" : "border-slate-300"}`}
              value={draft.account.phone ?? ""}
              onChange={(event) => updateDraft("account", { phone: event.target.value })}
            />
            <p className="text-xs text-slate-500">Optional: share if you'd like SMS updates or concierge outreach.</p>
            {fieldErrors["account.phone"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["account.phone"]}
              </p>
            )}
          </div>
          <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            <input
              type="checkbox"
              aria-invalid={fieldErrors["account.otpConsent"] ? "true" : undefined}
              className={`mt-1 h-5 w-5 rounded border ${fieldErrors["account.otpConsent"] ? "border-red-500" : "border-slate-300"} text-brand-600 focus:ring-brand-500`}
              checked={Boolean(draft.account.otpConsent)}
              onChange={(event) => updateDraft("account", { otpConsent: event.target.checked })}
            />
            <span>I consent to Duet sending one-time passcodes to verify this contact information.</span>
          </label>
          {fieldErrors["account.otpConsent"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["account.otpConsent"]}
            </p>
          )}
        </fieldset>

        {validationErrors.account && (
          <p role="alert" className="text-sm text-red-600">
            {validationErrors.account}
          </p>
        )}
        {loadingDraft && <p className="text-sm text-slate-500">Loading any saved details.</p>}

        <WizardNavigation
          onNext={() => undefined}
          nextLabel={next ? `Continue to ${next.title}` : "Next"}
          onSave={saveDraft}
          saving={saving}
          disableNext={!canContinue}
        />
      </form>

      {toast ? <Toast message={toast.message} variant={toast.variant} onClose={dismiss} /> : null}
    </>
  );
}
