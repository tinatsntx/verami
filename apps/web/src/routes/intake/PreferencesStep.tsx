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

const POLITICAL_LEANING_OPTIONS = [
  { value: "conservative", label: "Conservative" },
  { value: "moderate", label: "Moderate" },
  { value: "liberal", label: "Liberal" },
  { value: "other", label: "Other / Not listed" },
  { value: "prefer_not", label: "Prefer not to say" },
] as const;

const POLITICAL_IMPORTANCE_OPTIONS = [
  { value: "not_important", label: "Not important" },
  { value: "somewhat", label: "Somewhat important" },
  { value: "important", label: "Important" },
  { value: "dealbreaker", label: "Dealbreaker" },
] as const;

const POLITICAL_OPENNESS_OPTIONS = [
  { value: "yes", label: "Yes" },
  { value: "maybe", label: "Maybe" },
  { value: "no", label: "No" },
  { value: "prefer_not", label: "Prefer not to say" },
] as const;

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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("preferences")) return;
    if (next) {
      if (await saveDraft({ currentStep: next.id }) === false) return;
      setCurrentStep(next.id);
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

  const politicsConsent = draft.preferences.politicsConsent;
  const showConsentGate = politicsConsent === undefined;
  const showPoliticsQuestions = politicsConsent === true;

  const setPoliticsConsent = (consent: boolean) => {
    if (!consent) {
      updateDraft("preferences", {
        politicsConsent: false,
        politicalLeaning: undefined,
        politicalImportance: undefined,
        politicalOpenness: undefined,
      });
      return;
    }
    updateDraft("preferences", { politicsConsent: true });
  };

  const updatePoliticsField = (
    key: "politicalLeaning" | "politicalImportance" | "politicalOpenness",
    value: string,
  ) => {
    updateDraft("preferences", {
      [key]: value,
    } as Partial<typeof draft.preferences>);
  };

  const renderRadioGroup = (
    name: string,
    label: string,
    options: ReadonlyArray<{ value: string; label: string }>,
    currentValue: string | undefined,
    errorKey: string,
    onChange: (value: string) => void,
  ) => (
    <div className="space-y-2">
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <div className="grid gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
              currentValue === option.value
                ? "border-brand-500 bg-brand-50 text-brand-700"
                : "border-slate-200 text-slate-700 hover:border-brand-300"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={currentValue === option.value}
              onChange={() => onChange(option.value)}
              className="h-4 w-4 text-brand-600 focus:ring-brand-500"
            />
            {option.label}
          </label>
        ))}
      </div>
      {fieldErrors[errorKey] && (
        <p className="text-sm text-red-600" role="alert">
          {fieldErrors[errorKey]}
        </p>
      )}
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Preferences</legend>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">Preferred age range</legend>
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor="ageMin" className="min-w-0 space-y-1 text-sm text-slate-600">
              <span className="text-sm">Minimum age</span>
            <input
              id="ageMin"
              name="ageMin"
              type="number"
              inputMode="numeric"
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
            </label>
            <label htmlFor="ageMax" className="min-w-0 space-y-1 text-sm text-slate-600">
              <span className="text-sm">Maximum age</span>
            <input
              id="ageMax"
              name="ageMax"
              type="number"
              inputMode="numeric"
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
            </label>
          </div>
          {(fieldErrors["preferences.ageMin"] || fieldErrors["preferences.ageMax"]) && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["preferences.ageMin"] ?? fieldErrors["preferences.ageMax"]}
            </p>
          )}
        </fieldset>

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

        {showConsentGate && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h3 className="text-base font-semibold text-slate-900">Optional: values questions</h3>
            <p className="mt-2 text-sm text-slate-700">
              Some people prefer matching with similar values (like politics). This is optional.
            </p>
            <p className="mt-1 text-sm text-slate-700">
              We&apos;ll only use your answers for matching. You can skip — it won&apos;t reduce your visibility.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setPoliticsConsent(true)}
                className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
              >
                Answer optional questions
              </button>
              <button
                type="button"
                onClick={() => setPoliticsConsent(false)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-400"
              >
                Skip
              </button>
            </div>
          </div>
        )}

        {politicsConsent === false && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            You skipped optional values questions. This won&apos;t reduce your visibility.
          </div>
        )}

        {showPoliticsQuestions && (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-base font-semibold text-slate-900">Politics (optional)</h3>
            {renderRadioGroup(
              "politicalLeaning",
              "Which best describes your political leaning?",
              POLITICAL_LEANING_OPTIONS,
              draft.preferences.politicalLeaning,
              "preferences.politicalLeaning",
              (value) => updatePoliticsField("politicalLeaning", value),
            )}
            {renderRadioGroup(
              "politicalImportance",
              "How important is political alignment to you?",
              POLITICAL_IMPORTANCE_OPTIONS,
              draft.preferences.politicalImportance,
              "preferences.politicalImportance",
              (value) => updatePoliticsField("politicalImportance", value),
            )}
            {renderRadioGroup(
              "politicalOpenness",
              "Would you date someone with different political views?",
              POLITICAL_OPENNESS_OPTIONS,
              draft.preferences.politicalOpenness,
              "preferences.politicalOpenness",
              (value) => updatePoliticsField("politicalOpenness", value),
            )}
            <button
              type="button"
              onClick={() => setPoliticsConsent(false)}
              className="text-sm font-medium text-slate-600 underline-offset-2 hover:text-slate-800 hover:underline"
            >
              Skip
            </button>
          </div>
        )}
      </fieldset>

      {validationErrors.preferences && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.preferences}
        </p>
      )}

      <WizardNavigation
        onBack={previous ? () => { setCurrentStep(previous.id); navigate(previous.path); } : undefined}
        backLabel="Back"
        onNext={() => undefined}
        nextLabel="Save and continue"
        onSave={() => saveDraft()}
        saving={saving}
        saveLabel="Save progress"
      />
    </form>
  );
}
