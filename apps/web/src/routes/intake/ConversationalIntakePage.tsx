import { useEffect, useMemo, useState } from "react";
import type { ChangeEvent } from "react";

import { conversationSteps, intakeQuestions, type IntakeQuestion, type IntakeQuestionId } from "../../config/intakeQuestions";
import type { IntakeDraft } from "../../schemas/intake";
import { generateProfileStoryStub, type ProfileStory } from "../../lib/profileStory";
import { fetchProfileStory } from "../../api/profileStory";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";

type Primitive = string | number | boolean | null | undefined | string[];

export function resolveDurableIntakeStep(stepId: string): string {
  if (stepId === "intro-account") return "account";
  if (stepId === "consent") return "review";
  return stepId;
}

function getValueByPath(draft: IntakeDraft, path: IntakeQuestionId): Primitive {
  const segments = path.split(".");
  let current: any = draft;
  for (const segment of segments) {
    if (current == null) return undefined;
    current = current[segment];
  }
  return current as Primitive;
}

function setValueByPath(
  draft: IntakeDraft,
  path: IntakeQuestionId,
  value: Primitive
): Partial<IntakeDraft> {
  const [section, ...rest] = path.split(".");
  const nextSection = { ...(draft as any)[section] };
  let cursor: any = nextSection;
  for (let i = 0; i < rest.length - 1; i += 1) {
    const key = rest[i];
    cursor[key] = { ...(cursor[key] ?? {}) };
    cursor = cursor[key];
  }
  cursor[rest[rest.length - 1]] = value;
  return { [section]: nextSection } as Partial<IntakeDraft>;
}

