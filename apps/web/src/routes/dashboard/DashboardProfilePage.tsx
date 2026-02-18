import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import {
  addDashboardProfilePhoto,
  fetchDashboardProfile,
  patchDashboardProfile,
  removeDashboardProfilePhoto,
  type DashboardProfile,
} from "../../api/dashboard";
import { readErrorEnvelope } from "../../api/errorEnvelope";

type FormState = {
  displayName: string;
  pronouns: string;
  city: string;
  state: string;
  headline: string;
  lookingFor: string;
  bio: string;
};

function buildFormState(profile: DashboardProfile): FormState {
  return {
    displayName: profile.displayName ?? "",
    pronouns: profile.pronouns ?? "",
    city: profile.city ?? "",
    state: profile.state ?? "",
    headline: profile.headline ?? "",
    lookingFor: profile.lookingFor ?? "",
    bio: profile.bio ?? "",
  };
}

export function DashboardProfilePage() {
  const [profile, setProfile] = useState<DashboardProfile | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [photoInput, setPhotoInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetchDashboardProfile()
      .then((payload) => {
        if (!active) return;
        setProfile(payload);
        setForm(buildFormState(payload));
      })
      .catch((err) => {
        console.error("dashboard profile fetch failed", err);
        if (active) {
          setError("We couldn’t load your profile.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const snapshot = profile?.snapshotSummary;
  const valuesText = useMemo(() => (snapshot?.values.length ? snapshot.values.join(", ") : "Not set"), [snapshot]);
  const interestsText = useMemo(
    () => (snapshot?.interests.length ? snapshot.interests.join(", ") : "Not set"),
    [snapshot],
  );

  const updateField = (key: keyof FormState, value: string) => {
    setForm((current) => {
      if (!current) return current;
      return { ...current, [key]: value };
    });
  };

  const applyPhotoState = (nextPhotos: string[], nextLimit: number) => {
    setProfile((current) => {
      if (!current) return current;
      return {
        ...current,
        photos: nextPhotos,
        photoLimit: nextLimit,
      };
    });
  };

  const handleAddPhoto = async () => {
    const nextUrl = photoInput.trim();
    if (!nextUrl.length) {
      return;
    }
    setPhotoSaving(true);
    setPhotoError(null);
    setPhotoNotice(null);
    try {
      const response = await addDashboardProfilePhoto(nextUrl);
      applyPhotoState(response.photos, response.limit);
      setPhotoInput("");
      setPhotoNotice("Photo added.");
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setPhotoError(envelope?.message ?? "We couldn’t add that photo yet.");
    } finally {
      setPhotoSaving(false);
    }
  };

  const handleRemovePhoto = async (index: number) => {
    setPhotoSaving(true);
    setPhotoError(null);
    setPhotoNotice(null);
    try {
      const response = await removeDashboardProfilePhoto(index);
      applyPhotoState(response.photos, response.limit);
      setPhotoNotice("Photo removed.");
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setPhotoError(envelope?.message ?? "We couldn’t remove that photo yet.");
    } finally {
      setPhotoSaving(false);
    }
  };

  const handleSave = async () => {
    if (!form) return;
    setSaving(true);
    setError(null);
    setSaveNotice(null);
    try {
      const payload = await patchDashboardProfile({
        displayName: form.displayName.trim(),
        pronouns: form.pronouns.trim() || null,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        headline: form.headline.trim() || null,
        lookingFor: form.lookingFor.trim() || null,
        bio: form.bio.trim() || null,
      });
      setProfile(payload);
      setForm(buildFormState(payload));
      setSaveNotice("Quick edits saved.");
    } catch (err) {
      console.error("dashboard profile save failed", err);
      setError("We couldn’t save your edits yet.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="h-48 animate-pulse rounded-2xl bg-slate-200" />;
  }

  if (!profile || !form) {
    return (
      <section className="rounded-2xl border border-rose-200 bg-rose-50 p-5">
        <h1 className="text-xl font-semibold text-rose-900">Profile</h1>
        <p className="mt-2 text-sm text-rose-700">{error ?? "Profile unavailable."}</p>
      </section>
    );
  }

  const snapshotSummary = profile.snapshotSummary;

  return (
    <section className="space-y-4">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">Profile</h1>
        <p className="text-sm text-slate-600">
          Profile = intake answers + snapshot. Use quick edits for lightweight fields, or resume intake for full changes.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/intake/account"
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Resume profile setup
          </Link>
          <Link
            to="/dashboard"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"
          >
            Back to hub
          </Link>
        </div>
      </header>

      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Snapshot summary</h2>
        <div className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
          <p>Intent: {snapshotSummary.relationshipIntent ?? "Not set"}</p>
          <p>
            Age range:{" "}
            {snapshotSummary.ageRange
              ? `${snapshotSummary.ageRange.min ?? "?"}–${snapshotSummary.ageRange.max ?? "?"}`
              : "Not set"}
          </p>
          <p>Distance: {snapshotSummary.distanceKm != null ? `${snapshotSummary.distanceKm} km` : "Not set"}</p>
          <p>Values: {valuesText}</p>
          <p>Interests: {interestsText}</p>
          <p>
            Dealbreakers: {snapshotSummary.dealbreakers.length ? snapshotSummary.dealbreakers.join(", ") : "Not set"}
          </p>
        </div>
      </article>

      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Quick edit</h2>
        <p className="text-sm text-slate-600">Safe fields only. Full preference updates still happen in intake.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Display name</span>
            <input
              value={form.displayName}
              onChange={(event) => updateField("displayName", event.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pronouns</span>
            <input
              value={form.pronouns}
              onChange={(event) => updateField("pronouns", event.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
              placeholder="e.g., she/her"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">City</span>
            <input
              value={form.city}
              onChange={(event) => updateField("city", event.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">State</span>
            <input
              value={form.state}
              onChange={(event) => updateField("state", event.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
            />
          </label>
        </div>

        <div className="mt-3 space-y-3">
          <label className="space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">About me headline</span>
            <input
              value={form.headline}
              onChange={(event) => updateField("headline", event.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Looking for</span>
            <input
              value={form.lookingFor}
              onChange={(event) => updateField("lookingFor", event.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Bio</span>
            <textarea
              value={form.bio}
              onChange={(event) => updateField("bio", event.target.value)}
              rows={5}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
            />
          </label>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save quick edits"}
          </button>
          {saveNotice ? <p className="text-sm text-emerald-700">{saveNotice}</p> : null}
          {error ? <p className="text-sm text-rose-600">{error}</p> : null}
        </div>
      </article>

      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Profile photos</h2>
          <p className="text-xs font-medium text-slate-500">
            {profile.photos.length} / {profile.photoLimit} used
          </p>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Add photo URLs for now. More slots unlock in Member lanes.
        </p>
        <div className="mt-3 flex gap-2">
          <input
            type="url"
            value={photoInput}
            onChange={(event) => setPhotoInput(event.target.value)}
            placeholder="https://..."
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
          />
          <button
            type="button"
            onClick={() => void handleAddPhoto()}
            disabled={photoSaving || !photoInput.trim().length}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {photoSaving ? "Saving…" : "Add photo"}
          </button>
        </div>
        {photoNotice ? <p className="mt-2 text-sm text-emerald-700">{photoNotice}</p> : null}
        {photoError ? <p className="mt-2 text-sm text-rose-600">{photoError}</p> : null}
        <div className="mt-3 space-y-2">
          {profile.photos.length ? (
            profile.photos.map((photo, index) => (
              <div key={photo} className="flex items-center justify-between gap-3 rounded-md border border-slate-200 px-3 py-2">
                <a
                  href={photo}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate text-sm text-slate-700 underline underline-offset-2"
                >
                  {photo}
                </a>
                <button
                  type="button"
                  onClick={() => void handleRemovePhoto(index)}
                  disabled={photoSaving}
                  className="rounded-md border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Remove
                </button>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-500">No profile photos yet.</p>
          )}
        </div>
      </article>
    </section>
  );
}
