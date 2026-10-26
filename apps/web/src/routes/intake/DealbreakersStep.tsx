import { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { intakeSteps } from "../../config/intakeSteps";

const SAFETY_PRESETS = [
  "First meet in public",
  "Video check before meeting",
  "Share contact only after match",
  "No surprise guests",
  "Exit check-in with concierge",
];

export function DealbreakersStep() {
  const navigate = useNavigate();
  const {
    draft,
    updateDraft,
    validateSection,
    setCurrentStep,
    saveDraft,
    saving,
    validationErrors,
    fieldErrors,
  } = useIntakeWizard();
  const currentIndex = intakeSteps.findIndex((step) => step.id === "dealbreakers");
  const previous = intakeSteps[currentIndex - 1];
  const next = intakeSteps[currentIndex + 1];
  const lifestyle = draft.dealbreakers.lifestyle ?? { smoking: undefined, drinking: undefined, wantsKids: undefined };
  const canContinue = Boolean(lifestyle.smoking && lifestyle.drinking && lifestyle.wantsKids);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("dealbreakers")) return;
    if (next) {
      if (await saveDraft({ currentStep: next.id }) === false) return;
      setCurrentStep(next.id);
      navigate(next.path);
    }
  };

  const toggleSafety = (value: string) => {
    const exists = (draft.dealbreakers.safety ?? []).includes(value);
    updateDraft("dealbreakers", {
      safety: exists
        ? (draft.dealbreakers.safety ?? []).filter((item) => item !== value)
        : [...(draft.dealbreakers.safety ?? []), value],
    });
  };

  const toggleMustNot = (value: string) => {
    const exists = (draft.dealbreakers.mustNot ?? []).includes(value);
    updateDraft("dealbreakers", {
      mustNot: exists
        ? (draft.dealbreakers.mustNot ?? []).filter((item) => item !== value)
        : [...(draft.dealbreakers.mustNot ?? []), value],
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Deal-breakers & safety edge</legend>
        <p className="text-sm text-slate-600">Choose an answer for Smoking, Drinking, and Kids, then select Continue to Photos &amp; trust. The other choices are optional.</p>

        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">Must-not traits</span>
          <div className="flex flex-wrap gap-2">
            {["Daily smoker", "Heavy drinker", "Dismissive of kids", "Non-communicator"].map((item) => {
              const active = (draft.dealbreakers.mustNot ?? []).includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleMustNot(item)}
                  className={`rounded-full border px-4 py-2 text-xs font-medium transition ${
                    active
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-slate-300 bg-white text-slate-600 hover:border-brand-300"
                  }`}
                  aria-pressed={active}
                >
                  {item}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              { label: "Smoking", field: "smoking" as const },
              { label: "Drinking", field: "drinking" as const },
              { label: "Kids", field: "wantsKids" as const },
            ] as const
          ).map(({ label, field }) => (
            <label key={field} className="text-sm text-slate-700">
              <span className="mb-1 block font-medium">{label}</span>
              <select
                required
                className={`w-full rounded-md border px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
                  fieldErrors[`dealbreakers.lifestyle.${field}`] ? "border-red-500" : "border-slate-300"
                }`}
                aria-invalid={fieldErrors[`dealbreakers.lifestyle.${field}`] ? "true" : undefined}
                value={lifestyle[field] ?? ""}
                onChange={(event) =>
                  updateDraft("dealbreakers", {
                    lifestyle: {
                      ...lifestyle,
                      [field]: event.target.value,
                    },
                  })
                }
              >
                <option value="">Select</option>
                {field === "wantsKids" ? (
                  <>
                    <option value="yes">Wants kids</option>
                    <option value="no">Does not want kids</option>
                    <option value="open">Open to discussing</option>
                  </>
                ) : (
                  <>
                    <option value="no">Doesn't partake</option>
                    <option value="sometimes">Sometimes</option>
                    <option value="yes">Regularly</option>
                  </>
                )}
              </select>
              {fieldErrors[`dealbreakers.lifestyle.${field}`] && (
                <p className="text-sm text-red-600" role="alert">
                  {fieldErrors[`dealbreakers.lifestyle.${field}`]}
                </p>
              )}
            </label>
          ))}
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">Safety preferences</span>
          <div className="flex flex-wrap gap-2">
            {SAFETY_PRESETS.map((item) => {
              const active = (draft.dealbreakers.safety ?? []).includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => toggleSafety(item)}
                  className={`rounded-full border px-4 py-2 text-xs font-medium transition ${
                    active
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-slate-300 bg-white text-slate-600 hover:border-brand-300"
                  }`}
                  aria-pressed={active}
                >
                  {item}
                </button>
              );
            })}
          </div>
        </div>
      </fieldset>

      {validationErrors.dealbreakers && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.dealbreakers}
        </p>
      )}

      <WizardNavigation
        onBack={previous ? () => { setCurrentStep(previous.id); navigate(previous.path); } : undefined}
        backLabel="Back"
        onNext={() => undefined}
        nextLabel="Continue to Photos & trust"
        onSave={() => saveDraft()}
        saving={saving}
        disableNext={!canContinue}
        saveLabel="Save progress"
      />
    </form>
  );
}
