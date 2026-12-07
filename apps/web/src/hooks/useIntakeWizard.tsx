import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { ZodError, type ZodIssue } from "zod";

import { useSession } from "./useSession";
import { useAuthSession } from "./useAuthSession";

import {
  buildSubmitPayload,
  createEmptyDraft,
  intakeDraftSchema,
  intakeSectionSchemas,
  pruneDraftForSave,
  sanitizeIntakeValue,
  type IntakeDraft,
  type IntakeSubmitInput,
} from "../schemas/intake";
import { fetchIntakeDraft, saveIntakeDraft as saveIntakeDraftRecord, submitIntakeDraftLegacy } from "../api/intakeDraft";
import { setLocalIntakeProgress } from "../api/intakeStatus";
import { writeLocalIntakeDraft } from "../api/intakeStorage";
import { HttpError } from "../api/http";
import { getTurnstileToken, isTurnstileConfigured } from "../lib/turnstile";
import {
  isRetryableError,
  logRequestId,
  normalizeFieldErrors,
  readErrorEnvelope,
  resolveRequestId,
} from "../api/errorEnvelope";

type SaveDraftOptions = {
  background?: boolean;
  currentStep?: string;
};

type SessionReauthStatus = "idle" | "pending" | "sent" | "error";

const EMAIL_VERIFICATION_TURNSTILE_ACTION = "email_verification";
const TURNSTILE_SERVER_MESSAGE = "Complete the security check and try again.";
const TURNSTILE_CLIENT_MESSAGE = "Security check failed. Please disable blockers/VPN and try again.";
const TURNSTILE_SERVER_REASONS = new Set(["turnstile_required", "turnstile_failed"]);

// The backend answers the same way for new, unverified and already-verified
// addresses, so the copy must not claim an email was definitely sent.
function sessionLinkSentMessage(email: string | null | undefined) {
  return email
    ? `If ${email} needs verifying, we've sent a link to confirm your email address.`
    : "If your email needs verifying, we've sent a link to confirm it.";
}

async function isTurnstileRejection(error: unknown): Promise<boolean> {
  if (!(error instanceof HttpError) || error.response.status !== 400) {
    return false;
  }
  const envelope = await readErrorEnvelope(error);
  const reason = envelope?.details?.reason;
  return typeof reason === "string" && TURNSTILE_SERVER_REASONS.has(reason);
}

export type IntakeWizardContextValue = {
  draft: IntakeDraft;
  updateDraft: <K extends keyof IntakeDraft>(section: K, updates: Partial<IntakeDraft[K]>) => void;
  resetDraft: () => void;
  saving: boolean;
  loadingDraft: boolean;
  /** The signed-in member's saved draft could not be loaded; saving stays paused until `loadDraft` succeeds. */
  draftLoadFailed: boolean;
  saveDraft: (options?: SaveDraftOptions) => Promise<boolean>;
  loadDraft: (email: string) => Promise<void>;
  submitDraft: () => Promise<void>;
  submitStatus: "idle" | "submitting" | "success" | "error";
  submitResult: { submittedAt: string; submission: IntakeSubmitInput } | null;
  submitError: string | null;
  submitRetryable: boolean;
  currentStep: string;
  setCurrentStep: (step: string) => void;
  validationErrors: Record<string, string>;
  fieldErrors: Record<string, string>;
  validateSection: (section: keyof IntakeDraft) => boolean;
  sessionErrorMessage: string | null;
  sessionReauthStatus: SessionReauthStatus;
  resendSessionLink: () => Promise<void>;
};

const SECTION_KEYS = Object.keys(intakeSectionSchemas) as Array<keyof IntakeDraft>;
const SECTION_SET = new Set(SECTION_KEYS);

const SUBMISSION_EMAIL_KEY = "duet:lastSubmittedEmail";
const DRAFT_LOAD_PAUSED_MESSAGE =
  "We couldn't load your saved details, so saving is paused to protect them. Choose Try again at the top of the page, or reload.";

type IssueLike = { path: (string | number)[]; message: string };

const IntakeWizardContext = createContext<IntakeWizardContextValue | undefined>(undefined);

