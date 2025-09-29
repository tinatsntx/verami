import { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { INTAKE_STEPS } from "./IntakeLayout";

const PRONOUN_OPTIONS = ["she/her", "he/him", "they/them", "she/they", "he/they"];

export function BasicsStep() {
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
  const currentIndex = INTAKE_STEPS.findIndex((step) => step.id === "basics");
  const previous = INTAKE_STEPS[currentIndex - 1];
  const next = INTAKE_STEPS[currentIndex + 1];
  const canContinue = Boolean((draft.basics.displayName ?? '').trim() && draft.basics.relationshipIntent);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("basics")) return;
    if (next) {
      setCurrentStep(next.id);
      void saveDraft({ background: true });
      navigate(next.path);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Basics</legend>
        <div className="space-y-1">
          <label htmlFor="displayName" className="block text-sm font-medium text-slate-700">
            What should we call you?
          </label>
          <input
            required
            id="displayName"
            name="displayName"
            aria-invalid={fieldErrors["basics.displayName"] ? "true" : undefined}
            className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["basics.displayName"] ? "border-red-500" : "border-slate-300"}`}
            value={draft.basics.displayName ?? ""}
            onChange={(event) => updateDraft("basics", { displayName: event.target.value })}
          />
          {fieldErrors["basics.displayName"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["basics.displayName"]}
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="birthdate" className="block text-sm font-medium text-slate-700">
              Birthdate
            </label>
            <input
              id="birthdate"
              name="birthdate"
              type="date"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
              value={draft.basics.birthdate ?? ""}
              onChange={(event) => updateDraft("basics", { birthdate: event.target.value })}
            />
            {fieldErrors["basics.birthdate"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["basics.birthdate"]}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="pronouns" className="block text-sm font-medium text-slate-700">
              Pronouns
            </label>
            <input
              id="pronouns"
              list="pronoun-options"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
              value={draft.basics.pronouns ?? ""}
              onChange={(event) => updateDraft("basics", { pronouns: event.target.value })}
            />
            <datalist id="pronoun-options">
              {PRONOUN_OPTIONS.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
            {fieldErrors["basics.pronouns"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["basics.pronouns"]}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">
            What relationship arc are you hoping for?
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { value: "long_term", label: "Long-term partnership" },
              { value: "casual", label: "Casual or undefined" },
              { value: "exploring", label: "Still exploring" },
            ].map((option) => (
              <label
                key={option.value}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm text-slate-700 transition hover:border-brand-300 ${
                  draft.basics.relationshipIntent === option.value ? "border-brand-500 bg-brand-50" : "border-slate-200"
                }`}
              >
                <input
                  required
                  type="radio"
                  name="relationshipIntent"
                  value={option.value}
                  checked={draft.basics.relationshipIntent === option.value}
                  onChange={(event) =>
                    updateDraft("basics", {
                      relationshipIntent: event.target.value as typeof draft.basics.relationshipIntent,
                    })
                  }
                  className="mt-1 h-4 w-4 text-brand-600 focus:ring-brand-500"
                />
                {option.label}
              </label>
            ))}
          </div>
          {fieldErrors["basics.relationshipIntent"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["basics.relationshipIntent"]}
            </p>
          )}
        </div>
      </fieldset>

      {validationErrors.basics && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.basics}
        </p>
      )}

      <WizardNavigation
        onBack={previous ? () => { setCurrentStep(previous.id); navigate(previous.path); } : undefined}
        onNext={() => undefined}
        onSave={() => saveDraft()}
        saving={saving}
        disableNext={!canContinue}
        nextLabel={next ? `Continue to ${next.title}` : "Next"}
        backLabel={previous ? `Back to ${previous.title}` : "Back"}
      />
    </form>
  );
}
