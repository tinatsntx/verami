import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { Toast } from "../../components/Toast";
import { WizardNavigation } from "../../components/WizardNavigation";
import { useEmailVerifyToast } from "../../hooks/useEmailVerifyToast";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { useSession } from "../../hooks/useSession";
import { useAuthSession } from "../../hooks/useAuthSession";
import { ensureBackendToken, getProviders, signIn, type AuthProviders } from "../../lib/authClient";
import { getTurnstileToken } from "../../lib/turnstile";
import { HttpError, IS_LEGACY_INTAKE } from "../../api/http";
import {
  logRequestId,
  normalizeFieldErrors,
  readErrorEnvelope,
  resolveRequestId,
} from "../../api/errorEnvelope";
import { checkPhoneVerification, fetchIdentityStatus, fetchPhoneVerificationStatus, startPhoneVerification } from "../../api/identity";
import { intakeSteps } from "../../config/intakeSteps";

const EMAIL_COOLDOWN_MS = 2 * 60 * 1000;
const PHONE_COOLDOWN_MS = 60 * 1000;
const COOLDOWN_POLL_INTERVAL = 1000;
const PHONE_DEFAULT_COUNTRY = import.meta.env.VITE_PHONE_DEFAULT_COUNTRY ?? "US";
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

function toE164(phone: string, dial: string): string {
  const digitsOnly = phone.replace(/\D+/g, "");
  const dialDigits = dial.replace(/\D+/g, "");
  const normalized = digitsOnly.startsWith(dialDigits) ? digitsOnly : `${dialDigits}${digitsOnly}`;
  return normalized.length ? `+${normalized}` : "";
}

