type ProfileQuickEditField =
  | "displayName"
  | "pronouns"
  | "city"
  | "state"
  | "headline"
  | "lookingFor"
  | "bio";

type ProfileQuickEditCardProps = {
  displayName: string;
  pronouns: string;
  city: string;
  state: string;
  headline: string;
  lookingFor: string;
  bio: string;
  saving: boolean;
  saveNotice: string | null;
  error: string | null;
  onFieldChange: (field: ProfileQuickEditField, value: string) => void;
  onSave: () => void;
};

export function ProfileQuickEditCard({
  displayName,
  pronouns,
  city,
  state,
  headline,
  lookingFor,
  bio,
  saving,
  saveNotice,
  error,
  onFieldChange,
  onSave,
}: ProfileQuickEditCardProps) {
  return (
    <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Quick edit</h2>
          <p className="text-sm text-slate-700">
            Safe fields only. Full preference updates still happen in intake.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
          Lightweight changes only
        </span>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Display name</span>
          <input
            value={displayName}
            onChange={(event) => onFieldChange("displayName", event.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pronouns</span>
          <input
            value={pronouns}
            onChange={(event) => onFieldChange("pronouns", event.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
            placeholder="e.g., she/her"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">City</span>
          <input
            value={city}
            onChange={(event) => onFieldChange("city", event.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">State</span>
          <input
            value={state}
            onChange={(event) => onFieldChange("state", event.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
          />
        </label>
      </div>

      <div className="mt-3 space-y-3">
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">About me headline</span>
          <input
            value={headline}
            onChange={(event) => onFieldChange("headline", event.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Looking for</span>
          <input
            value={lookingFor}
            onChange={(event) => onFieldChange("lookingFor", event.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
          />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Bio</span>
          <textarea
            value={bio}
            onChange={(event) => onFieldChange("bio", event.target.value)}
            rows={5}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
          />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={onSave}
          className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save quick edits"}
        </button>
        {saveNotice ? <p className="text-sm text-emerald-700">{saveNotice}</p> : null}
        {error ? <p className="text-sm text-rose-600">{error}</p> : null}
      </div>
    </article>
  );
}
