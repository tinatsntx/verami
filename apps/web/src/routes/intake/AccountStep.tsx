import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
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
import {
  checkPhoneVerification,
  getPhoneVerificationStatus,
  startPhoneVerification,
  type PhoneVerificationStatus,
} from "../../api/verification";
import { INTAKE_STEPS } from "./IntakeLayout";

const COOLDOWN_POLL_INTERVAL = 1000;
const PHONE_DEFAULT_COUNTRY = import.meta.env.VITE_PHONE_DEFAULT_COUNTRY ?? "US";
const IS_DEV_MODE = import.meta.env.MODE !== "production";

const PHONE_COUNTRY_OPTIONS = [
  { code: "US", dial: "+1", label: "United States (+1)" },
  { code: "CA", dial: "+1", label: "Canada (+1)" },
  { code: "GB", dial: "+44", label: "United Kingdom (+44)" },
  { code: "AU", dial: "+61", label: "Australia (+61)" },
  { code: "NZ", dial: "+64", label: "New Zealand (+64)" },
  { code: "IE", dial: "+353", label: "Ireland (+353)" },
  { code: "SG", dial: "+65", label: "Singapore (+65)" },
  { code: "IN", dial: "+91", label: "India (+91)" },
] as const;

type PhoneCountryCode = (typeof PHONE_COUNTRY_OPTIONS)[number]["code"];

function getDialForCountry(code: PhoneCountryCode): string {
  return PHONE_COUNTRY_OPTIONS.find((option) => option.code === code)?.dial ?? "+1";
}

