import { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { intakeSteps } from "../../config/intakeSteps";

const TIMEZONES = [
  "America/Chicago",
  "America/New_York",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Anchorage",
  "Pacific/Honolulu",
];

const AVAILABILITY_PRESETS = [
  "Weeknights",
  "Weekends",
  "Lunch hours",
  "Early mornings",
  "Flexible",
];

const KM_PER_MILE = 1.60934;
const MAX_TRAVEL_MILES = 310;

export function LocationAvailabilityStep() {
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
  const currentIndex = intakeSteps.findIndex((step) => step.id === "location");
  const previous = intakeSteps[currentIndex - 1];
  const next = intakeSteps[currentIndex + 1];
  const canContinue = Boolean((draft.location.city ?? '').trim() && draft.location.availability?.timezone);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("location")) return;
    if (next) {
      setCurrentStep(next.id);
      void saveDraft({ background: true });
      navigate(next.path);
    }
  };

  const toggleAvailability = (value: string) => {
    const current = draft.location.availability?.typicalWeek ?? [];
    const exists = current.includes(value);
    const updated = exists ? current.filter((item) => item !== value) : [...current, value];
    updateDraft("location", {
      availability: {
        ...draft.location.availability,
        typicalWeek: updated,
      },
    });
  };

  const travelMiles =
    draft.location.willingToTravelKm == null
      ? ""
      : Math.round(draft.location.willingToTravelKm / KM_PER_MILE);

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Where are you based and when are you free?</legend>
        <div className="space-y-1">
          <label htmlFor="city" className="block text-sm font-medium text-slate-700">
            City or neighborhood
          </label>
          <input
            required
            id="city"
            name="city"
            aria-invalid={fieldErrors["location.city"] ? "true" : undefined}
            className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["location.city"] ? "border-red-500" : "border-slate-300"}`}
            value={draft.location.city ?? ""}
            onChange={(event) => updateDraft("location", { city: event.target.value })}
          />
          {fieldErrors["location.city"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["location.city"]}
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="timezone" className="block text-sm font-medium text-slate-700">
              Preferred timezone
            </label>
            <select
              required
              id="timezone"
              name="timezone"
              aria-invalid={fieldErrors["location.availability.timezone"] ? "true" : undefined}
              className={`w-full rounded-md border px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["location.availability.timezone"] ? "border-red-500" : "border-slate-300"}`}
              value={draft.location.availability?.timezone ?? ""}
              onChange={(event) =>
                updateDraft("location", {
                  availability: {
                    ...draft.location.availability,
                    timezone: event.target.value,
                  },
                })
              }
            >
              <option value="" disabled>
                Select timezone
              </option>
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
            {fieldErrors["location.availability.timezone"] && (
              <p className="text-sm text-red-600" role="alert">
                {fieldErrors["location.availability.timezone"]}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="budget" className="block text-sm font-medium text-slate-700">
              Typical date budget
            </label>
            <select
              id="budget"
              name="budget"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
              value={draft.location.availability?.budget ?? ""}
              onChange={(event) => {
                const raw = event.target.value as "$" | "$" | "$$" | "$$" | "";
                updateDraft("location", {
                  availability: {
                    ...(draft.location.availability ?? {}),
                    budget: raw === "" ? undefined : raw,
                  },
                });
              }}
            >
              <option value="">Select range</option>
              <option value="$">$ - Coffee walk</option>
              <option value="$$">$$ - Dinner & experiences</option>
              <option value="$$$">$$$ - Premium evenings</option>
              <option value="$$$$">$$$$ - Luxe outings</option>
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-sm font-medium text-slate-700">When do first meetings usually work?</span>
          <div className="flex flex-wrap gap-2">
            {AVAILABILITY_PRESETS.map((preset) => {
              const active = (draft.location.availability?.typicalWeek ?? []).includes(preset);
              return (
                <button
                  type="button"
                  key={preset}
                  onClick={() => toggleAvailability(preset)}
                  className={`rounded-full border px-4 py-2 text-xs font-medium transition ${
                    active
                      ? "border-brand-600 bg-brand-600 text-white"
                      : "border-slate-300 bg-white text-slate-600 hover:border-brand-300"
                  }`}
                  aria-pressed={active}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="travel" className="block text-sm font-medium text-slate-700">
            How far are you open to traveling for intros? (mi)
          </label>
          <input
            id="travel"
            name="travel"
            type="number"
            min={0}
            max={MAX_TRAVEL_MILES}
            className={`w-full rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors["location.willingToTravelKm"] ? "border-red-500" : "border-slate-300"}`}
            value={travelMiles}
            onChange={(event) => {
              const raw = event.target.value;
              if (!raw) {
                updateDraft("location", { willingToTravelKm: undefined });
                return;
              }
              const miles = Number(raw);
              if (Number.isNaN(miles)) {
                updateDraft("location", { willingToTravelKm: undefined });
                return;
              }
              const km = Math.round(Math.min(500, miles * KM_PER_MILE));
              updateDraft("location", { willingToTravelKm: km });
            }}
          />
          <p className="text-xs text-slate-500">We convert miles to kilometers behind the scenes so matching stays consistent.</p>
          {fieldErrors["location.willingToTravelKm"] && (
            <p className="text-sm text-red-600" role="alert">
              {fieldErrors["location.willingToTravelKm"]}
            </p>
          )}
        </div>
      </fieldset>

      {validationErrors.location && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.location}
        </p>
      )}

      <WizardNavigation
        onBack={previous ? () => { setCurrentStep(previous.id); navigate(previous.path); } : undefined}
        backLabel={previous ? `Back to ${previous.title}` : "Back"}
        onNext={() => undefined}
        nextLabel={next ? `Continue to ${next.title}` : "Next"}
        onSave={() => saveDraft()}
        saving={saving}
        disableNext={!canContinue}
      />
    </form>
  );
}

