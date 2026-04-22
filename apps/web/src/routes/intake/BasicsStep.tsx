import { FormEvent, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { GENDER_IDENTITY_OPTIONS, RELATIONSHIP_STYLE_OPTIONS, SEXUAL_ORIENTATION_OPTIONS } from "../../constants/identity";
import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { intakeSteps } from "../../config/intakeSteps";
import { evaluateBirthdate } from "../../schemas/intake";

const PRONOUN_OPTIONS = ["she/her", "he/him", "they/them", "she/they", "he/they"];

type IdentityField = "genderIdentities" | "sexualOrientations" | "relationshipStyles";
type HeightUnit = "imperial" | "metric";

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

function parseImperialHeight(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed.length) return null;
  const match = /^([3-8])\s*(?:'|ft)?\s*([0-9]{1,2})?\s*(?:"|in)?$/i.exec(trimmed);
  if (!match) return null;
  const feet = Number(match[1]);
  const inches = match[2] ? Number(match[2]) : 0;
  if (!Number.isFinite(feet) || !Number.isFinite(inches) || inches < 0 || inches > 11) {
    return null;
  }
  const cm = Math.round(feet * 30.48 + inches * 2.54);
  if (cm < 91 || cm > 272) {
    return null;
  }
  return cm;
}

function parseMetricHeight(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed.length) return null;
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(value) || value < 91 || value > 272) {
    return null;
  }
  return value;
}

function formatCmToImperial(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "";
  }
  const totalInches = Math.round(value / 2.54);
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches % 12;
  return `${feet}'${inches}"`;
}

function formatCmToMetric(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "";
  }
  return String(Math.round(value));
}

