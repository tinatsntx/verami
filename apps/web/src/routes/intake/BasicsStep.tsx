import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";

import { GENDER_IDENTITY_OPTIONS, RELATIONSHIP_STYLE_OPTIONS, SEXUAL_ORIENTATION_OPTIONS } from "../../constants/identity";
import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { intakeSteps } from "../../config/intakeSteps";

const PRONOUN_OPTIONS = ["she/her", "he/him", "they/them", "she/they", "he/they"];

type IdentityField = "genderIdentities" | "sexualOrientations" | "relationshipStyles";

type IdentityDraft = {
  genderIdentities: string[];
  sexualOrientations: string[];
  relationshipStyles: string[];
};

function valueKey(value: string) {
  return value.trim().toLowerCase();
}

function toggleList(list: string[], value: string): string[] {
  const key = valueKey(value);
  const filtered = list.filter((item) => valueKey(item) !== key);
  if (filtered.length !== list.length) {
    return filtered;
  }
  return [...list, value.trim()];
}

function ensureAdded(list: string[], value: string): string[] {
  const key = valueKey(value);
  return list.some((item) => valueKey(item) === key) ? list : [...list, value.trim()];
}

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

  const currentIndex = intakeSteps.findIndex((step) => step.id === "basics");
  const previous = intakeSteps[currentIndex - 1];
  const next = intakeSteps[currentIndex + 1];

  const basicsSelections: IdentityDraft = {
    genderIdentities: draft.basics.genderIdentities ?? [],
    sexualOrientations: draft.basics.sexualOrientations ?? [],
    relationshipStyles: draft.basics.relationshipStyles ?? [],
  };

  const [customGender, setCustomGender] = useState("");
  const [customOrientation, setCustomOrientation] = useState("");
  const [customRelationshipStyle, setCustomRelationshipStyle] = useState("");

  const hasDisplayName = (draft.basics.displayName ?? "").trim().length > 0;
  const hasIntent = Boolean(draft.basics.relationshipIntent);
  const hasGender = basicsSelections.genderIdentities.length > 0;
  const hasOrientation = basicsSelections.sexualOrientations.length > 0;
  const hasRelationshipStyle = basicsSelections.relationshipStyles.length > 0;

  const canContinue = hasDisplayName && hasIntent && hasGender && hasOrientation && hasRelationshipStyle;

  const toggleIdentity = (field: IdentityField, value: string) => {
    if (!value.trim()) return;
    const nextValues = toggleList(basicsSelections[field], value);
    updateDraft("basics", { [field]: nextValues });
  };

  const addCustomIdentity = (field: IdentityField, value: string, reset: (next: string) => void) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const nextValues = ensureAdded(basicsSelections[field], trimmed);
    updateDraft("basics", { [field]: nextValues });
    reset("");
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("basics")) return;
    if (!canContinue) return;
    if (next) {
      setCurrentStep(next.id);
      void saveDraft({ background: true });
      navigate(next.path);
    }
  };

  const renderOptions = (field: IdentityField, options: readonly string[]) => {
    return options.map((option) => {
      const selected = basicsSelections[field].some((item) => valueKey(item) === valueKey(option));
      return (
        <button
          key={option}
          type="button"
          className={`rounded-full border px-3 py-1 text-sm font-medium transition ${
            selected
              ? "border-brand-600 bg-brand-50 text-brand-700"
              : "border-slate-300 bg-white text-slate-700 hover:border-brand-300 hover:text-brand-600"
          }`}
          onClick={() => toggleIdentity(field, option)}
          aria-pressed={selected}
        >
          {option}
        </button>
      );
    });
  };

  const renderCustomInput = (
    field: IdentityField,
    label: string,
    value: string,
    onChange: (next: string) => void,
  ) => (
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-xs font-medium text-slate-500" htmlFor={`${field}-custom`}>
        {label}
      </label>
      <input
        id={`${field}-custom`}
        className="min-w-[200px] flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
        onClick={() => addCustomIdentity(field, value, onChange)}
        disabled={!value.trim()}
      >
        Add
      </button>
    </div>
  );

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
            className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
              fieldErrors["basics.displayName"] ? "border-red-500" : "border-slate-300"
            }`}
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
          <span className="block text-sm font-medium text-slate-700">How do you describe your gender identity?</span>
          <div className="flex flex-wrap gap-2">
            {renderOptions("genderIdentities", GENDER_IDENTITY_OPTIONS)}
          </div>
          {renderCustomInput("genderIdentities", "Add another term", customGender, setCustomGender)}
          {fieldErrors["basics.genderIdentities"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["basics.genderIdentities"]}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">What best describes your sexual orientation?</span>
          <div className="flex flex-wrap gap-2">
            {renderOptions("sexualOrientations", SEXUAL_ORIENTATION_OPTIONS)}
          </div>
          {renderCustomInput("sexualOrientations", "Add another term", customOrientation, setCustomOrientation)}
          {fieldErrors["basics.sexualOrientations"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["basics.sexualOrientations"]}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">What relationship styles feel right for you?</span>
          <div className="flex flex-wrap gap-2">
            {renderOptions("relationshipStyles", RELATIONSHIP_STYLE_OPTIONS)}
          </div>
          {renderCustomInput("relationshipStyles", "Add another term", customRelationshipStyle, setCustomRelationshipStyle)}
          {fieldErrors["basics.relationshipStyles"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["basics.relationshipStyles"]}
            </p>
          )}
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
        onBack={previous ? () => {
          setCurrentStep(previous.id);
          navigate(previous.path);
        } : undefined}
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