export function IntakeWizardProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<IntakeDraft>(() => createEmptyDraft());
  const [saving, setSaving] = useState(false);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [draftLoadFailed, setDraftLoadFailed] = useState(false);
  const [currentStep, setCurrentStep] = useState("account");
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitStatus, setSubmitStatus] = useState<IntakeWizardContextValue["submitStatus"]>("idle");
  const [submitResult, setSubmitResult] = useState<IntakeWizardContextValue["submitResult"]>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitRetryable, setSubmitRetryable] = useState(false);
  const [sessionReauthStatus, setSessionReauthStatus] = useState<SessionReauthStatus>("idle");
  const [sessionMessageOverride, setSessionMessageOverride] = useState<string | null>(null);

  const {
    session,
    status: sessionStatus,
    loading: sessionLoading,
    refresh: refreshSession,
    saveDraft: saveDraftToServer,
    submitDraft: submitDraftToServer,
    error: sessionError,
    startEmail: resendSignInLink,
  } = useSession();
  const { session: authSession, loading: authSessionLoading } = useAuthSession();

  const lastLocalPrefillRef = useRef<string | null>(null);
  const authenticatedDraftReadyKeyRef = useRef<string | null>(null);
  const previousAuthenticatedDraftKeyRef = useRef<string | null>(null);
  const accountEmail = useMemo(() => (draft.account.email ?? "").trim(), [draft.account.email]);
  const authUserId = authSession?.user?.id ?? null;
  const authEmail = authSession?.user?.email ?? null;
  const authenticatedUserId = authUserId ?? session?.user.id ?? null;
  const authenticatedDraftEmail = (authEmail ?? session?.user.email ?? "").trim().toLowerCase();
  const hasAuthenticatedDraftSession =
    sessionStatus === "authenticated" || Boolean(authUserId || authEmail);
  const authResolutionPending =
    authSessionLoading ||
    sessionStatus === "loading" ||
    sessionStatus === "initial" ||
    sessionLoading;
  const authenticatedDraftKey =
    hasAuthenticatedDraftSession && (authenticatedUserId || authenticatedDraftEmail)
      ? `${authenticatedUserId ?? "user"}:${authenticatedDraftEmail || "email"}`
      : null;
  const hasMeaningfulAnswers = useMemo(() => hasMeaningfulDraftData(draft), [draft]);

  useEffect(() => {
    setLoadingDraft(authResolutionPending);
  }, [authResolutionPending]);

  useEffect(() => {
    if (sessionStatus === "authenticated") {
      setSessionReauthStatus("idle");
      setSessionMessageOverride(null);
    }
  }, [sessionStatus]);

  useEffect(() => {
    if (!session || sessionStatus !== "authenticated") {
      return;
    }

    const sessionEmail = (session.user.email ?? "").trim();
    if (sessionEmail && draft.account.email !== sessionEmail) {
      persistSubmittedEmail(sessionEmail);
      setDraft((prev) => ({
        ...prev,
        account: {
          ...prev.account,
          email: sessionEmail,
        },
      }));
    }

  }, [session, sessionStatus, draft.account.email]);

  useEffect(() => {
    if (!authenticatedDraftKey) {
      return;
    }

    previousAuthenticatedDraftKeyRef.current = authenticatedDraftKey;
    authenticatedDraftReadyKeyRef.current = null;
    lastLocalPrefillRef.current = null;
    let active = true;
    const emptyAccountDraft = createEmptyDraft();
    if (authenticatedDraftEmail) {
      emptyAccountDraft.account.email = authenticatedDraftEmail;
    }
    setDraft(emptyAccountDraft);
    setSubmitStatus("idle");
    setSubmitResult(null);
    setSubmitError(null);
    setSubmitRetryable(false);
    setLoadingDraft(true);
    setDraftLoadFailed(false);
    setValidationErrors((prev) => {
      const next = { ...prev };
      delete next.account;
      delete next.network;
      return next;
    });

    const loadAuthenticatedDraft = async () => {
      try {
        const saved = await fetchIntakeDraft({
          userId: authenticatedUserId,
          email: authenticatedDraftEmail || null,
          authenticated: true,
        });
        if (!active) {
          return;
        }

        if (!saved) {
          authenticatedDraftReadyKeyRef.current = authenticatedDraftKey;
          // A late empty response must render the ready state even when the
          // initial empty draft and auth-loading state have not changed.
          setDraft({ ...emptyAccountDraft });
          return;
        }

        const parsed = intakeDraftSchema.parse(saved);
        const accountDraft = mergeWithDefaults(parsed);
        if (authenticatedDraftEmail) {
          accountDraft.account.email = authenticatedDraftEmail;
        }
        setDraft(accountDraft);
        authenticatedDraftReadyKeyRef.current = authenticatedDraftKey;
      } catch (error) {
        if (!active) {
          return;
        }
        console.error("authenticated draft load error", error);
        setDraftLoadFailed(true);
        setValidationErrors((prev) => ({
          ...prev,
          account: DRAFT_LOAD_PAUSED_MESSAGE,
        }));
      } finally {
        if (active) {
          setLoadingDraft(false);
        }
      }
    };

    void loadAuthenticatedDraft();
    return () => {
      active = false;
    };
  }, [authenticatedDraftEmail, authenticatedDraftKey, authenticatedUserId]);

  useEffect(() => {
    if (authenticatedDraftKey) {
      return;
    }
    if (!previousAuthenticatedDraftKeyRef.current) {
      return;
    }

    previousAuthenticatedDraftKeyRef.current = null;
    authenticatedDraftReadyKeyRef.current = null;
    lastLocalPrefillRef.current = null;
    setDraftLoadFailed(false);
    setDraft(createEmptyDraft());
    setCurrentStep("account");
    setValidationErrors({});
    setFieldErrors({});
  }, [authenticatedDraftKey]);

  useEffect(() => {
    if (authResolutionPending || hasAuthenticatedDraftSession || authenticatedDraftKey) {
      return;
    }
    const storedEmail = readStoredEmail();
    if (!storedEmail || accountEmail) {
      return;
    }
    setDraft((prev) => ({
      ...prev,
      account: {
        ...prev.account,
        email: storedEmail,
      },
    }));
  }, [accountEmail, authResolutionPending, authenticatedDraftKey, hasAuthenticatedDraftSession]);

  useEffect(() => {
    if (authResolutionPending || hasAuthenticatedDraftSession || authenticatedDraftKey) {
      return;
    }
    const normalizedEmail = accountEmail ? accountEmail.toLowerCase() : null;
    if (!normalizedEmail) {
      return;
    }
    const key = `anonymous:${normalizedEmail}`;
    if (lastLocalPrefillRef.current === key) {
      return;
    }
    if (hasMeaningfulAnswers) {
      lastLocalPrefillRef.current = key;
      return;
    }
    let active = true;
    const loadAnonymousDraft = async () => {
      const saved = await fetchIntakeDraft({
        userId: null,
        email: normalizedEmail,
        authenticated: false,
      });
      if (!active) {
        return;
      }
      if (!saved) {
        lastLocalPrefillRef.current = key;
        return;
      }
      try {
        const parsed = intakeDraftSchema.parse(saved);
        setDraft((prev) => mergeDraftForHydration(mergeWithDefaults(parsed), prev));
        lastLocalPrefillRef.current = key;
      } catch (error) {
        console.warn("Failed to parse stored intake draft", error);
        lastLocalPrefillRef.current = key;
      }
    };
    void loadAnonymousDraft();
    return () => {
      active = false;
    };
  }, [
    accountEmail,
    authResolutionPending,
    authenticatedDraftKey,
    hasAuthenticatedDraftSession,
    hasMeaningfulAnswers,
  ]);

  const updateDraft = <K extends keyof IntakeDraft>(section: K, updates: Partial<IntakeDraft[K]>) => {
    if (section === "account" && Object.prototype.hasOwnProperty.call(updates, "email")) {
      const nextEmailRaw = (updates as Partial<IntakeDraft["account"]>).email ?? "";
      persistSubmittedEmail(nextEmailRaw);

    }

    setDraft((prev) => {
      const next = {
        ...prev,
        [section]: {
          ...prev[section],
          ...updates,
        },
      };
      if (!authenticatedDraftKey) {
        writeLocalIntakeDraft(next, undefined, next.account.email ?? accountEmail ?? null);
      }
      return next;
    });

    clearIssues([section]);
  };

  const validateSection = (section: keyof IntakeDraft) => {
    const schema = intakeSectionSchemas[section];
    const payload = sanitizeIntakeValue(draft[section]) ?? {};

    try {
      schema.parse(payload);
      clearIssues([section]);
      return true;
    } catch (error) {
      if (error instanceof ZodError) {
        recordIssues(section, error.issues.map(normalizeIssue));
      }
      return false;
    }
  };

  const saveDraft = async (options?: SaveDraftOptions) => {
    const background = options?.background ?? false;
    const resumeStep = options?.currentStep ?? currentStep;
    const email = (draft.account.email ?? "").trim().toLowerCase();
    if (!email) {
      setValidationErrors((prev) => ({ ...prev, account: "Add an email before saving" }));
      return false;
    }

    if (
      authenticatedDraftKey &&
      authenticatedDraftReadyKeyRef.current !== authenticatedDraftKey
    ) {
      setValidationErrors((prev) => ({
        ...prev,
        account: draftLoadFailed
          ? DRAFT_LOAD_PAUSED_MESSAGE
          : "We couldn't verify your saved details yet, so saving is paused to protect them. Try again in a moment.",
      }));
      return false;
    }

    if (!background) {
      setSaving(true);
    }
    try {
      const payload = pruneDraftForSave(draft);
      if (authenticatedDraftKey) {
        await saveDraftToServer(payload, resumeStep);
      } else {
        await saveIntakeDraftRecord({
          email: accountEmail ?? null,
          draft,
          currentStep: resumeStep,
          authenticated: false,
        });
      }

      clearIssues(["account"]);
      setValidationErrors((prev) => {
        const next = { ...prev };
        delete next.network;
        return next;
      });
      return true;
    } catch (error) {
      console.error("save draft error", error);
      setValidationErrors((prev) => ({ ...prev, network: "Could not save draft right now." }));
      if (!authenticatedDraftKey) {
        void saveIntakeDraftRecord({
          email: accountEmail ?? null,
          draft,
          currentStep: resumeStep,
          authenticated: false,
        });
      }
      return false;
    } finally {
      if (!background) {
        setSaving(false);
      }
    }
  };

  const loadDraft = async (_email: string) => {
    const requestedDraftKey = authenticatedDraftKey;
    // Ignore the result if the signed-in account changed while this load was in flight.
    const isStale = () =>
      requestedDraftKey !== null && previousAuthenticatedDraftKeyRef.current !== requestedDraftKey;
    setLoadingDraft(true);
    try {
      if (authenticatedDraftKey) {
        authenticatedDraftReadyKeyRef.current = null;
        await refreshSession();
      }
      const saved = await fetchIntakeDraft({
        userId: authenticatedUserId,
        email: authenticatedDraftEmail || accountEmail || null,
        authenticated: Boolean(authenticatedDraftKey),
      });
      if (isStale()) {
        return;
      }
      if (authenticatedDraftKey) {
        const accountDraft = saved
          ? mergeWithDefaults(intakeDraftSchema.parse(saved))
          : createEmptyDraft();
        if (authenticatedDraftEmail) {
          accountDraft.account.email = authenticatedDraftEmail;
        }
        setDraft(accountDraft);
        authenticatedDraftReadyKeyRef.current = authenticatedDraftKey;
        setDraftLoadFailed(false);
        setValidationErrors((prev) => {
          const next = { ...prev };
          delete next.account;
          delete next.network;
          return next;
        });
      } else if (saved) {
        try {
          const parsed = intakeDraftSchema.parse(saved);
          setDraft((prev) => mergeDraftForHydration(mergeWithDefaults(parsed), prev));
        } catch (error) {
          console.warn("Failed to parse intake draft", error);
        }
      }
    } catch (error) {
      console.error("load draft error", error);
      if (authenticatedDraftKey && !isStale()) {
        setDraftLoadFailed(true);
        setValidationErrors((prev) => ({
          ...prev,
          account: DRAFT_LOAD_PAUSED_MESSAGE,
        }));
      }
    } finally {
      if (!isStale()) {
        setLoadingDraft(false);
      }
    }
  };

  const submitDraft = async () => {
    setSubmitStatus("submitting");
    setSubmitError(null);
    setSubmitRetryable(false);
    try {
      if (!await saveDraft({ background: true })) {
        throw new Error("Could not save your details. Please try again before submitting.");
      }
      const payload = buildSubmitPayload(draft);
      if (authenticatedDraftKey) {
        await submitDraftToServer(payload);
      } else {
        await submitIntakeDraftLegacy(payload);
      }
      const normalizedEmail = payload.account.email.trim();
      clearIssues(SECTION_KEYS);
      setSubmitResult({ submittedAt: new Date().toISOString(), submission: payload });
      persistSubmittedEmail(normalizedEmail);
      setDraft((prev) => ({
        ...prev,
        account: {
          ...prev.account,
          email: normalizedEmail,
        },
      }));
      setLocalIntakeProgress({
        userId: authUserId,
        email: authEmail ?? normalizedEmail,
        stepId: "review",
        isComplete: true,
      });
      setSubmitStatus("success");
    } catch (error) {
      if (error instanceof ZodError) {
        recordIssues("review", error.issues.map(normalizeIssue));
        setSubmitStatus("error");
        setSubmitError("Please resolve the highlighted fields.");
        return;
      }
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        const fields = normalizeFieldErrors(envelope?.details?.fields as Record<string, unknown> | undefined);
        const requestId = resolveRequestId(error, envelope);
        logRequestId("intake-submit", requestId);

        if (Object.keys(fields).length) {
          recordIssues(
            "review",
            Object.entries(fields).map(([path, message]) => ({
              path: path.split(".").filter(Boolean),
              message,
            })),
          );
          setSubmitError("Please resolve the highlighted fields.");
        } else {
          setSubmitError(envelope?.message ?? "Something went wrong submitting your intake. Try again in a moment.");
        }
        setSubmitRetryable(isRetryableError(envelope, error));
        setSubmitStatus("error");
        return;
      }
      console.error("submit intake error", error);
      setSubmitStatus("error");
      setSubmitError("Something went wrong submitting your intake. Try again in a moment.");
    }
  };

  const sessionBannerMessage = useMemo(() => {
    if (sessionMessageOverride) {
      return sessionMessageOverride;
    }
    if (sessionReauthStatus === "pending") {
      return "Sending a verification email...";
    }
    if (sessionReauthStatus === "sent") {
      return sessionLinkSentMessage(accountEmail);
    }
    if (sessionReauthStatus === "error") {
      return sessionError ?? "We couldn't send the verification email. Please try again in a moment.";
    }
    if (sessionError) {
      return `${sessionError} Sign in again from the login page to keep going.`;
    }
    return null;
  }, [accountEmail, sessionError, sessionMessageOverride, sessionReauthStatus]);

  const resendSessionLink = useCallback(async () => {
    if (!accountEmail) {
      setValidationErrors((prev) => ({
        ...prev,
        account: "Add an email on the Account step to send a verification email.",
      }));
      setSessionMessageOverride("Add your email below to send a verification email.");
      setSessionReauthStatus("error");
      return;
    }
    setSessionReauthStatus("pending");
    setSessionMessageOverride(null);
    let turnstileToken: string | null = null;
    if (isTurnstileConfigured()) {
      try {
        turnstileToken = await getTurnstileToken(EMAIL_VERIFICATION_TURNSTILE_ACTION);
      } catch (error) {
        console.warn("Turnstile token unavailable for email_verification", error);
        setSessionReauthStatus("error");
        setSessionMessageOverride(TURNSTILE_CLIENT_MESSAGE);
        return;
      }
    }
    try {
      const result = await resendSignInLink(accountEmail, turnstileToken);
      if (result?.ok !== true) {
        // A 2xx without an explicit ok:true body doesn't confirm anything was sent.
        setSessionReauthStatus("error");
        setSessionMessageOverride(
          "We couldn't confirm the verification email was sent. Please try again in a moment.",
        );
        return;
      }
      setSessionReauthStatus("sent");
      setSessionMessageOverride(sessionLinkSentMessage(accountEmail));
    } catch (error) {
      console.error("resend sign-in link error", error);
      setSessionReauthStatus("error");
      if (await isTurnstileRejection(error)) {
        setSessionMessageOverride(TURNSTILE_SERVER_MESSAGE);
        return;
      }
      const cooldownMs = (error as { cooldownMs?: unknown } | null)?.cooldownMs;
      setSessionMessageOverride(
        typeof cooldownMs === "number" && error instanceof Error && error.message
          ? error.message
          : "We couldn't send the verification email. Please try again in a moment.",
      );
    }
  }, [accountEmail, resendSignInLink]);

  const accountDataMasked =
    authResolutionPending ||
    (authenticatedDraftKey !== null &&
      authenticatedDraftReadyKeyRef.current !== authenticatedDraftKey) ||
    (authenticatedDraftKey === null && previousAuthenticatedDraftKeyRef.current !== null);
  const visibleDraft = accountDataMasked
    ? createAccountOwnedEmptyDraft(authenticatedDraftEmail)
    : draft;

  const value: IntakeWizardContextValue = {
    draft: visibleDraft,
    updateDraft,
    resetDraft: () => {
      persistSubmittedEmail(null);
      setDraft(createEmptyDraft());
      setValidationErrors({});
      setFieldErrors({});
      setSubmitStatus("idle");
      setSubmitResult(null);
      setSubmitError(null);
      setSubmitRetryable(false);
      setSessionReauthStatus("idle");
    },
    saving,
    loadingDraft: loadingDraft || accountDataMasked,
    draftLoadFailed: authenticatedDraftKey !== null && draftLoadFailed,
    saveDraft,
    loadDraft,
    submitDraft,
    submitStatus,
    submitResult: accountDataMasked ? null : submitResult,
    submitError,
    submitRetryable,
    currentStep,
    setCurrentStep,
    validationErrors,
    fieldErrors,
    validateSection,
    sessionErrorMessage: accountDataMasked ? null : sessionBannerMessage,
    sessionReauthStatus: accountDataMasked ? "idle" : sessionReauthStatus,
    resendSessionLink,
  };

  return <IntakeWizardContext.Provider value={value}>{children}</IntakeWizardContext.Provider>;

  function recordIssues(fallbackSection: keyof IntakeDraft, issues: IssueLike[]) {
    if (!issues.length) return;

    const sections = new Set<keyof IntakeDraft>();
    issues.forEach((issue) => {
      sections.add(resolveSection(issue.path, fallbackSection));
    });

    clearIssues([...sections]);

    setValidationErrors((prev) => {
      const next = { ...prev };
      sections.forEach((section) => {
        const firstIssue = issues.find((issue) => resolveSection(issue.path, fallbackSection) === section);
        if (firstIssue) {
          next[section] = firstIssue.message;
        }
      });
      return next;
    });

    setFieldErrors((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((key) => {
        if ([...sections].some((section) => key === section || key.startsWith(`${section}.`))) {
          delete next[key];
        }
      });
      issues.forEach((issue) => {
        const section = resolveSection(issue.path, fallbackSection);
        const relative = extractRelativePath(issue.path, section);
        const fieldKey = relative ? `${section}.${relative}` : section;
        next[fieldKey] = issue.message;
      });
      return next;
    });
  }

  function clearIssues(sections: Array<keyof IntakeDraft>) {
    if (!sections.length) return;

    setValidationErrors((prev) => {
      const next = { ...prev };
      sections.forEach((section) => {
        if (next[section]) {
          delete next[section];
        }
      });
      return next;
    });

    setFieldErrors((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((key) => {
        if (sections.some((section) => key === section || key.startsWith(`${section}.`))) {
          delete next[key];
        }
      });
      return next;
    });
  }

  function resolveSection(path: (string | number)[], fallback: keyof IntakeDraft): keyof IntakeDraft {
    for (const segment of path) {
      if (typeof segment === "string" && SECTION_SET.has(segment as keyof IntakeDraft)) {
        return segment as keyof IntakeDraft;
      }
    }
    return fallback;
  }

  function extractRelativePath(path: (string | number)[], section: keyof IntakeDraft) {
    if (!path.length) return "";
    const index = path.findIndex((segment) => segment === section);
    if (index >= 0) {
      return path.slice(index + 1).join(".");
    }
    for (let idx = 0; idx < path.length; idx += 1) {
      if (typeof path[idx] === "string" && SECTION_SET.has(path[idx] as keyof IntakeDraft)) {
        return path.slice(idx + 1).join(".");
      }
    }
    return path.join(".");
  }

  function readStoredEmail(): string | null {
    if (typeof window === "undefined") return null;
    try {
      const value =
        window.sessionStorage.getItem("email") ??
        window.sessionStorage.getItem(SUBMISSION_EMAIL_KEY) ??
        window.localStorage.getItem("email") ??
        window.localStorage.getItem(SUBMISSION_EMAIL_KEY);
      if (!value) return null;
      const trimmed = value.trim();
      return trimmed.length ? trimmed : null;
    } catch (error) {
      return null;
    }
  }

  function persistSubmittedEmail(email: string | null | undefined) {
    if (typeof window === "undefined") return;
    try {
      const trimmed = typeof email === "string" ? email.trim() : "";
      if (trimmed) {
        window.sessionStorage.setItem("email", trimmed);
        window.sessionStorage.setItem(SUBMISSION_EMAIL_KEY, trimmed);
        window.localStorage.setItem("email", trimmed);
        window.localStorage.setItem(SUBMISSION_EMAIL_KEY, trimmed);
      } else {
        window.sessionStorage.removeItem("email");
        window.sessionStorage.removeItem(SUBMISSION_EMAIL_KEY);
        window.localStorage.removeItem("email");
        window.localStorage.removeItem(SUBMISSION_EMAIL_KEY);
      }
    } catch (error) {
      // ignore storage errors in non-browser environments
    }
  }

  function mergeWithDefaults(incoming: IntakeDraft): IntakeDraft {
    const base = createEmptyDraft();
    SECTION_KEYS.forEach((section) => {
      const incomingSection = incoming[section];
      const baseSection = base[section];

      if (incomingSection && typeof incomingSection === "object" && !Array.isArray(incomingSection)) {
        base[section] = {
          ...baseSection,
          ...incomingSection,
        } as IntakeDraft[typeof section];

        if (section === "location" && base.location.availability) {
          base.location = {
            ...base.location,
            availability: {
              ...base.location.availability,
              ...((incomingSection as IntakeDraft["location"]).availability ?? {}),
            },
          };
        }

        if (section === "dealbreakers" && base.dealbreakers.lifestyle) {
          base.dealbreakers = {
            ...base.dealbreakers,
            lifestyle: {
              ...base.dealbreakers.lifestyle,
              ...((incomingSection as IntakeDraft["dealbreakers"]).lifestyle ?? {}),
            },
          };
        }
      } else if (incomingSection !== undefined) {
        base[section] = incomingSection as IntakeDraft[typeof section];
      }
    });
    return base;
  }
}

