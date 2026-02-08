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
import {
  isRetryableError,
  logRequestId,
  normalizeFieldErrors,
  readErrorEnvelope,
  resolveRequestId,
} from "../api/errorEnvelope";

type SaveDraftOptions = {
  background?: boolean;
};

type SessionReauthStatus = "idle" | "pending" | "sent" | "error";

export type IntakeWizardContextValue = {
  draft: IntakeDraft;
  updateDraft: <K extends keyof IntakeDraft>(section: K, updates: Partial<IntakeDraft[K]>) => void;
  resetDraft: () => void;
  saving: boolean;
  loadingDraft: boolean;
  saveDraft: (options?: SaveDraftOptions) => Promise<void>;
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

type IssueLike = { path: (string | number)[]; message: string };

const IntakeWizardContext = createContext<IntakeWizardContextValue | undefined>(undefined);

export function IntakeWizardProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<IntakeDraft>(() => {
    const base = createEmptyDraft();
    const storedEmail = readStoredEmail();
    if (storedEmail) {
      base.account.email = storedEmail;
    }
    return base;
  });
  const [saving, setSaving] = useState(false);
  const [loadingDraft, setLoadingDraft] = useState(false);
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
  const { session: authSession } = useAuthSession();

  const lastSyncedIntakeRef = useRef<string | null>(null);
  const lastLocalPrefillRef = useRef<string | null>(null);
  const accountEmail = useMemo(() => (draft.account.email ?? "").trim(), [draft.account.email]);
  const authUserId = authSession?.user?.id ?? null;
  const authEmail = authSession?.user?.email ?? null;
  const hasMeaningfulAnswers = useMemo(() => hasMeaningfulDraftData(draft), [draft]);
  const sessionHasMeaningfulDraft = useMemo(() => {
    const payload = session?.intake?.payload;
    if (!payload || typeof payload !== "object") {
      return false;
    }
    try {
      const parsed = intakeDraftSchema.parse(payload);
      return hasMeaningfulDraftData(parsed);
    } catch {
      return false;
    }
  }, [session?.intake?.payload]);

  useEffect(() => {
    setLoadingDraft(sessionStatus === "loading" || sessionStatus === "initial" || sessionLoading);
  }, [sessionStatus, sessionLoading]);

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

    const intake = session.intake;
    if (!intake || intake.status !== "DRAFT" || !intake.payload || typeof intake.payload !== "object") {
      return;
    }

    const syncKey = `${intake.id}:${intake.updatedAt}`;
    if (lastSyncedIntakeRef.current === syncKey) {
      return;
    }

    try {
      const parsed = intakeDraftSchema.parse(intake.payload);
      const merged = mergeWithDefaults(parsed);
      if (hasMeaningfulDraftData(merged)) {
        setDraft((prev) => mergeDraftForHydration(merged, prev));
        lastSyncedIntakeRef.current = syncKey;
      }
    } catch (error) {
      console.warn("Failed to parse intake payload from session", error);
    }
  }, [session, sessionStatus, draft.account.email]);

  useEffect(() => {
    if (sessionHasMeaningfulDraft) {
      return;
    }
    const resolvedEmail = (authEmail ?? accountEmail).trim();
    const normalizedEmail = resolvedEmail ? resolvedEmail.toLowerCase() : null;
    const resolvedUserId = authUserId ?? null;
    if (!resolvedUserId && !normalizedEmail) {
      return;
    }
    const key = `${resolvedUserId ?? "user"}:${normalizedEmail ?? "email"}`;
    if (lastLocalPrefillRef.current === key) {
      return;
    }
    if (hasMeaningfulAnswers) {
      lastLocalPrefillRef.current = key;
      return;
    }
    let active = true;
    const loadDraft = async () => {
      const saved = await fetchIntakeDraft({ userId: resolvedUserId, email: normalizedEmail });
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
    void loadDraft();
    return () => {
      active = false;
    };
  }, [accountEmail, authEmail, authUserId, hasMeaningfulAnswers, sessionHasMeaningfulDraft]);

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
      writeLocalIntakeDraft(next, authUserId, authEmail ?? next.account.email ?? accountEmail ?? null);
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
    const email = (draft.account.email ?? "").trim().toLowerCase();
    if (!email) {
      setValidationErrors((prev) => ({ ...prev, account: "Add an email before saving" }));
      return;
    }

    if (!background) {
      setSaving(true);
    }
    try {
      const payload = pruneDraftForSave(draft);
      if (sessionStatus === "authenticated") {
        await saveDraftToServer(payload);
      }
      void saveIntakeDraftRecord({ userId: authUserId, email: authEmail ?? accountEmail ?? null, draft });

      clearIssues(["account"]);
      setValidationErrors((prev) => {
        const next = { ...prev };
        delete next.network;
        return next;
      });
    } catch (error) {
      console.error("save draft error", error);
      setValidationErrors((prev) => ({ ...prev, network: "Could not save draft right now." }));
      void saveIntakeDraftRecord({ userId: authUserId, email: authEmail ?? accountEmail ?? null, draft });
    } finally {
      if (!background) {
        setSaving(false);
      }
    }
  };

  const loadDraft = async (_email: string) => {
    setLoadingDraft(true);
    try {
      if (sessionStatus === "authenticated") {
        await refreshSession();
      }
      const saved = await fetchIntakeDraft({ userId: authUserId, email: authEmail ?? accountEmail ?? null });
      if (saved) {
        try {
          const parsed = intakeDraftSchema.parse(saved);
          setDraft((prev) => mergeDraftForHydration(mergeWithDefaults(parsed), prev));
        } catch (error) {
          console.warn("Failed to parse intake draft", error);
        }
      }
    } catch (error) {
      console.error("load draft error", error);
    } finally {
      setLoadingDraft(false);
    }
  };

  const submitDraft = async () => {
    setSubmitStatus("submitting");
    setSubmitError(null);
    setSubmitRetryable(false);
    try {
      await saveDraft({ background: true });
      const payload = buildSubmitPayload(draft);
      if (sessionStatus === "authenticated") {
        await submitDraftToServer(payload);
      } else {
        await submitIntakeDraftLegacy(payload);
      }
      await submitDraftToServer(payload);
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
      return "Sending you a new sign-in link...";
    }
    if (sessionReauthStatus === "sent") {
      return accountEmail
        ? `We just emailed ${accountEmail}. Follow the link to sign back in.`
        : "We just emailed you a new sign-in link.";
    }
    if (sessionReauthStatus === "error") {
      return sessionError ?? "We couldn't send the sign-in link. Please try again in a moment.";
    }
    if (sessionError) {
      return accountEmail
        ? `${sessionError} Send yourself a new sign-in link to continue.`
        : `${sessionError} Add your email on the Account step to request a new sign-in link.`;
    }
    return null;
  }, [accountEmail, sessionError, sessionMessageOverride, sessionReauthStatus]);

  const resendSessionLink = useCallback(async () => {
    if (!accountEmail) {
      setValidationErrors((prev) => ({
        ...prev,
        account: "Add an email on the Account step to request a new sign-in link.",
      }));
      setSessionMessageOverride("Add your email below to request a new sign-in link.");
      setSessionReauthStatus("error");
      return;
    }
    try {
      setSessionReauthStatus("pending");
      setSessionMessageOverride(null);
      await resendSignInLink(accountEmail);
      setSessionReauthStatus("sent");
      setSessionMessageOverride(`We just emailed ${accountEmail}. Follow the link to sign back in.`);
    } catch (error) {
      console.error("resend sign-in link error", error);
      setSessionReauthStatus("error");
      setSessionMessageOverride("We couldn't send the sign-in link. Please try again in a moment.");
    }
  }, [accountEmail, resendSignInLink]);

  const value: IntakeWizardContextValue = {
    draft,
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
    loadingDraft,
    saveDraft,
    loadDraft,
    submitDraft,
    submitStatus,
    submitResult,
    submitError,
    submitRetryable,
    currentStep,
    setCurrentStep,
    validationErrors,
    fieldErrors,
    validateSection,
    sessionErrorMessage: sessionBannerMessage,
    sessionReauthStatus,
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

export function useIntakeWizard() {
  const ctx = useContext(IntakeWizardContext);
  if (!ctx) {
    throw new Error("useIntakeWizard must be used within IntakeWizardProvider");
  }
  return ctx;
}
