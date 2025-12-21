import { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { intakeSteps } from "../../config/intakeSteps";

const VALUES_POOL = [
  "Faith-forward",
  "Family-centered",
  "Adventure",
  "Ambition",
  "Service",
  "Creativity",
  "Community",
  "Playfulness",
];

const INTEREST_POOL = [
  "Live music",
  "Farmers markets",
  "Volunteer nights",
  "Cycling",
  "Art walks",
  "Weekend trips",
  "Book clubs",
  "Wellness",
];

export function PreferencesStep() {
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
  const currentIndex = intakeSteps.findIndex((step) => step.id === "preferences");
  const previous = intakeSteps[currentIndex - 1];
  const next = intakeSteps[currentIndex + 1];

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("preferences")) return;
    if (next) {
      setCurrentStep(next.id);
      void saveDraft({ background: true });
      navigate(next.path);
    }
  };

  const toggleValue = (value: string) => {
    const exists = (draft.preferences.values ?? []).includes(value);
    updateDraft("preferences", {
      values: exists
        ? (draft.preferences.values ?? []).filter((item) => item !== value)
        : [...(draft.preferences.values ?? []), value],
    });
  };

  const toggleInterest = (value: string) => {
    const exists = (draft.preferences.interests ?? []).includes(value);
    updateDraft("preferences", {
      interests: exists
        ? (draft.preferences.interests ?? []).filter((item) => item !== value)
        : [...(draft.preferences.interests ?? []), value],
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Preferences</legend>

        <div className="space-y-1">
          <label className="block text-sm font-medium text-slate-700">Preferred age range</label>
          <div className="flex items-center gap-2">
            <input
              id="ageMin"
              name="ageMin"
              type="number"
              min={18}
              max={99}
              aria-invalid={fieldErrors["preferences.ageMin"] ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["preferences.ageMin"] ? "border-red-500" : "border-slate-300"}`}
              value={draft.preferences.ageMin ?? ""}
              onChange={(event) =>
                updateDraft("preferences", {
                  ageMin: event.target.value ? Number(event.target.value) : undefined,
                })
              }
            />
            <span className="text-sm text-slate-500">to</span>
            <input
              id="ageMax"
              name="ageMax"
              type="number"
              min={18}
              max={99}
              aria-invalid={fieldErrors["preferences.ageMax"] ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["preferences.ageMax"] ? "border-red-500" : "border-slate-300"}`}
              value={draft.preferences.ageMax ?? ""}
              onChange={(event) =>
                updateDraft("preferences", {
                  ageMax: event.target.value ? Number(event.target.value) : undefined,
                })
              }
            />
          </div>
          {(fieldErrors["preferences.ageMin"] || fieldErrors["preferences.ageMax"]) && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["preferences.ageMin"] ?? fieldErrors["preferences.ageMax"]}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">Values you'd love to share</span>
          <div className="flex flex-wrap gap-2">
            {VALUES_POOL.map((value) => {
              const active = (draft.preferences.values ?? []).includes(value);
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => toggleValue(value)}
                  className={`rounded-full border px-4 py-2 text-xs font-medium transition ${
                    active
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-slate-300 bg-white text-slate-600 hover:border-brand-300"
                  }`}
                  aria-pressed={active}
                >
                  {value}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">Interests you'd like to highlight</span>
          <div className="flex flex-wrap gap-2">
            {INTEREST_POOL.map((value) => {
              const active = (draft.preferences.interests ?? []).includes(value);
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => toggleInterest(value)}
                  className={`rounded-full border px-4 py-2 text-xs font-medium transition ${
                    active
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-slate-300 bg-white text-slate-600 hover:border-brand-300"
                  }`}
                  aria-pressed={active}
                >
                  {value}
                </button>
              );
            })}
          </div>
        </div>
      </fieldset>

      {validationErrors.preferences && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.preferences}
        </p>
      )}

      <WizardNavigation
        onBack={previous ? () => { setCurrentStep(previous.id); navigate(previous.path); } : undefined}
        backLabel={previous ? `Back to ${previous.title}` : "Back"}
        onNext={() => undefined}
        nextLabel={next ? `Continue to ${next.title}` : "Next"}
        onSave={() => saveDraft()}
        saving={saving}
      />
    </form>
  );
}
