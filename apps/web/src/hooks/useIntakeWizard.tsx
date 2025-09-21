import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";

import { z } from "zod";

import {
  intakeWizardDraftSchema,
  type IntakeWizardDraft,
} from "@duet/shared";

export type IntakeDraft = IntakeWizardDraft;

const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:4000";

const defaultDraft: IntakeDraft = intakeWizardDraftSchema.parse({
  account: { email: "", phone: "", otpConsent: false },
  basics: { displayName: "", birthdate: "", pronouns: "", relationshipIntent: "" },
  location: {
    city: "",
    coordinates: undefined,
    willingToTravelKm: null,
    availability: { timezone: "", typicalWeek: [], budget: "" },
  },
  preferences: { ageMin: null, ageMax: null, values: [], interests: [] },
  dealbreakers: {
    mustNot: [],
    lifestyle: { smoking: "", drinking: "", wantsKids: "" },
    safety: [],
  },
  media: { photos: [], selfieVerified: false },
  review: { consentToMatchmaking: false, consentToVerification: false, notesForMatchmaker: "" },
});

export type IntakeWizardContextValue = {
  draft: IntakeDraft;
  updateDraft: <K extends keyof IntakeDraft>(section: K, updates: Partial<IntakeDraft[K]>) => void;
  resetDraft: () => void;
  saving: boolean;
  loadingDraft: boolean;
  saveDraft: () => Promise<void>;
  loadDraft: (email: string) => Promise<void>;
  currentStep: string;
  setCurrentStep: (step: string) => void;
  validationErrors: Record<string, string>;
  validateSection: (section: keyof IntakeDraft) => boolean;
};

const IntakeWizardContext = createContext<IntakeWizardContextValue | undefined>(undefined);

export function IntakeWizardProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<IntakeDraft>(defaultDraft);
  const [saving, setSaving] = useState(false);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [currentStep, setCurrentStep] = useState("account");
  const [lastLoadedEmail, setLastLoadedEmail] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});

  const updateDraft = <K extends keyof IntakeDraft>(section: K, updates: Partial<IntakeDraft[K]>) => {
    setDraft((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        ...updates,
      },
    }));
  };

  const validateSection = (section: keyof IntakeDraft) => {
    try {
      const sectionSchema = intakeWizardDraftSchema.shape[section] as z.Schema<unknown>;
      sectionSchema.parse(draft[section]);
      setValidationErrors((prev) => {
        const clone = { ...prev };
        delete clone[section];
        return clone;
      });
      return true;
    } catch (err) {
      if (err instanceof z.ZodError) {
        setValidationErrors((prev) => ({
          ...prev,
          [section]: err.issues[0]?.message ?? "Please review this section",
        }));
      }
      return false;
    }
  };

  const saveDraft = async () => {
    const email = draft.account.email.trim().toLowerCase();
    if (!email) {
      setValidationErrors((prev) => ({ ...prev, account: "Add an email before saving" }));
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`${API_URL}/v1/concierge/intake/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, draft }),
      });
      if (!response.ok) {
        throw new Error(`draft_save_failed_${response.status}`);
      }
      setValidationErrors((prev) => {
        const nextErrors = { ...prev };
        delete nextErrors.network;
        return nextErrors;
      });
    } catch (error) {
      console.error("save draft error", error);
      setValidationErrors((prev) => ({ ...prev, network: "Could not save draft right now." }));
    } finally {
      setSaving(false);
    }
  };

  const loadDraft = async (email: string) => {
    const normalized = email.trim().toLowerCase();
    if (!normalized || lastLoadedEmail === normalized) return;
    setLoadingDraft(true);
    try {
      const response = await fetch(`${API_URL}/v1/concierge/intake/draft?email=${encodeURIComponent(normalized)}`);
      if (!response.ok) return;
      const payload = await response.json();
      if (payload?.draft) {
        const parsed = intakeWizardDraftSchema.parse(payload.draft);
        setDraft(parsed);
        setLastLoadedEmail(normalized);
      }
    } catch (error) {
      console.error("load draft error", error);
    } finally {
      setLoadingDraft(false);
    }
  };

  const value: IntakeWizardContextValue = {
    draft,
    updateDraft,
    resetDraft: () => setDraft(defaultDraft),
    saving,
    loadingDraft,
    saveDraft,
    loadDraft,
    currentStep,
    setCurrentStep,
    validationErrors,
    validateSection,
  };

  return <IntakeWizardContext.Provider value={value}>{children}</IntakeWizardContext.Provider>;
}

export function useIntakeWizard() {
  const ctx = useContext(IntakeWizardContext);
  if (!ctx) {
    throw new Error("useIntakeWizard must be used within IntakeWizardProvider");
  }
  return ctx;
}