import { FormEvent, useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { Toast } from "../../components/Toast";
import { WizardNavigation } from "../../components/WizardNavigation";
import { useEmailVerifyToast } from "../../hooks/useEmailVerifyToast";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import {
  EMAIL_COOLDOWN_MS,
  EmailVerificationError,
  requestEmailVerification,
  resendEmailVerification,
} from "../../utils/emailVerify";
import { INTAKE_STEPS } from "./IntakeLayout";

const COOLDOWN_POLL_INTERVAL = 1000;

function formatSeconds(seconds: number) {
  if (seconds <= 0) return "0s";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return remainingSeconds ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`;
}

export function AccountStep() {
  const navigate = useNavigate();
  const location = useLocation();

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

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const emailParam = params.get("email");
    if (emailParam) {
      const trimmed = emailParam.trim();
      if (trimmed.length) {
        updateDraft("account", { email: trimmed });
        loadDraft(trimmed);
      }
      params.delete("email");
      const nextSearch = params.toString();
      const nextUrl = `${location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
      window.history.replaceState({}, "", nextUrl);
    }
  }, [location.pathname, location.search, loadDraft, updateDraft]);

  const [sendingVerification, setSendingVerification] = useState(false);
  const [hasRequested, setHasRequested] = useState(false);
  const [cooldownExpiresAt, setCooldownExpiresAt] = useState<number | null>(null);
  const [cooldownRemainingMs, setCooldownRemainingMs] = useState(0);

  const { toast, showSuccess, showError, showInfo, dismiss } = useEmailVerifyToast();

  const currentIndex = INTAKE_STEPS.findIndex((step) => step.id === "account");
  const next = INTAKE_STEPS[currentIndex + 1];
  const emailValue = (draft.account.email ?? "").trim();
  const canContinue = Boolean(emailValue && draft.account.otpConsent);

  useEffect(() => {
    if (!cooldownExpiresAt) {
      setCooldownRemainingMs(0);
      return;
    }

    const tick = () => {
      setCooldownRemainingMs(Math.max(0, cooldownExpiresAt - Date.now()));
    };

    tick();
    const intervalId = window.setInterval(tick, COOLDOWN_POLL_INTERVAL);
    return () => window.clearInterval(intervalId);
  }, [cooldownExpiresAt]);

  useEffect(() => {
    setHasRequested(false);
    setCooldownExpiresAt(null);
    setCooldownRemainingMs(0);
  }, [emailValue]);

  const cooldownActive = cooldownRemainingMs > 0;
  const cooldownSeconds = Math.ceil(cooldownRemainingMs / 1000);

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
      const action = hasRequested ? resendEmailVerification : requestEmailVerification;
      const result = await action(emailValue);

      if (!result.ok) {
        setHasRequested(true);
        setCooldownExpiresAt(Date.now() + result.cooldownMs);
        setCooldownRemainingMs(result.cooldownMs);
        showInfo(`We just sent a link. You can resend in ${formatSeconds(Math.ceil(result.cooldownMs / 1000))}.`);
        return;
      }

      setHasRequested(true);

      if (result.alreadyVerified) {
        setCooldownExpiresAt(null);
        setCooldownRemainingMs(0);
        showInfo("That email is already verified. You're good to go!");
      } else {
        const nextWindowMs = EMAIL_COOLDOWN_MS;
        setCooldownExpiresAt(Date.now() + nextWindowMs);
        setCooldownRemainingMs(nextWindowMs);
        showSuccess("Verification email sent. Check your inbox.");
      }
    } catch (error) {
      console.error(error);
      if (error instanceof EmailVerificationError) {
        if (error.code === "invalid_email") {
          showError("That email looks invalid. Double-check the address and try again.");
          return;
        }
        if (error.code === "not_found") {
          showError("Save this email first, then request a verification link.");
          return;
        }
      }
      showError("We couldn't send the verification email. Try again in a moment.");
    } finally {
      setSendingVerification(false);
    }
  }, [emailValue, hasRequested, showError, showInfo, showSuccess]);

  const buttonLabel = sendingVerification
    ? "Sending..."
    : hasRequested
    ? "Resend verification email"
    : "Send verification email";

  const disableSendButton = !emailValue || sendingVerification || cooldownActive;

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
                disabled={disableSendButton}
                className="inline-flex items-center rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {buttonLabel}
              </button>
              <span className="text-xs text-slate-500">
                {cooldownActive
                  ? `You can resend in ${formatSeconds(cooldownSeconds)}.`
                  : "Sent from no-reply@verami.app."}
              </span>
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
