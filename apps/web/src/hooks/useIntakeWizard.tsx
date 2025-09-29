import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";

import { ZodError, type ZodIssue } from "zod";

import { getJSON, postJSON, HttpError } from "../api/http";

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

type SaveDraftOptions = {
  background?: boolean;
};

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
  currentStep: string;
  setCurrentStep: (step: string) => void;
  validationErrors: Record<string, string>;
  fieldErrors: Record<string, string>;
  validateSection: (section: keyof IntakeDraft) => boolean;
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
  const [lastLoadedEmail, setLastLoadedEmail] = useState<string | null>(() => {
    const stored = readStoredEmail();
    return stored ? stored.toLowerCase() : null;
  });
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitStatus, setSubmitStatus] = useState<IntakeWizardContextValue["submitStatus"]>("idle");
  const [submitResult, setSubmitResult] = useState<IntakeWizardContextValue["submitResult"]>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const updateDraft = <K extends keyof IntakeDraft>(section: K, updates: Partial<IntakeDraft[K]>) => {
    if (section === "account" && Object.prototype.hasOwnProperty.call(updates, "email")) {
      const nextEmailRaw = (updates as Partial<IntakeDraft["account"]>).email ?? "";
      persistSubmittedEmail(nextEmailRaw);

      const currentNormalized = (draft.account.email ?? "").trim().toLowerCase();
      const nextNormalized = typeof nextEmailRaw === "string" ? nextEmailRaw.trim().toLowerCase() : "";
      if (nextNormalized !== currentNormalized) {
        setLastLoadedEmail(null);
      }
    }

    setDraft((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        ...updates,
      },
    }));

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
      await postJSON("/v1/intake/save-draft", { email, draft: payload });

      clearIssues(["account"]);
      setValidationErrors((prev) => {
        const next = { ...prev };
        delete next.network;
        return next;
      });
    } catch (error) {
      if (error instanceof HttpError) {
        await handleErrorResponse(error.response, "account");
      } else {
        console.error("save draft error", error);
        setValidationErrors((prev) => ({ ...prev, network: "Could not save draft right now." }));
      }
    } finally {
      if (!background) {
        setSaving(false);
      }
    }
  };

  const loadDraft = async (email: string) => {
    const normalized = email.trim().toLowerCase();
    if (!normalized || lastLoadedEmail === normalized) return;

    setLoadingDraft(true);
    try {
      const payload = await getJSON<{ draft?: IntakeDraft }>(
        `/v1/intake/draft?email=${encodeURIComponent(normalized)}`,
      );
      if (payload?.draft) {
        const parsed = intakeDraftSchema.parse(payload.draft);
        setDraft(mergeWithDefaults(parsed));
        setLastLoadedEmail(normalized);
      }
    } catch (error) {
      if (error instanceof HttpError && error.response.status === 404) {
        return;
      }
      console.error("load draft error", error);
    } finally {
      setLoadingDraft(false);
    }
  };

  const submitDraft = async () => {
    setSubmitStatus("submitting");
    setSubmitError(null);
    try {
      const payload = buildSubmitPayload(draft);
      const data = await postJSON<{ submittedAt: string; submission: IntakeSubmitInput }>(
        "/v1/intake/submit",
        payload,
      );
      const submission = data.submission;
      const normalizedEmail = submission.account.email.trim();
      clearIssues(SECTION_KEYS);
      setSubmitResult({ submittedAt: data.submittedAt, submission });
      persistSubmittedEmail(normalizedEmail);
      setDraft((prev) => ({
        ...prev,
        account: {
          ...prev.account,
          email: normalizedEmail,
        },
      }));
      setLastLoadedEmail(normalizedEmail.toLowerCase());
      setSubmitStatus("success");
    } catch (error) {
      if (error instanceof ZodError) {
        recordIssues("review", error.issues.map(normalizeIssue));
        setSubmitStatus("error");
        setSubmitError("Please resolve the highlighted fields.");
        return;
      }
      if (error instanceof HttpError) {
        await handleErrorResponse(error.response);
        setSubmitStatus("error");
        setSubmitError("We could not submit your intake yet. Please review the highlighted fields.");
        return;
      }
      console.error("submit intake error", error);
      setSubmitStatus("error");
      setSubmitError("Something went wrong submitting your intake. Try again in a moment.");
    }
  };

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
      setLastLoadedEmail(null);
    },
    saving,
    loadingDraft,
    saveDraft,
    loadDraft,
    submitDraft,
    submitStatus,
    submitResult,
    submitError,
    currentStep,
    setCurrentStep,
    validationErrors,
    fieldErrors,
    validateSection,
  };

  return <IntakeWizardContext.Provider value={value}>{children}</IntakeWizardContext.Provider>;

  async function handleErrorResponse(response: Response, fallbackSection: keyof IntakeDraft = "review") {
    try {
      const payload = await response.json();
      if (payload?.issues) {
        const issues: IssueLike[] = payload.issues.map((issue: any) => ({
          path: Array.isArray(issue.path)
            ? issue.path
            : String(issue.field ?? "")
                .split(".")
                .filter(Boolean),
          message:
            typeof issue.message === "string" && issue.message.length > 0
              ? issue.message
              : "Please review this field",
        }));
        recordIssues(fallbackSection, issues);
        return;
      }
    } catch (jsonError) {
      console.error("error parsing validation response", jsonError);
    }
    setValidationErrors((prev) => ({
      ...prev,
      network: "Something went wrong. Please try again shortly.",
    }));
  }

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
      const value = window.sessionStorage.getItem(SUBMISSION_EMAIL_KEY);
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
        window.sessionStorage.setItem(SUBMISSION_EMAIL_KEY, trimmed);
      } else {
        window.sessionStorage.removeItem(SUBMISSION_EMAIL_KEY);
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

function normalizeIssue(issue: ZodIssue): IssueLike {
  return {
    path: issue.path,
    message: issue.message ?? "Please review this field",
  };
}

export function useIntakeWizard() {
  const ctx = useContext(IntakeWizardContext);
  if (!ctx) {
    throw new Error("useIntakeWizard must be used within IntakeWizardProvider");
  }
  return ctx;
}