function QuestionRenderer({
  question,
  value,
  onChange,
  error
}: {
  question: IntakeQuestion;
  value: Primitive;
  onChange: (v: Primitive) => void;
  error?: string | undefined;
}) {
  const inputClass = error ? "w-full rounded border px-3 py-2 border-red-400 bg-red-50" : "w-full rounded border px-3 py-2";
  const handleText = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value);
  const handleNumber = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === "") {
      onChange(undefined);
      return;
    }
    const num = Number(raw);
    onChange(Number.isFinite(num) ? num : undefined);
  };

  if (question.type === "boolean") {
    return (
      <div className="flex gap-3">
        {["yes", "no"].map((opt) => (
          <label key={opt} className="flex items-center gap-2">
            <input
              type="radio"
              name={question.id}
              value={opt}
              checked={value === (opt === "yes")}
              onChange={() => onChange(opt === "yes")}
            />
            <span>{opt === "yes" ? "Yes" : "No"}</span>
          </label>
        ))}
      </div>
    );
  }

  if (question.type === "single_choice") {
    if (question.options && question.options.length) {
      return (
        <div className="flex flex-col gap-2">
          {question.options.map((opt) => (
            <label key={opt.id} className="flex items-center gap-2">
              <input
                type="radio"
                name={question.id}
                value={String(opt.value)}
                checked={value === opt.value}
                onChange={() => onChange(opt.value)}
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      );
    }
    return <input className={inputClass} value={(value as string | undefined) ?? ""} onChange={handleText} />;
  }

  if (question.type === "multi_choice") {
    if (question.options && question.options.length) {
      const set = new Set((value as string[]) ?? []);
      return (
        <div className="flex flex-col gap-2">
          {question.options.map((opt) => {
            const checked = set.has(String(opt.value));
            return (
              <label key={opt.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    const next = new Set(set);
                    if (checked) {
                      next.delete(String(opt.value));
                    } else {
                      next.add(String(opt.value));
                    }
                    onChange(Array.from(next));
                  }}
                />
                <span>{opt.label}</span>
              </label>
            );
          })}
        </div>
      );
    }
    return (
      <textarea
        className={inputClass}
        rows={3}
        placeholder="Comma-separated"
        value={Array.isArray(value) ? (value as string[]).join(", ") : ""}
        onChange={(e) =>
          onChange(
            e.target.value
              .split(",")
              .map((v) => v.trim())
              .filter(Boolean)
          )
        }
      />
    );
  }

  if (question.type === "number") {
    return (
      <input
        className={inputClass}
        type="number"
        value={value === null || value === undefined ? "" : String(value)}
        onChange={handleNumber}
      />
    );
  }

  // free_text / scale fallback
  return (
    <textarea
      className={inputClass}
      rows={question.type === "free_text" ? 3 : 2}
      value={(value as string | undefined) ?? ""}
      onChange={handleText}
    />
  );
}

export function ConversationalIntakePage() {
  const {
    draft,
    updateDraft,
    submitDraft,
    submitStatus,
    submitError,
    submitRetryable,
    validationErrors,
    fieldErrors,
    validateSection,
    setCurrentStep
  } = useIntakeWizard();

  const [stepId, setStepId] = useState(conversationSteps[0]?.id ?? "");
  const [story, setStory] = useState<ProfileStory | null>(null);
  const [storyStatus, setStoryStatus] = useState<"idle" | "loading" | "done" | "error">("idle");

  const step = useMemo(() => conversationSteps.find((s) => s.id === stepId) ?? conversationSteps[0], [stepId]);
  const stepIndex = useMemo(() => conversationSteps.findIndex((s) => s.id === step?.id), [step]);
  const stepSections = useMemo(
    () => Array.from(new Set(step.questionIds.map((id) => id.split(".")[0]))),
    [step.questionIds]
  );

  const trackEvent = (name: string, props?: Record<string, unknown>) => {
    if (typeof window !== "undefined" && (window as any).analytics?.track) {
      (window as any).analytics.track(name, props ?? {});
    }
  };

  useEffect(() => {
    trackEvent("intake_conversational_step_view", { stepId: step.id, stepIndex });
  }, [step.id, stepIndex]);

  useEffect(() => {
    if (submitStatus === "success" || submitStatus === "error") {
      trackEvent("intake_conversational_submit_complete", { status: submitStatus });
    }
  }, [submitStatus]);

  const handleChange = (question: IntakeQuestion, nextValue: Primitive) => {
    const updates = setValueByPath(draft, question.id, nextValue);
    const section = question.id.split(".")[0] as keyof IntakeDraft;
    updateDraft(section, updates[section] as any);
  };

  const goToStep = (nextId?: string) => {
    if (!nextId) return;
    setStepId(nextId);
    setCurrentStep(resolveDurableIntakeStep(nextId));
  };

  const validateStepSections = () => {
    const sections = new Set(step.questionIds.map((id) => id.split(".")[0] as keyof IntakeDraft));
    let ok = true;
    sections.forEach((section) => {
      ok = validateSection(section) && ok;
    });
    return ok;
  };

  const handleNext = async () => {
    if (!validateStepSections()) return;
    const nextStep = conversationSteps[stepIndex + 1];
    if (!nextStep) {
      setStoryStatus("loading");
      try {
        const generated = await fetchProfileStory(draft);
        setStory(generated);
        setStoryStatus("done");
        trackEvent("intake_conversational_profile_story_generated", { ok: true });
      } catch (error) {
        try {
          const fallback = await generateProfileStoryStub({ intake: draft });
          setStory(fallback);
          setStoryStatus("done");
          trackEvent("intake_conversational_profile_story_generated", { ok: true, fallback: true });
        } catch (fallbackError) {
          setStoryStatus("error");
          trackEvent("intake_conversational_profile_story_generated", {
            ok: false,
            error: (error as Error).message ?? (fallbackError as Error).message
          });
        }
      }
      return;
    }
    trackEvent("intake_conversational_step_next", { from: step.id, to: nextStep.id });
    goToStep(nextStep.id);
  };

  const handleBack = () => {
    const prev = conversationSteps[stepIndex - 1];
    if (prev) {
      trackEvent("intake_conversational_step_back", { from: step.id, to: prev.id });
      goToStep(prev.id);
    }
  };

  const handleSubmit = async () => {
    trackEvent("intake_conversational_submit_attempt");
    await submitDraft();
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6">
        <p className="text-sm text-slate-500">
          Step {stepIndex + 1} of {conversationSteps.length}
        </p>
        <h1 className="text-2xl font-semibold">{step.title}</h1>
        {step.description && <p className="text-slate-600">{step.description}</p>}
      </div>

      <div className="space-y-6">
        {step.questionIds.map((qid) => {
          const question = intakeQuestions.find((q) => q.id === qid);
          if (!question) return null;
          const value = getValueByPath(draft, qid);
          const errorMessage = fieldErrors[qid];
          return (
            <div key={qid} className="space-y-2">
              <div>
                <div className="font-medium">{question.title}</div>
                {question.description && <p className="text-sm text-slate-600">{question.description}</p>}
              </div>
              <QuestionRenderer
                question={question}
                value={value}
                onChange={(v) => handleChange(question, v)}
                error={errorMessage}
              />
              {errorMessage && <p className="text-xs text-red-600">{errorMessage}</p>}
              {question.required ? <p className="text-xs text-slate-500">Required</p> : null}
            </div>
          );
        })}
      </div>

      {stepSections.some((sec) => validationErrors[sec]) && (
        <div className="mt-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
          Please fix the required fields above before continuing.
        </div>
      )}

      <div className="mt-8 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleBack}
          disabled={stepIndex === 0}
          className="rounded border px-4 py-2 disabled:opacity-50"
        >
          Back
        </button>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleNext}
            className="rounded bg-slate-900 px-4 py-2 text-white"
          >
            {stepIndex === conversationSteps.length - 1 ? "Finish & preview" : "Next"}
          </button>
        </div>
      </div>

      {storyStatus !== "idle" && (
        <div className="mt-8 rounded border px-4 py-3">
          <h2 className="text-lg font-semibold">Profile story preview</h2>
          {storyStatus === "loading" && <p className="text-sm text-slate-600">Generating...</p>}
          {storyStatus === "error" && <p className="text-sm text-red-600">Could not generate a preview.</p>}
          {story && (
            <div className="space-y-2">
              <p className="text-slate-800">{story.summary}</p>
              {story.tagline && <p className="text-sm text-slate-600">{story.tagline}</p>}
            </div>
          )}
        </div>
      )}

      {storyStatus === "done" && (
        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitStatus === "submitting"}
            className="rounded bg-emerald-600 px-4 py-2 text-white disabled:opacity-50"
          >
            {submitStatus === "submitting"
              ? "Submitting..."
              : submitRetryable && submitStatus === "error"
              ? "Try again"
              : "Submit intake"}
          </button>
          {submitError && <p className="text-sm text-red-600">{submitError}</p>}
          {Object.values(validationErrors).length > 0 && (
            <p className="text-sm text-red-600">Some required fields are missing. Please review.</p>
          )}
          {Object.values(fieldErrors).length > 0 && (
            <p className="text-sm text-red-600">Some answers need attention. Please review.</p>
          )}
        </div>
      )}
    </div>
  );
}