function formatSeconds(seconds: number) {
  if (seconds <= 0) return "0s";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return remainingSeconds ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`;
}

function readTurnstileClientError(error: unknown): string | null {
  if (error instanceof HttpError) {
    return null;
  }
  const rawMessage =
    typeof error === "string" ? error : error instanceof Error ? error.message : "";
  const normalized = rawMessage.trim().toLowerCase();
  if (!normalized.startsWith("turnstile")) {
    return null;
  }
  return "Security check failed. Please disable blockers/VPN and try again.";
}

export function AccountStep() {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast, showSuccess, showError, showInfo, dismiss } = useEmailVerifyToast();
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
  } = useIntakeWizard();
  const {
    session,
    status: sessionStatus,
    startEmail,
    logout,
    loading: sessionLoading,
    error: sessionError,
    refresh,
  } = useSession();
  const { session: authSession } = useAuthSession();

  const [oauthProviders, setOauthProviders] = useState<AuthProviders | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [oauthBusyProvider, setOauthBusyProvider] = useState<string | null>(null);

  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailCooldownExpiresAt, setEmailCooldownExpiresAt] = useState<number | null>(null);
  const [emailCooldownRemainingMs, setEmailCooldownRemainingMs] = useState(0);
  const [hasRequestedEmail, setHasRequestedEmail] = useState(false);

  const [phoneCountry, setPhoneCountry] = useState<PhoneCountryCode>(() => {
    const normalized = PHONE_DEFAULT_COUNTRY.trim().toUpperCase();
    const match = PHONE_COUNTRY_OPTIONS.find((option) => option.code === normalized);
    return match ? match.code : "US";
  });
  const [sendingPhoneCode, setSendingPhoneCode] = useState(false);
  const [verifyingPhoneCode, setVerifyingPhoneCode] = useState(false);
  const [phoneCooldownExpiresAt, setPhoneCooldownExpiresAt] = useState<number | null>(null);
  const [phoneCooldownRemainingMs, setPhoneCooldownRemainingMs] = useState(0);
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneSendError, setPhoneSendError] = useState<string | null>(null);
  const [useDifferentEmail, setUseDifferentEmail] = useState(false);
  const [phoneVerifiedOverrideAt, setPhoneVerifiedOverrideAt] = useState<string | null>(null);
  const phoneStatusKeyRef = useRef<string | null>(null);
  const phoneAutofillKeyRef = useRef<string | null>(null);
  const phoneManuallyEditedRef = useRef(false);

  const currentIndex = intakeSteps.findIndex((step) => step.id === "account");
  const next = intakeSteps[currentIndex + 1];

  const oauthCallbackUrl = useMemo(
    () => `${location.pathname}${location.search}`,
    [location.pathname, location.search],
  );
  const isAuthenticated = Boolean(authSession?.user);
  const appleEnabled = useMemo(() => Boolean(oauthProviders?.apple), [oauthProviders]);

  const emailValue = useMemo(() => (draft.account.email ?? "").trim(), [draft.account.email]);
  const phoneValue = useMemo(() => (draft.account.phone ?? "").trim(), [draft.account.phone]);
  const selectedDial = useMemo(() => getDialForCountry(phoneCountry), [phoneCountry]);
  const normalizedPhone = useMemo(() => toE164(phoneValue, selectedDial), [phoneValue, selectedDial]);

  const backendEmail = session?.user?.email ?? null;
  const emailMatchesBackend =
    backendEmail && emailValue ? backendEmail.toLowerCase() === emailValue.toLowerCase() : false;
  const emailVerified =
    (isAuthenticated && !useDifferentEmail) || (emailMatchesBackend && Boolean(session?.user?.emailVerifiedAt));
  const phoneVerifiedAt = session?.user.phoneVerifiedAt ?? phoneVerifiedOverrideAt;
  const phoneVerified = Boolean(phoneVerifiedAt);
  const phoneLocked = phoneVerified && Boolean(session?.user.phone || phoneVerifiedOverrideAt);
  const emailLocked = emailVerified && !useDifferentEmail;
  const verificationPending = Boolean(emailValue) && !emailVerified;
  const phoneVerificationPending = Boolean(phoneValue) && !phoneVerified;
  const otpConsent = Boolean(draft.account.otpConsent) || phoneVerified;

  const canContinue = Boolean(emailVerified && phoneValue && phoneVerified && otpConsent);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const emailParam = params.get("email");
    if (emailParam) {
      const trimmed = emailParam.trim();
      if (trimmed.length) {
        updateDraft("account", { email: trimmed });
      }
      params.delete("email");
      const nextSearch = params.toString();
      const nextUrl = `${location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
      window.history.replaceState({}, "", nextUrl);
    }
  }, [location.pathname, location.search, updateDraft]);

  useEffect(() => {
    if (phoneVerified && !draft.account.otpConsent) {
      updateDraft("account", { otpConsent: true });
    }
  }, [draft.account.otpConsent, phoneVerified, updateDraft]);

  useEffect(() => {
    if (session?.user.phoneVerifiedAt) {
      setPhoneVerifiedOverrideAt(null);
    }
  }, [session?.user.phoneVerifiedAt]);

  useEffect(() => {
    let active = true;

    const loadProviders = async () => {
      try {
        const providers = await getProviders();
        if (active) {
          setOauthProviders(providers);
        }
      } catch (error) {
        console.warn("Failed to load auth providers", error);
        if (active) {
          setOauthProviders({});
        }
      }
    };

    if (!isAuthenticated) {
      void loadProviders();
    }

    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (session?.user.email && !emailValue) {
      updateDraft("account", { email: session.user.email });
    }
  }, [session?.user.email, emailValue, updateDraft]);

  useEffect(() => {
    if (authSession?.user?.email && !emailValue) {
      updateDraft("account", { email: authSession.user.email });
    }
  }, [authSession?.user?.email, emailValue, updateDraft]);

  useEffect(() => {
    const sessionPhone = session?.user.phone?.trim();
    if (!sessionPhone) {
      return;
    }
    const autofillKey = `${session?.user?.id ?? "unknown"}:${sessionPhone}`;
    const canAutofillPhone =
      !phoneManuallyEditedRef.current && !phoneValue && phoneAutofillKeyRef.current !== autofillKey;

    if (canAutofillPhone) {
      updateDraft("account", { phone: sessionPhone });
      phoneAutofillKeyRef.current = autofillKey;
    }

    if (!phoneManuallyEditedRef.current) {
      const inferred = detectCountryFromPhone(sessionPhone);
      if (inferred) {
        setPhoneCountry(inferred);
      }
    }
  }, [session?.user?.id, session?.user.phone, phoneValue, updateDraft]);

  useEffect(() => {
    if (emailVerified) {
      setHasRequestedEmail(true);
      setEmailCooldownExpiresAt(null);
      setEmailCooldownRemainingMs(0);
      setSendingEmail(false);
    }
  }, [emailVerified]);

  useEffect(() => {
    if (phoneVerified) {
      setPhoneCooldownExpiresAt(null);
      setPhoneCooldownRemainingMs(0);
      setSendingPhoneCode(false);
      setVerifyingPhoneCode(false);
      setPhoneCode("");
    }
  }, [phoneVerified]);

  useEffect(() => {
    if (phoneVerified || !emailVerified) {
      return;
    }
    const normalizedEmail = emailValue.trim().toLowerCase();
    if (!normalizedEmail) {
      return;
    }
    const mode = sessionStatus === "authenticated" ? "identity" : IS_LEGACY_INTAKE ? "legacy" : "none";
    if (mode === "none") {
      return;
    }
    const userId = mode === "identity" ? session?.user?.id ?? null : null;
    if (mode === "identity" && !userId) {
      return;
    }
    const key = userId ? `${normalizedEmail}:${mode}:${userId}` : `${normalizedEmail}:${mode}`;
    if (phoneStatusKeyRef.current === key) {
      return;
    }
    phoneStatusKeyRef.current = key;

    let active = true;
    const loadStatus = async () => {
      try {
        if (mode === "identity" && userId) {
          const status = await fetchIdentityStatus(userId);
          if (!active) {
            return;
          }
          if (status?.phoneVerified) {
            setPhoneVerifiedOverrideAt(status.phoneVerifiedAt ?? new Date().toISOString());
          }
          return;
        }

        const status = await fetchPhoneVerificationStatus(normalizedEmail);
        if (!active || !status) {
          return;
        }
        const statusPhone = typeof status.phone === "string" ? status.phone.trim() : "";
        const hasStatusPhone = statusPhone.length > 0;
        const verifiedAt = status.verifiedAt ?? null;
        const isVerified = status.status === "approved" || Boolean(verifiedAt);
        if (!isVerified) {
          return;
        }

        if (hasStatusPhone && !phoneValue && !phoneManuallyEditedRef.current) {
          updateDraft("account", { phone: statusPhone });
          const inferred = detectCountryFromPhone(statusPhone);
          if (inferred) {
            setPhoneCountry(inferred);
          }
        }

        if (hasStatusPhone && (!phoneValue || phoneValue === statusPhone)) {
          setPhoneVerifiedOverrideAt(verifiedAt ?? new Date().toISOString());
        }
      } catch (error) {
        console.warn("Failed to load phone verification status", error);
      }
    };

    void loadStatus();

    return () => {
      active = false;
    };
  }, [
    emailValue,
    emailVerified,
    phoneVerified,
    phoneValue,
    session?.user?.id,
    sessionStatus,
    updateDraft,
  ]);

  useEffect(() => {
    if (!emailCooldownExpiresAt) {
      setEmailCooldownRemainingMs(0);
      return;
    }
    const tick = () => {
      setEmailCooldownRemainingMs(Math.max(0, emailCooldownExpiresAt - Date.now()));
    };
    tick();
    const intervalId = window.setInterval(tick, COOLDOWN_POLL_INTERVAL);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [emailCooldownExpiresAt]);

  useEffect(() => {
    if (!phoneCooldownExpiresAt) {
      setPhoneCooldownRemainingMs(0);
      return;
    }
    const tick = () => {
      setPhoneCooldownRemainingMs(Math.max(0, phoneCooldownExpiresAt - Date.now()));
    };
    tick();
    const intervalId = window.setInterval(tick, COOLDOWN_POLL_INTERVAL);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [phoneCooldownExpiresAt]);

  const cooldownActive = emailCooldownRemainingMs > 0;
  const cooldownSeconds = Math.ceil(emailCooldownRemainingMs / 1000);
  const phoneCooldownActive = phoneCooldownRemainingMs > 0;
  const phoneCooldownSeconds = Math.ceil(phoneCooldownRemainingMs / 1000);

  const handleEmailChange = useCallback(
    (value: string) => {
      if (emailLocked) return;
      updateDraft("account", { email: value });
    },
    [emailLocked, updateDraft],
  );

  const handleOAuthSignIn = useCallback(
    async (providerId: string) => {
      setOauthError(null);
      setOauthBusyProvider(providerId);
      try {
        await signIn(providerId, oauthCallbackUrl);
      } catch (error) {
        console.error("OAuth sign-in failed", error);
        setOauthError("We could not start sign in. Please try again.");
      } finally {
        setOauthBusyProvider(null);
      }
    },
    [oauthCallbackUrl],
  );

  const handlePhoneChange = useCallback(
    (value: string) => {
      phoneManuallyEditedRef.current = true;
      setPhoneSendError(null);
      const digits = value.replace(/\D+/g, "");
      if (!digits.length) {
        updateDraft("account", { phone: "" });
        setPhoneCode("");
        return;
      }
      const dialDigits = selectedDial.replace(/\D+/g, "");
      const normalizedDigits = digits.startsWith(dialDigits) ? digits : `${dialDigits}${digits}`;
      updateDraft("account", { phone: `+${normalizedDigits}` });
      setPhoneCode("");
    },
    [selectedDial, updateDraft],
  );

  const handleUnlockEmail = useCallback(async () => {
    setUseDifferentEmail(true);
    setHasRequestedEmail(false);
    setEmailCooldownExpiresAt(null);
    setEmailCooldownRemainingMs(0);
    setPhoneCooldownExpiresAt(null);
    setPhoneCooldownRemainingMs(0);
    updateDraft("account", { otpConsent: false });
    if (!isAuthenticated) {
      await logout();
    }
  }, [isAuthenticated, logout, updateDraft]);

  const handleSendVerification = useCallback(async () => {
    if (!emailValue) {
      showError("Enter your email before requesting verification.");
      return;
    }
    try {
      setSendingEmail(true);
      setHasRequestedEmail(true);
      let turnstileToken: string | null = null;
      try {
        turnstileToken = await getTurnstileToken("email_start");
      } catch (error) {
        const turnstileMessage = readTurnstileClientError(error);
        if (turnstileMessage) {
          console.warn("Turnstile token unavailable for email_start; continuing without token", error);
        } else {
          throw error;
        }
      }
      await startEmail(emailValue, turnstileToken);
      const cooldownMs = EMAIL_COOLDOWN_MS;
      setEmailCooldownExpiresAt(Date.now() + cooldownMs);
      setEmailCooldownRemainingMs(cooldownMs);
      showInfo("We sent a magic link to your email. Open it to continue.");
    } catch (error) {
      const turnstileMessage = readTurnstileClientError(error);
      if (turnstileMessage) {
        showError(turnstileMessage);
        return;
      }
      const cooldownMs = (error as { cooldownMs?: number }).cooldownMs ?? EMAIL_COOLDOWN_MS;
      setEmailCooldownExpiresAt(Date.now() + cooldownMs);
      setEmailCooldownRemainingMs(cooldownMs);
      showError("We could not send that email yet. Please try again in a moment.");
    } finally {
      setSendingEmail(false);
    }
  }, [emailValue, showError, showInfo, startEmail]);

  const handleSendPhoneCode = useCallback(async () => {
    setPhoneSendError(null);
    if (!draft.account.otpConsent) {
      showError("Please consent to receiving one-time passcodes before sending a code.");
      return;
    }
    const token = await ensureBackendToken();
    if (!token && !isAuthenticated) {
      showError("Please sign in again before verifying your phone.");
      return;
    }
    const preferLegacy = sessionStatus !== "authenticated" || !token;
    if (!emailVerified) {
      showError("Verify your email before sending a code.");
      return;
    }
    if (!emailValue) {
      showError("Enter your email before sending a code.");
      return;
    }
    if (!normalizedPhone) {
      showError("Enter your phone number before sending a code.");
      return;
    }
    try {
      setSendingPhoneCode(true);
      let turnstileToken: string | null = null;
      try {
        turnstileToken = await getTurnstileToken("phone_start");
      } catch (error) {
        const turnstileMessage = readTurnstileClientError(error);
        if (turnstileMessage) {
          console.warn("Turnstile token unavailable for phone_start; continuing without token", error);
        } else {
          throw error;
        }
      }
      await startPhoneVerification({
        phoneNumber: normalizedPhone,
        email: emailValue,
        country: phoneCountry,
        preferLegacy,
        turnstileToken,
      });
      const cooldownMs = PHONE_COOLDOWN_MS;
      setPhoneCooldownExpiresAt(Date.now() + cooldownMs);
      setPhoneCooldownRemainingMs(cooldownMs);
      showInfo("We texted you a 6-digit code.");
    } catch (error) {
      const turnstileMessage = readTurnstileClientError(error);
      if (turnstileMessage) {
        setPhoneSendError(turnstileMessage);
        showError(turnstileMessage);
        return;
      }
      let cooldownMs = (error as { cooldownMs?: number }).cooldownMs ?? null;
      if (error instanceof HttpError) {
        const retryHeader = error.response.headers.get("Retry-After");
        if (retryHeader) {
          const retrySeconds = Number.parseInt(retryHeader, 10);
          if (!Number.isNaN(retrySeconds) && retrySeconds > 0) {
            cooldownMs = retrySeconds * 1000;
          }
        } else if (error.response.status === 429) {
          cooldownMs = PHONE_COOLDOWN_MS;
        }
        const envelope = await readErrorEnvelope(error);
        const fields = normalizeFieldErrors(envelope?.details?.fields as Record<string, unknown> | undefined);
        const requestId = resolveRequestId(error, envelope);
        logRequestId("intake-phone-start", requestId);
        const message = fields.phoneNumber ?? fields.phone ?? envelope?.message ?? "Could not send a code right now. Try again soon.";
        setPhoneSendError(message);
        showError(message);
      } else {
        setPhoneSendError("Could not send a code right now. Try again soon.");
        showError("Could not send a code right now. Try again soon.");
      }
      if (cooldownMs && cooldownMs > 0) {
        setPhoneCooldownExpiresAt(Date.now() + cooldownMs);
        setPhoneCooldownRemainingMs(cooldownMs);
      } else {
        setPhoneCooldownExpiresAt(null);
        setPhoneCooldownRemainingMs(0);
      }
    } finally {
      setSendingPhoneCode(false);
    }
  }, [
    draft.account.otpConsent,
    emailValue,
    emailVerified,
    normalizedPhone,
    phoneCountry,
    isAuthenticated,
    sessionStatus,
    showError,
    showInfo,
  ]);

  const handleVerifyPhoneCode = useCallback(async () => {
    const token = await ensureBackendToken();
    if (!token && !isAuthenticated) {
      showError("Please sign in again before verifying your phone.");
      return;
    }
    const preferLegacy = sessionStatus !== "authenticated" || !token;
    if (!normalizedPhone) {
      showError("Enter your phone number before confirming the code.");
      return;
    }
    if (!emailValue) {
      showError("Enter your email before confirming the code.");
      return;
    }
    if (phoneCode.trim().length < 4) {
      showError("Enter the code we sent you.");
      return;
    }
    try {
      setVerifyingPhoneCode(true);
      await checkPhoneVerification({
        phoneNumber: normalizedPhone,
        code: phoneCode.trim(),
        email: emailValue,
        country: phoneCountry,
        preferLegacy,
      });
      setPhoneVerifiedOverrideAt(new Date().toISOString());
      if (sessionStatus === "authenticated") {
        await refresh();
      }
      showSuccess("Phone verified!");
      setPhoneCode("");
    } catch (error) {
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        const fields = normalizeFieldErrors(envelope?.details?.fields as Record<string, unknown> | undefined);
        const requestId = resolveRequestId(error, envelope);
        logRequestId("intake-phone-check", requestId);
        const message = fields.code ?? envelope?.message ?? "That code did not work. Try again.";
        showError(message);
      } else {
        showError("We could not verify that code right now.");
      }
    } finally {
      setVerifyingPhoneCode(false);
    }
  }, [
    emailValue,
    normalizedPhone,
    phoneCode,
    phoneCountry,
    isAuthenticated,
    sessionStatus,
    refresh,
    showError,
    showSuccess,
  ]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("account")) return;
    if (!emailVerified) {
      showError("Verify your email before continuing.");
      return;
    }
    if (!phoneValue) {
      showError("Add your phone number before continuing.");
      return;
    }
    if (!phoneVerified) {
      showError("Verify your phone before continuing.");
      return;
    }
    if (next) {
      setCurrentStep(next.id);
      void saveDraft({ background: true });
      navigate(next.path);
    }
  };

  return (
    <>
      <div className="space-y-8">
        {!isAuthenticated && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-xl font-semibold text-slate-900">Sign in with Google</h2>
            <p className="mt-2 text-sm text-slate-600">
              Use a trusted provider to sign in before continuing your intake.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={() => void handleOAuthSignIn("google")}
                disabled={oauthBusyProvider !== null}
              >
                Continue with Google
              </button>
              {appleEnabled && (
                <button
                  type="button"
                  className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
                  onClick={() => void handleOAuthSignIn("apple")}
                  disabled={oauthBusyProvider !== null}
                >
                  Continue with Apple
                </button>
              )}
            </div>
            {oauthError && <p className="mt-3 text-sm text-rose-600">{oauthError}</p>}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-xl font-semibold text-slate-900">Verify your contact info</h2>
          <p className="mt-2 text-sm text-slate-600">
            Verify both your email and phone number so we can reach you about concierge updates and next steps promptly.
          </p>
          {sessionError && (
            <p className="mt-2 text-sm font-medium text-amber-600">
              {sessionError} Refresh the page if the issue continues.
            </p>
          )}
        </div>

        <form className="space-y-8" onSubmit={handleSubmit}>
          <fieldset className="space-y-4">
            <legend className="text-lg font-semibold text-slate-900">Email address</legend>
            <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                Email
              </label>
              {emailLocked ? (
                <div className="mt-2 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <span className="font-medium text-slate-900">{emailValue}</span>
                  <button
                    type="button"
                    className="text-sm font-medium text-brand-600 underline-offset-2 hover:underline"
                    onClick={handleUnlockEmail}
                  >
                    Use a different email
                  </button>
                </div>
              ) : (
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  className={`mt-2 w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
                    fieldErrors["account.email"] ? "border-red-500" : "border-slate-300"
                  }`}
                  value={emailValue}
                  onChange={(event) => handleEmailChange(event.target.value)}
                />
              )}
              {fieldErrors["account.email"] && (
                <p className="mt-1 text-sm text-red-600" role="alert">
                  {fieldErrors["account.email"]}
                </p>
              )}
              {!isAuthenticated || useDifferentEmail ? (
                <>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={handleSendVerification}
                      disabled={emailLocked || sendingEmail || cooldownActive || sessionStatus === "loading"}
                      className={`inline-flex items-center rounded-md px-3 py-1.5 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed ${
                        emailLocked
                          ? "bg-emerald-100 text-emerald-700"
                          : sendingEmail
                            ? "bg-brand-300 text-white"
                            : cooldownActive
                              ? "bg-slate-200 text-slate-600"
                              : "bg-brand-600 text-white hover:bg-brand-700"
                      }`}
                    >
                      {emailLocked
                        ? "Email verified"
                        : sendingEmail
                          ? "Sending..."
                          : hasRequestedEmail
                            ? "Resend link"
                            : "Send link"}
                    </button>
                    {cooldownActive && (
                      <span className="text-xs text-slate-500">
                        You can resend in {formatSeconds(cooldownSeconds)}.
                      </span>
                    )}
                    {sessionLoading && <span className="text-xs text-slate-500">Checking your session...</span>}
                  </div>
                  {verificationPending && (
                    <p className="mt-2 text-xs font-semibold text-amber-600">
                      Check your inbox for the verification link. Once you click it, this page will refresh automatically.
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-3 text-xs text-slate-500">You are signed in, so your email is already verified.</p>
              )}
            </div>
          </fieldset>

          <fieldset className="space-y-4">
            <legend className="text-lg font-semibold text-slate-900">Phone number</legend>
            <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-sm text-slate-600">
                We'll text you a one-time code to confirm this number. A verified phone number is required for concierge coordination.
              </p>
              <div className="mt-3 flex flex-col gap-3 md:flex-row">
                <label className="flex w-full flex-col gap-1 md:w-64">
                  <span className="text-xs font-medium text-slate-600">Country</span>
                  <select
                    className="rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                    value={phoneCountry}
                    onChange={(event) => setPhoneCountry(event.target.value as PhoneCountryCode)}
                    disabled={phoneLocked}
                  >
                    {PHONE_COUNTRY_OPTIONS.map((option) => (
                      <option key={option.code} value={option.code}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex w-full flex-col gap-1">
                  <span className="text-xs font-medium text-slate-600">Phone number</span>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md border border-slate-300 bg-slate-50 px-2 py-2 text-sm text-slate-600">
                      {selectedDial}
                    </span>
                    <input
                      type="tel"
                      className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
                        fieldErrors["account.phone"] ? "border-red-500" : "border-slate-300"
                      }`}
                      value={phoneValue.startsWith("+") ? phoneValue.slice(selectedDial.length) : phoneValue}
                      onChange={(event) => handlePhoneChange(event.target.value)}
                      disabled={phoneLocked}
                    />
                  </div>
                </label>
              </div>
              {fieldErrors["account.phone"] && (
                <p className="mt-1 text-sm text-red-600" role="alert">
                  {fieldErrors["account.phone"]}
                </p>
              )}
              {phoneVerified && !phoneValue && (
                <p className="mt-2 text-xs text-slate-500">
                  Your phone is verified on your account. Enter the number to continue.
                </p>
              )}
              {!phoneVerified && (
                <div className="mt-4">
                  <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      className={`mt-1 h-5 w-5 rounded border ${fieldErrors["account.otpConsent"] ? "border-red-500" : "border-slate-300"} text-brand-600 focus:ring-brand-500`}
                      checked={Boolean(draft.account.otpConsent)}
                      onChange={(event) => updateDraft("account", { otpConsent: event.target.checked })}
                    />
                    <span>
                      I consent to Duet sending one-time passcodes to verify this phone number.
                    </span>
                  </label>
                  {fieldErrors["account.otpConsent"] && (
                    <p className="mt-2 text-sm text-red-600" role="alert">
                      {fieldErrors["account.otpConsent"]}
                    </p>
                  )}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleSendPhoneCode}
                  disabled={
                    sendingPhoneCode ||
                    phoneVerified ||
                    phoneCooldownActive ||
                    !phoneValue ||
                    !isAuthenticated ||
                    (!draft.account.otpConsent && !phoneVerified)
                  }
                  className={`inline-flex items-center rounded-md px-3 py-1.5 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed ${
                    phoneVerified
                      ? "bg-emerald-100 text-emerald-700"
                      : sendingPhoneCode
                        ? "bg-brand-300 text-white"
                        : phoneCooldownActive
                          ? "bg-slate-200 text-slate-600"
                          : "bg-brand-600 text-white hover:bg-brand-700"
                  }`}
                >
                  {phoneVerified ? "Phone verified" : sendingPhoneCode ? "Sending..." : "Send code"}
                </button>
                {phoneCooldownActive && (
                  <span className="text-xs text-slate-500">
                    You can resend the code in {formatSeconds(phoneCooldownSeconds)}.
                  </span>
                )}
                {phoneVerificationPending && (
                  <span className="text-xs font-semibold text-amber-600">Verify your phone to continue.</span>
                )}
                {phoneVerified && (
                  <span className="text-xs text-slate-500">
                    Verified {phoneVerifiedAt ? new Date(phoneVerifiedAt).toLocaleString() : ""}.
                  </span>
                )}
              </div>
              {phoneSendError && (
                <p className="mt-2 text-xs font-semibold text-red-600" role="alert">
                  {phoneSendError}
                </p>
              )}
              {phoneVerificationPending && (
                <div className="mt-4 space-y-2">
                  <label htmlFor="phone-code" className="block text-xs font-medium text-slate-600">
                    Enter the 6-digit code
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      id="phone-code"
                      name="phone-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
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
                          ? "bg-slate-200 text-slate-600"
                          : "bg-brand-600 text-white hover:bg-brand-700"
                      }`}
                    >
                      {verifyingPhoneCode ? "Verifying..." : "Confirm code"}
                    </button>
                  </div>
                </div>
              )}
            </div>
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
      </div>
      {toast ? <Toast message={toast.message} variant={toast.variant} onClose={dismiss} /> : null}
    </>
  );
}