function detectCountryFromPhone(phone: string | null | undefined): PhoneCountryCode | null {
  if (!phone) return null;
  for (const option of PHONE_COUNTRY_OPTIONS) {
    if (phone.startsWith(option.dial)) {
      return option.code;
    }
  }
  return null;
}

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

  const [emailLocked, setEmailLocked] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);
  const [hasRequested, setHasRequested] = useState(false);
  const [cooldownExpiresAt, setCooldownExpiresAt] = useState<number | null>(null);
  const [cooldownRemainingMs, setCooldownRemainingMs] = useState(0);
  const [phoneStatus, setPhoneStatus] = useState<PhoneVerificationStatus | null>(null);
  const [phoneCode, setPhoneCode] = useState("");
  const [sendingPhoneCode, setSendingPhoneCode] = useState(false);
  const [verifyingPhoneCode, setVerifyingPhoneCode] = useState(false);
  const [phoneDebugCode, setPhoneDebugCode] = useState<string | null>(null);
  const [phoneCountry, setPhoneCountry] = useState<PhoneCountryCode>(() => {
    const normalized = PHONE_DEFAULT_COUNTRY.trim().toUpperCase();
    const match = PHONE_COUNTRY_OPTIONS.find((option) => option.code === normalized);
    return match ? match.code : "US";
  });

  const { toast, showSuccess, showError, showInfo, dismiss } = useEmailVerifyToast();

  const currentIndex = INTAKE_STEPS.findIndex((step) => step.id === "account");
  const next = INTAKE_STEPS[currentIndex + 1];
  const emailValue = useMemo(() => (draft.account.email ?? "").trim(), [draft.account.email]);
  const phoneValue = useMemo(() => (draft.account.phone ?? "").trim(), [draft.account.phone]);
  const selectedDial = useMemo(() => getDialForCountry(phoneCountry), [phoneCountry]);
  const phoneVerified = phoneStatus?.status === "approved";
  const canContinue = Boolean(
    emailValue && draft.account.otpConsent && emailLocked && (!phoneValue || phoneVerified),
  );
  const verificationPending = Boolean(emailValue) && !emailLocked;
  const phoneVerificationPending = Boolean(phoneValue) && !phoneVerified;

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const emailParam = params.get("email");
    if (emailParam) {
      const trimmed = emailParam.trim();
      if (trimmed.length) {
        updateDraft("account", { email: trimmed });
        loadDraft(trimmed);
        setEmailLocked(true);
      }
      params.delete("email");
      const nextSearch = params.toString();
      const nextUrl = `${location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
      window.history.replaceState({}, "", nextUrl);
    }
  }, [location.pathname, location.search, loadDraft, updateDraft]);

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
    setPhoneStatus(null);
    setPhoneCode("");
    setPhoneDebugCode(null);
  }, [emailValue]);

  useEffect(() => {
    if (!emailLocked || !emailValue) {
      if (!emailLocked) {
        setPhoneStatus(null);
        setPhoneCode("");
        setPhoneDebugCode(null);
      }
      return;
    }
    if (phoneStatus) {
      return;
    }

    let cancelled = false;

    (async () => {
      try {
        const status = await getPhoneVerificationStatus(emailValue);
        if (cancelled) return;
        setPhoneStatus(status);
        if (status?.phone && status.phone !== phoneValue) {
          updateDraft("account", { phone: status.phone });
        }
        if (status?.phone) {
          const inferredCountry = detectCountryFromPhone(status.phone);
          if (inferredCountry) {
            setPhoneCountry(inferredCountry);
          }
        }
        if (status?.mockCode) {
          setPhoneDebugCode(status.mockCode);
        }
      } catch (error) {
        console.error("load phone verification status error", error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [emailLocked, emailValue, phoneStatus, phoneValue, updateDraft]);
  const cooldownActive = cooldownRemainingMs > 0;
  const cooldownSeconds = Math.ceil(cooldownRemainingMs / 1000);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("account")) return;
    if (!emailLocked) {
      showError('Verify your email before continuing.');
      return;
    }
    if (phoneValue && !phoneVerified) {
      showError("Verify your phone before continuing.");
      return;
    }
    if (next) {
      setCurrentStep(next.id);
      void saveDraft({ background: true });
      navigate(next.path);
    }
  };

  const handleEmailChange = useCallback(
    (value: string) => {
      if (emailLocked) return;
      updateDraft("account", { email: value });
    },
    [emailLocked, updateDraft],
  );

  const handleEmailBlur = useCallback(
    (value: string) => {
      if (emailLocked) return;
      loadDraft(value);
    },
    [emailLocked, loadDraft],
  );

  const handleUnlockEmail = useCallback(() => {
    setEmailLocked(false);
    setHasRequested(false);
    setCooldownExpiresAt(null);
    setCooldownRemainingMs(0);
    setPhoneStatus(null);
    setPhoneCode("");
    setPhoneDebugCode(null);
    updateDraft("account", { otpConsent: false });
  }, [updateDraft]);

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
        setEmailLocked(true);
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

  const buttonLabel = emailLocked
    ? "Email verified"
    : sendingVerification
    ? "Sending..."
    : hasRequested
    ? "Resend verification email"
    : "Send verification email";

  const disableSendButton = emailLocked || !emailValue || sendingVerification || cooldownActive;

  const emailInputClasses = `w-full rounded-md border px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
    fieldErrors["account.email"] ? "border-red-500" : "border-slate-300"
  } ${emailLocked ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`;

  const handlePhoneChange = useCallback(
    (value: string) => {
      if (phoneVerified) return;
      setPhoneStatus(null);
      setPhoneCode("");
      setPhoneDebugCode(null);
      const digits = value.replace(/\D/g, "");
      if (!digits.length) {
        updateDraft("account", { phone: "" });
        return;
      }
      const dialDigits = selectedDial.replace(/\D/g, "");
      const normalizedDigits = digits.startsWith(dialDigits) ? digits : `${dialDigits}${digits}`;
      updateDraft("account", { phone: `+${normalizedDigits}` });
    },
    [phoneVerified, selectedDial, updateDraft],
  );

  const handlePhoneCountryChange = useCallback(
    (code: PhoneCountryCode) => {
      if (phoneCountry === code) return;
      setPhoneCountry(code);
      if (phoneVerified) return;
      const dial = getDialForCountry(code);
      const current = (draft.account.phone ?? "").trim();
      if (!current) {
        updateDraft("account", { phone: dial });
        return;
      }
      if (!current.startsWith(dial)) {
        const digits = current.replace(/\D/g, "");
        const dialDigits = dial.replace(/\D/g, "");
        const normalizedDigits = digits.startsWith(dialDigits) ? digits : `${dialDigits}${digits}`;
        updateDraft("account", { phone: `+${normalizedDigits}` });
      }
    },
    [draft.account.phone, phoneCountry, phoneVerified, updateDraft],
  );

  const handleUnlockPhone = useCallback(() => {
    setPhoneStatus(null);
    setPhoneCode("");
    setPhoneDebugCode(null);
  }, []);

  const resolvePhoneErrorMessage = useCallback(
    (code: string | null | undefined) => {
      switch (code) {
        case "invalid_phone":
          return "Enter a valid mobile number, including area code.";
        case "phone_not_mobile":
          return "That number looks like a landline or VoIP. Use a mobile number for SMS.";
        case "verification_code_invalid":
          return "That code didn't match. Enter the latest 6-digit code we texted you.";
        case "phone_verification_not_started":
          return "Request a code first, then enter it here.";
        case "phone_mismatch":
          return "This code is for a different number. Request a new code for this phone.";
        case "phone_already_in_use":
          return "That phone number is already linked to another account.";
        case "twilio_not_configured":
          return "Phone verification isn't available right now. Please contact support.";
        default:
          if (code && code.toString().startsWith("twilio")) {
            return "We couldn't reach the phone service. Try again in a moment.";
          }
          return "We couldn't verify that number. Try again.";
      }
    },
    [],
  );

  const handleSendPhoneCode = useCallback(async () => {
    if (!emailValue) {
      showError("Add your email before requesting a phone code.");
      return;
    }
    if (!emailLocked) {
      showError("Verify your email before verifying your phone.");
      return;
    }
    if (!phoneValue) {
      showError("Enter a mobile number before requesting a code.");
      return;
    }
    try {
      setSendingPhoneCode(true);
      const result = await startPhoneVerification(emailValue, phoneValue, phoneCountry);
      setPhoneStatus(result);
      setPhoneDebugCode(result?.mockCode ?? null);
      if (result?.phone && result.phone !== phoneValue) {
        updateDraft("account", { phone: result.phone });
      }
      setPhoneCode("");
      if (result?.status === "pending") {
        showInfo("We just sent a 6-digit code. Enter it below.");
      } else {
        showSuccess("Phone verification started.");
      }
    } catch (error: any) {
      console.error("send phone verification error", error);
      const message = resolvePhoneErrorMessage(error?.code ?? error?.message);
      showError(message);
    } finally {
      setSendingPhoneCode(false);
    }
  }, [
    emailLocked,
    emailValue,
    phoneValue,
    resolvePhoneErrorMessage,
    showError,
    showInfo,
    showSuccess,
    updateDraft,
  ]);

  const handleVerifyPhoneCode = useCallback(async () => {
    if (!phoneStatus) {
      showError("Request a code before entering it.");
      return;
    }
    if (!phoneCode.trim()) {
      showError("Enter the code we texted you.");
      return;
    }
    try {
      setVerifyingPhoneCode(true);
      const result = await checkPhoneVerification(
        emailValue,
        phoneValue,
        phoneCode.trim(),
        phoneCountry,
      );
      setPhoneStatus(result);
      if (result?.status === "approved") {
        setPhoneDebugCode(null);
        setPhoneCode("");
        if (result?.phone && result.phone !== phoneValue) {
          updateDraft("account", { phone: result.phone });
        }
        showSuccess("Phone verified! You can continue.");
      } else {
        showInfo("Enter the latest code we sent.");
      }
    } catch (error: any) {
      console.error("verify phone code error", error);
      const message = resolvePhoneErrorMessage(error?.code ?? error?.message);
      showError(message);
    } finally {
      setVerifyingPhoneCode(false);
    }
  }, [
    checkPhoneVerification,
    emailValue,
    phoneCode,
    phoneStatus,
    phoneCountry,
    phoneValue,
    resolvePhoneErrorMessage,
    showError,
    showInfo,
    showSuccess,
    updateDraft,
  ]);

  const phoneButtonLabel = phoneVerified
    ? "Phone verified"
    : sendingPhoneCode
    ? "Sending..."
    : phoneStatus
    ? "Resend code"
    : "Text me a code";

  const disablePhoneButton = Boolean(
    phoneVerified || sendingPhoneCode || !emailLocked || !emailValue || !phoneValue,
  );

  const phoneInputClasses = `w-full rounded-md border px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
    fieldErrors["account.phone"] ? "border-red-500" : "border-slate-300"
  } ${phoneVerified ? "bg-slate-100 text-slate-500 cursor-not-allowed" : ""}`;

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
              className={emailInputClasses}
              value={draft.account.email ?? ""}
              onChange={(event) => handleEmailChange(event.target.value)}
              onBlur={(event) => handleEmailBlur(event.target.value)}
              disabled={emailLocked}
              readOnly={emailLocked}
            />
            <p className="text-xs text-slate-500">We'll send a verification link to confirm you own this inbox.</p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleSendVerification}
                disabled={disableSendButton}
                className={`inline-flex items-center rounded-md px-3 py-1.5 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed ${
                  disableSendButton ? "bg-slate-300 text-slate-600" : "bg-brand-600 text-white hover:bg-brand-700"
                }`}
              >
                {buttonLabel}
              </button>
              <span className="text-xs text-slate-500">
                {cooldownActive
                  ? `You can resend in ${formatSeconds(cooldownSeconds)}.`
                  : emailLocked
                  ? "Email verified."
                  : "Sent from no-reply@verami.app."}
              </span>
              {verificationPending && (
                <span className="text-xs font-semibold text-amber-600">Verify your email to continue.</span>
              )}
              {emailLocked && (
                <button
                  type="button"
                  onClick={handleUnlockEmail}
                  className="text-xs font-medium text-brand-600 underline-offset-2 hover:underline"
                >
                  Change email
                </button>
              )}
            </div>
            {fieldErrors["account.email"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["account.email"]}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="phone" className="block text-sm font-medium text-slate-700">
              Mobile number {phoneValue ? null : <span className="text-slate-400">(optional)</span>}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="sm:w-48">
                <label htmlFor="phone-country" className="block text-xs font-medium text-slate-600 sm:sr-only">
                  Country / region
                </label>
                <select
                  id="phone-country"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                  value={phoneCountry}
                  onChange={(event) => handlePhoneCountryChange(event.target.value as PhoneCountryCode)}
                  disabled={phoneVerified}
                >
                  {PHONE_COUNTRY_OPTIONS.map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
              <input
                id="phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                aria-invalid={fieldErrors["account.phone"] ? "true" : undefined}
                className={`${phoneInputClasses} sm:flex-1`}
                value={draft.account.phone ?? ""}
                onChange={(event) => handlePhoneChange(event.target.value)}
                disabled={phoneVerified}
                readOnly={phoneVerified}
                placeholder="e.g. 5551234567"
              />
            </div>
            <p className="text-xs text-slate-500">
              We'll text a code to confirm this is your mobile line (no VoIP numbers). Your number will be formatted with {selectedDial}.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleSendPhoneCode}
                disabled={disablePhoneButton}
                className={`inline-flex items-center rounded-md px-3 py-1.5 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed ${
                  disablePhoneButton ? "bg-slate-300 text-slate-600" : "bg-brand-600 text-white hover:bg-brand-700"
                }`}
              >
                {phoneButtonLabel}
              </button>
              {phoneVerificationPending ? (
                <span className="text-xs font-semibold text-amber-600">Verify your phone to continue.</span>
              ) : phoneVerified ? (
                <span className="text-xs text-slate-500">
                  Verified{phoneStatus?.verifiedAt ? ` ${new Date(phoneStatus.verifiedAt).toLocaleString()}` : ""}.
                </span>
              ) : (
                <span className="text-xs text-slate-500">
                  Using prefix {selectedDial}. Change the country if you need a different code.
                </span>
              )}
              {phoneVerified && (
                <button
                  type="button"
                  onClick={handleUnlockPhone}
                  className="text-xs font-medium text-brand-600 underline-offset-2 hover:underline"
                >
                  Change number
                </button>
              )}
            </div>
            {phoneStatus && phoneStatus.status !== "approved" && (
              <div className="space-y-1 pt-2">
                <label htmlFor="phone-code" className="block text-xs font-medium text-slate-700">
                  Enter the 6-digit code we sent
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    id="phone-code"
                    name="phone-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    className="w-32 rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                    value={phoneCode}
                    onChange={(event) => setPhoneCode(event.target.value)}
                  />
                  <button
                    type="button"
                    onClick={handleVerifyPhoneCode}
                    disabled={verifyingPhoneCode || phoneCode.trim().length < 4}
                    className={`inline-flex items-center rounded-md px-3 py-1.5 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed ${
                      verifyingPhoneCode || phoneCode.trim().length < 4
                        ? "bg-slate-300 text-slate-600"
                        : "bg-brand-600 text-white hover:bg-brand-700"
                    }`}
                  >
                    {verifyingPhoneCode ? "Verifying..." : "Confirm code"}
                  </button>
                  {IS_DEV_MODE && phoneDebugCode ? (
                    <span className="text-xs text-amber-600">Dev code: {phoneDebugCode}</span>
                  ) : null}
                </div>
                {phoneStatus?.carrierType && (
                  <p className="text-xs text-slate-500">
                    Carrier detected: {phoneStatus.carrierType}
                    {phoneStatus.carrierName ? ` · ${phoneStatus.carrierName}` : ""}
                  </p>
                )}
              </div>
            )}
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
          onSave={() => saveDraft()}
          saving={saving}
          disableNext={!canContinue}
        />
      </form>

      {toast ? <Toast message={toast.message} variant={toast.variant} onClose={dismiss} /> : null}
    </>
  );
}