function formatBirthdateForInput(value: string | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!isoMatch) {
    return trimmed;
  }
  return `${isoMatch[2]} / ${isoMatch[3]} / ${isoMatch[1]}`;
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
  const [heightUnit, setHeightUnit] = useState<HeightUnit>("imperial");
  const [imperialHeight, setImperialHeight] = useState(() => formatCmToImperial(draft.basics.heightCm));
  const [metricHeight, setMetricHeight] = useState(() => formatCmToMetric(draft.basics.heightCm));
  const [heightInputError, setHeightInputError] = useState<string | null>(null);
  const [showUnderageStop, setShowUnderageStop] = useState(false);

  const dobResult = useMemo(() => evaluateBirthdate(draft.basics.birthdate), [draft.basics.birthdate]);
  const hasBirthdate = dobResult.status === "valid";
  const hasDisplayName = (draft.basics.displayName ?? "").trim().length > 0;
  const hasIntent = Boolean(draft.basics.relationshipIntent);
  const hasGender = basicsSelections.genderIdentities.length > 0;
  const hasOrientation = basicsSelections.sexualOrientations.length > 0;
  const hasRelationshipStyle = basicsSelections.relationshipStyles.length > 0;
  const canContinue = hasDisplayName && hasBirthdate && hasIntent && hasGender && hasOrientation && hasRelationshipStyle;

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

  const applyHeightInput = (unit: HeightUnit, rawValue: string) => {
    setHeightInputError(null);
    if (unit === "imperial") {
      setImperialHeight(rawValue);
    } else {
      setMetricHeight(rawValue);
    }

    if (!rawValue.trim().length) {
      updateDraft("basics", { heightCm: undefined });
      return;
    }

    const parsed = unit === "imperial" ? parseImperialHeight(rawValue) : parseMetricHeight(rawValue);
    if (parsed !== null) {
      updateDraft("basics", { heightCm: parsed });
      if (unit === "imperial") {
        setMetricHeight(String(parsed));
      } else {
        setImperialHeight(formatCmToImperial(parsed));
      }
    } else {
      updateDraft("basics", { heightCm: undefined });
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const activeHeightInput = heightUnit === "imperial" ? imperialHeight : metricHeight;
    if (activeHeightInput.trim().length) {
      const parsed = heightUnit === "imperial" ? parseImperialHeight(activeHeightInput) : parseMetricHeight(activeHeightInput);
      if (parsed === null) {
        setHeightInputError("Enter a valid height.");
        return;
      }
      updateDraft("basics", { heightCm: parsed });
    } else {
      updateDraft("basics", { heightCm: undefined });
    }

    if (dobResult.status === "underage") {
      setShowUnderageStop(true);
      return;
    }
    if (!validateSection("basics")) return;
    if (!canContinue) return;
    if (next) {
      if (dobResult.status === "valid" && dobResult.normalized && dobResult.normalized !== draft.basics.birthdate) {
        updateDraft("basics", { birthdate: dobResult.normalized });
      }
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

  if (showUnderageStop) {
    return (
      <section className="space-y-6">
        <header className="space-y-2">
          <h2 className="text-2xl font-semibold text-slate-900">Verami is 18+</h2>
          <p className="text-sm text-slate-700">
            To keep the community safe, you need to be 18 or older to use Verami.
          </p>
          <p className="text-xs text-slate-500">If you entered your birthday incorrectly, go back and fix it.</p>
        </header>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => setShowUnderageStop(false)}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
          >
            Go back
          </button>
          <button
            type="button"
            onClick={() => navigate("/")}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-400"
          >
            Exit
          </button>
        </div>
      </section>
    );
  }

  const birthdateError = fieldErrors["basics.birthdate"];
  const heightError = heightInputError ?? fieldErrors["basics.heightCm"];

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Basics</legend>
        <p className="text-sm text-slate-600">A few quick details so we can match you better.</p>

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
              Date of birth
            </label>
            <input
              id="birthdate"
              name="birthdate"
              type="text"
              inputMode="numeric"
              placeholder="MM / DD / YYYY"
              aria-invalid={birthdateError ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
                birthdateError ? "border-red-500" : "border-slate-300"
              }`}
              value={formatBirthdateForInput(draft.basics.birthdate)}
              onChange={(event) => {
                setShowUnderageStop(false);
                updateDraft("basics", { birthdate: event.target.value });
              }}
            />
            <p className="text-xs text-slate-500">Verami is 18+ only.</p>
            <p className="text-xs text-slate-500">We show your age — not your birthday.</p>
            {birthdateError && (
              <p className="text-sm text-red-600" role="alert">
                {birthdateError}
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
          <label className="block text-sm font-medium text-slate-700" htmlFor="height">
            Height (optional)
          </label>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <button
              type="button"
              className={`rounded-full border px-3 py-1 ${heightUnit === "imperial" ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-300 text-slate-600"}`}
              onClick={() => setHeightUnit("imperial")}
            >
              ft/in
            </button>
            <span>|</span>
            <button
              type="button"
              className={`rounded-full border px-3 py-1 ${heightUnit === "metric" ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-300 text-slate-600"}`}
              onClick={() => setHeightUnit("metric")}
            >
              cm
            </button>
          </div>
          <input
            id="height"
            name="height"
            type="text"
            inputMode="numeric"
            placeholder={heightUnit === "imperial" ? `e.g., 5'11"` : "e.g., 180"}
            aria-invalid={heightError ? "true" : undefined}
            className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
              heightError ? "border-red-500" : "border-slate-300"
            }`}
            value={heightUnit === "imperial" ? imperialHeight : metricHeight}
            onChange={(event) => applyHeightInput(heightUnit, event.target.value)}
          />
          <p className="text-xs text-slate-500">Self-reported. Used for matching.</p>
          <p className="text-xs text-slate-500">
            We use your birthday to confirm you&apos;re 18+ and to show your age. We use height to improve match fit.
          </p>
          {heightError && (
            <p className="text-sm text-red-600" role="alert">
              {heightError}
            </p>
          )}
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
        nextLabel="Save and continue"
        backLabel="Back"
        saveLabel="Save and return later"
      />
    </form>
  );
}