export function mergeDraftForHydration(incoming: IntakeDraft, existing: IntakeDraft): IntakeDraft {
  return mergeHydrationValue(incoming, existing) as IntakeDraft;
}

function mergeHydrationValue(incoming: unknown, existing: unknown): unknown {
  if (Array.isArray(incoming)) {
    if (incoming.length > 0) {
      return incoming;
    }
    return Array.isArray(existing) ? existing : incoming;
  }

  if (incoming && typeof incoming === "object") {
    const incomingRecord = incoming as Record<string, unknown>;
    const existingRecord =
      existing && typeof existing === "object" && !Array.isArray(existing)
        ? (existing as Record<string, unknown>)
        : {};
    const merged: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(existingRecord), ...Object.keys(incomingRecord)]);
    keys.forEach((key) => {
      merged[key] = mergeHydrationValue(incomingRecord[key], existingRecord[key]);
    });
    return merged;
  }

  if (typeof incoming === "string") {
    return incoming.trim().length > 0 ? incoming : typeof existing === "string" ? existing : incoming;
  }

  if (typeof incoming === "number") {
    if (Number.isFinite(incoming)) {
      return incoming;
    }
    return typeof existing === "number" && Number.isFinite(existing) ? existing : incoming;
  }

  if (typeof incoming === "boolean") {
    return incoming;
  }

  if (incoming === null || incoming === undefined) {
    return existing ?? incoming;
  }

  return incoming;
}

function normalizeIssue(issue: ZodIssue): IssueLike {
  return {
    path: issue.path,
    message: issue.message ?? "Please review this field",
  };
}

function hasMeaningfulDraftData(draft: IntakeDraft): boolean {
  const { account: _account, ...rest } = draft;
  return hasMeaningfulValue(rest);
}

function hasMeaningfulValue(value: unknown): boolean {
  if (value === null || value === undefined) {
    return false;
  }
  if (typeof value === "string") {
    return value.trim().length > 0;
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasMeaningfulValue(item));
  }
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>).some((entry) => hasMeaningfulValue(entry));
  }
  return false;
}

function createAccountOwnedEmptyDraft(email: string): IntakeDraft {
  const empty = createEmptyDraft();
  if (email) {
    empty.account.email = email;
  }
  return empty;
}

export function useIntakeWizard() {
  const ctx = useContext(IntakeWizardContext);
  if (!ctx) {
    throw new Error("useIntakeWizard must be used within IntakeWizardProvider");
  }
  return ctx;
}
