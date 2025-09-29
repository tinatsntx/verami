import { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { INTAKE_STEPS } from "./IntakeLayout";

export function MediaStep() {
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
  const currentIndex = INTAKE_STEPS.findIndex((step) => step.id === "media");
  const previous = INTAKE_STEPS[currentIndex - 1];
  const next = INTAKE_STEPS[currentIndex + 1];
  const photoError = fieldErrors["media.photos"] ?? Object.entries(fieldErrors).find(([key]) => key.startsWith("media.photos."))?.[1];

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("media")) return;
    if (next) {
      setCurrentStep(next.id);
      void saveDraft({ background: true });
      navigate(next.path);
    }
  };

  const removePhoto = (index: number) => {
    const nextPhotos = (draft.media.photos ?? []).filter((_, idx) => idx !== index);
    updateDraft("media", { photos: nextPhotos });
  };

  const addPhoto = (value: string) => {
    if (!value.trim()) return;
    updateDraft("media", { photos: [...(draft.media.photos ?? []), value.trim()] });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Let matches meet you</legend>

        <div className="space-y-2">
          <label htmlFor="photoUrl" className="block text-sm font-medium text-slate-700">
            Add photo URL (private until launch)
          </label>
          <div className="flex gap-2">
            <input
              id="photoUrl"
              name="photoUrl"
              type="url"
              placeholder="https://..."
              aria-invalid={photoError ? "true" : undefined}
              className={`flex-1 rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${photoError ? "border-red-500" : "border-slate-300"}`}
            />
            <button
              type="button"
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:border-brand-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              onClick={() => {
                const input = document.getElementById("photoUrl") as HTMLInputElement | null;
                if (!input) return;
                addPhoto(input.value);
                input.value = "";
              }}
            >
              Add
            </button>
          </div>
          <p className="text-xs text-slate-500">Drag-and-drop coming soon. For now share a private link (Google Drive, Dropbox, etc.).</p>
          {photoError && (
            <p className="text-sm text-red-600" role="alert">
              {photoError}
            </p>
          )}
          <ul className="space-y-2">
            {(draft.media.photos ?? []).map((photo, index) => (
              <li key={photo} className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-sm">
                <span className="truncate text-slate-600" title={photo}>
                  {photo}
                </span>
                <button
                  type="button"
                  onClick={() => removePhoto(index)}
                  className="text-sm font-medium text-brand-600 hover:text-brand-700"
                >
                  Remove
                </button>
              </li>
            ))}
            {!(draft.media.photos ?? []).length && <li className="text-sm text-slate-500">No media added yet.</li>}
          </ul>
        </div>

        <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <input
            type="checkbox"
            className="mt-1 h-5 w-5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            checked={Boolean(draft.media.selfieVerified)}
            onChange={(event) => updateDraft("media", { selfieVerified: event.target.checked })}
          />
          <span>I'm open to a quick selfie video check if a match requests it (never stored).</span>
        </label>
      </fieldset>

      {validationErrors.media && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.media}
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
