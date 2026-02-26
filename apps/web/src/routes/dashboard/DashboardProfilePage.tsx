import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  fetchDashboardProfile,
  fetchDashboardSummary,
  patchDashboardProfile,
  patchDashboardChemistryTags,
  fetchDashboardChemistry,
  removeDashboardChemistryPhoto,
  removeDashboardProfilePhoto,
  runDashboardChemistryProcessing,
  sendConciergeMessage,
  uploadDashboardChemistryPhoto,
  uploadDashboardProfilePhoto,
  type DashboardProfile,
  type DashboardSummary,
} from "../../api/dashboard";
import { HttpError } from "../../api/http";
import { readErrorEnvelope } from "../../api/errorEnvelope";
import { ConversationPrompts } from "../../components/ConversationPrompts";
import { ProfileStrengthCard } from "../../components/ProfileStrengthCard";
import { buildProfileFieldVariants, type ProfileFieldVariant } from "../../lib/suggestions";

type FormState = {
  displayName: string;
  pronouns: string;
  city: string;
  state: string;
  headline: string;
  lookingFor: string;
  bio: string;
};

type ConciergeTarget = "headline" | "lookingFor" | "bio";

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

function getDefaultPrompt(target: ConciergeTarget): string {
  if (target === "headline") {
    return "Draft three profile headline options in warm, playful, and direct tones.";
  }
  if (target === "lookingFor") {
    return "Draft three concise looking-for options in warm, playful, and direct tones.";
  }
  return "Draft three short bios in warm, playful, and direct tones.";
}

function getTargetLabel(target: ConciergeTarget): string {
  if (target === "headline") {
    return "headline";
  }
  if (target === "lookingFor") {
    return "looking for";
  }
  return "bio";
}

function isMembershipLockedError(error: unknown): boolean {
  return error instanceof HttpError && error.response.status === 403;
}

function normalizeConciergeVariants(
  target: ConciergeTarget,
  profile: DashboardProfile,
  suggestions: string[],
): ProfileFieldVariant[] {
  const fallback = buildProfileFieldVariants({
    target,
    context: {
      headline: profile.headline,
      lookingFor: profile.lookingFor,
      bio: profile.bio,
      interests: profile.snapshotSummary.interests,
      values: profile.snapshotSummary.values,
      dealbreakers: profile.snapshotSummary.dealbreakers,
    },
  });
  const tones: Array<ProfileFieldVariant["tone"]> = ["warm", "playful", "direct"];

  return tones.map((tone, index) => ({
    tone,
    text: suggestions[index]?.trim().length ? suggestions[index].trim() : fallback[index].text,
  }));
}

export function DashboardProfilePage() {
  const [profile, setProfile] = useState<DashboardProfile | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [conciergeSaving, setConciergeSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [conciergeError, setConciergeError] = useState<string | null>(null);
  const [conciergeTarget, setConciergeTarget] = useState<ConciergeTarget>("headline");
  const [conciergePrompt, setConciergePrompt] = useState("");
  const [conciergeVariants, setConciergeVariants] = useState<ProfileFieldVariant[]>([]);
  const [promptCount, setPromptCount] = useState(0);
  const [chemistry, setChemistry] = useState<{
    enabled: boolean;
    status: "off" | "pending" | "ready" | "error";
    tags: string[];
    updatedAt: string | null;
    photoCount: number;
    maxPhotos: number;
    photos: Array<{ id: string; status: string; createdAt: string }>;
  } | null>(null);
  const [chemistryBusy, setChemistryBusy] = useState(false);
  const [chemistryNotice, setChemistryNotice] = useState<string | null>(null);
  const [chemistryError, setChemistryError] = useState<string | null>(null);
  const [chemistryTagsInput, setChemistryTagsInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chemistryFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    void Promise.allSettled([fetchDashboardProfile(), fetchDashboardSummary(), fetchDashboardChemistry()])
      .then(([profileResult, summaryResult, chemistryResult]) => {
        if (!active) return;
        if (profileResult.status === "fulfilled") {
          setProfile(profileResult.value);
          setForm(buildFormState(profileResult.value));
        } else {
          console.error("dashboard profile fetch failed", profileResult.reason);
          setError("We couldn’t load your profile.");
        }

        if (summaryResult.status === "fulfilled") {
          setSummary(summaryResult.value);
        } else {
          console.error("dashboard summary fetch failed", summaryResult.reason);
          setSummary(null);
        }

        if (chemistryResult.status === "fulfilled") {
          const chemistryPayload = chemistryResult.value.chemistry;
          setChemistry({
            ...chemistryPayload,
            photos: chemistryPayload.photos ?? [],
          });
          setChemistryTagsInput((chemistryPayload.tags ?? []).join(", "));
        } else {
          console.error("dashboard chemistry fetch failed", chemistryResult.reason);
          setChemistry(null);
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

  const promptStorageKey = useMemo(() => {
    const identity = summary?.user.id ?? profile?.email ?? "anonymous";
    return `verami:dashboard:prompts:${identity}`;
  }, [profile?.email, summary?.user.id]);

  const verificationComplete = Boolean(
    summary?.verification.phoneVerified && summary?.verification.selfieStatus === "approved",
  );

  const photoHelperText = useMemo(() => {
    if (!profile) {
      return "";
    }
    if (profile.photoLimit > 3) {
      return `Your current lane includes up to ${profile.photoLimit} profile photos.`;
    }
    return "Free Core includes up to 3 profile photos. Upgrade to a Member lane for more slots.";
  }, [profile]);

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

  const runConciergeDraft = async (target: ConciergeTarget) => {
    if (!form || !profile) {
      return;
    }
    const text = conciergePrompt.trim() || getDefaultPrompt(target);
    setConciergeSaving(true);
    setConciergeError(null);
    setConciergeTarget(target);
    setConciergeVariants([]);
    try {
      const response = await sendConciergeMessage({
        mode: "profile",
        text,
        context: {
          source: "dashboard_profile_builder",
          targetField: target,
          tones: ["warm", "playful", "direct"],
          quickEdit: {
            displayName: form.displayName,
            pronouns: form.pronouns,
            city: form.city,
            state: form.state,
            headline: form.headline,
            lookingFor: form.lookingFor,
            bio: form.bio,
          },
          snapshot: profile.snapshotSummary,
          draftOnly: true,
        },
      });
      const suggestions = (response.suggestions ?? [])
        .map((value) => value.trim())
        .filter(Boolean)
        .slice(0, 3);
      setConciergeVariants(normalizeConciergeVariants(target, profile, suggestions));
      setConciergePrompt("");
    } catch (err) {
      if (isMembershipLockedError(err)) {
        setConciergeError("Profile Concierge unlocks when your membership lane is active.");
      } else {
        setConciergeError("We couldn’t generate profile drafts right now.");
      }
      setConciergeVariants(normalizeConciergeVariants(target, profile, []));
    } finally {
      setConciergeSaving(false);
    }
  };

  const handleUseVariant = (value: string) => {
    updateField(conciergeTarget, value);
    setSaveNotice(`Draft inserted into ${getTargetLabel(conciergeTarget)}. Save quick edits when ready.`);
  };

  const handlePhotoFileSelected = async (file: File) => {
    setPhotoSaving(true);
    setPhotoError(null);
    setPhotoNotice(null);
    try {
      const response = await uploadDashboardProfilePhoto(file);
      applyPhotoState(response.photos, response.limit);
      setPhotoNotice("Photo added.");
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setPhotoError(envelope?.message ?? "We couldn’t upload that photo yet.");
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

  const refreshChemistry = async () => {
    const payload = await fetchDashboardChemistry();
    setChemistry({
      ...payload.chemistry,
      photos: payload.chemistry.photos ?? [],
    });
    setChemistryTagsInput((payload.chemistry.tags ?? []).join(", "));
  };

  const handleChemistryPhotoSelected = async (file: File) => {
    setChemistryBusy(true);
    setChemistryError(null);
    setChemistryNotice(null);
    try {
      await uploadDashboardChemistryPhoto(file);
      setChemistryNotice("Chemistry photo uploaded. Processing tags now.");
      await refreshChemistry();
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setChemistryError(envelope?.message ?? "Couldn’t upload Chemistry photo right now.");
    } finally {
      setChemistryBusy(false);
    }
  };

  const handleRunChemistry = async () => {
    setChemistryBusy(true);
    setChemistryError(null);
    setChemistryNotice(null);
    try {
      await runDashboardChemistryProcessing();
      setChemistryNotice("Chemistry processing queued.");
      await refreshChemistry();
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setChemistryError(envelope?.message ?? "Couldn’t start Chemistry processing.");
    } finally {
      setChemistryBusy(false);
    }
  };

  const handleSaveChemistryTags = async () => {
    const tags = chemistryTagsInput
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value.length > 0);
    setChemistryBusy(true);
    setChemistryError(null);
    setChemistryNotice(null);
    try {
      const response = await patchDashboardChemistryTags(tags);
      setChemistryNotice("Chemistry tags updated.");
      setChemistryTagsInput(response.tags.join(", "));
      await refreshChemistry();
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setChemistryError(envelope?.message ?? "Couldn’t update Chemistry tags.");
    } finally {
      setChemistryBusy(false);
    }
  };

  const handleDeleteChemistryPhoto = async (photoId: string) => {
    setChemistryBusy(true);
    setChemistryError(null);
    setChemistryNotice(null);
    try {
      await removeDashboardChemistryPhoto(photoId);
      setChemistryNotice("Chemistry photo removed.");
      await refreshChemistry();
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setChemistryError(envelope?.message ?? "Couldn’t remove Chemistry photo.");
    } finally {
      setChemistryBusy(false);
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
      <section className="rounded-3xl border border-rose-200 bg-rose-50 p-5 shadow-sm">
        <h1 className="text-xl font-semibold text-rose-900">Profile</h1>
        <p className="mt-2 text-sm text-rose-700">{error ?? "Profile unavailable."}</p>
      </section>
    );
  }

  const snapshotSummary = profile.snapshotSummary;

  return (
    <section className="space-y-5">
      <header className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--verami-color-primary)]">Profile builder</p>
        <h1 className="mt-1 text-3xl font-semibold text-slate-900">Profile</h1>
        <p className="text-sm text-slate-700">
          Profile = intake answers + snapshot. Use quick edits for lightweight fields, or resume intake for full changes.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/intake/account"
            className="rounded-xl bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] hover:opacity-95"
          >
            Resume profile setup
          </Link>
          <Link
            to="/dashboard"
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Back to hub
          </Link>
        </div>
      </header>

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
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

      <ProfileStrengthCard
        photoCount={profile.photos.length}
        promptCount={promptCount}
        headlineSet={Boolean(form.headline.trim().length)}
        lookingForSet={Boolean(form.lookingFor.trim().length)}
        verificationComplete={verificationComplete}
      />

      <ConversationPrompts
        storageKey={promptStorageKey}
        context={{
          headline: form.headline,
          lookingFor: form.lookingFor,
          bio: form.bio,
          interests: profile.snapshotSummary.interests,
          values: profile.snapshotSummary.values,
          dealbreakers: profile.snapshotSummary.dealbreakers,
        }}
        onAnsweredCountChange={setPromptCount}
      />

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <h2 className="text-lg font-semibold text-slate-900">Profile Concierge</h2>
        <p className="text-sm text-slate-700">
          Generate three voice variants (Warm, Playful, Direct), then choose the one that fits you.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <button
            type="button"
            disabled={conciergeSaving}
            onClick={() => void runConciergeDraft("headline")}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Draft headline
          </button>
          <button
            type="button"
            disabled={conciergeSaving}
            onClick={() => void runConciergeDraft("lookingFor")}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Draft looking for
          </button>
          <button
            type="button"
            disabled={conciergeSaving}
            onClick={() => void runConciergeDraft("bio")}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Draft bio
          </button>
        </div>
        <div className="mt-3 flex gap-2">
          <input
            value={conciergePrompt}
            onChange={(event) => setConciergePrompt(event.target.value)}
            placeholder="Optional: add tone or style guidance"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
          />
          <button
            type="button"
            disabled={conciergeSaving}
            onClick={() => void runConciergeDraft(conciergeTarget)}
            className="rounded-xl bg-[var(--verami-color-primary)] px-3 py-2 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {conciergeSaving ? "Generating…" : "Generate"}
          </button>
        </div>

        {conciergeVariants.length ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {conciergeVariants.map((variant) => (
              <article key={`${variant.tone}-${variant.text}`} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{variant.tone}</p>
                <p className="mt-1 text-sm text-slate-700">{variant.text}</p>
                <button
                  type="button"
                  onClick={() => handleUseVariant(variant.text)}
                  className="mt-2 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
                >
                  Use this
                </button>
              </article>
            ))}
          </div>
        ) : null}
        {conciergeError ? <p className="mt-2 text-sm text-rose-600">{conciergeError}</p> : null}
      </article>

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <h2 className="text-lg font-semibold text-slate-900">Quick edit</h2>
        <p className="text-sm text-slate-700">Safe fields only. Full preference updates still happen in intake.</p>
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
            className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save quick edits"}
          </button>
          {saveNotice ? <p className="text-sm text-emerald-700">{saveNotice}</p> : null}
          {error ? <p className="text-sm text-rose-600">{error}</p> : null}
        </div>
      </article>

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Profile photos</h2>
          <p className="text-xs font-medium text-slate-500">
            {profile.photos.length} / {profile.photoLimit} used
          </p>
        </div>
        <p className="mt-1 text-sm text-slate-600">{photoHelperText}</p>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              void handlePhotoFileSelected(file);
            }
            event.currentTarget.value = "";
          }}
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={photoSaving || profile.photos.length >= profile.photoLimit}
            className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {photoSaving ? "Uploading…" : "Choose photo"}
          </button>
          <p className="text-xs text-slate-500">JPG, PNG, or WEBP. Max 10MB.</p>
        </div>
        {photoNotice ? <p className="mt-2 text-sm text-emerald-700">{photoNotice}</p> : null}
        {photoError ? <p className="mt-2 text-sm text-rose-600">{photoError}</p> : null}
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {profile.photos.length ? (
            profile.photos.map((photo, index) => (
              <div key={`${photo}-${index}`} className="rounded-md border border-slate-200 p-2">
                <div className="aspect-[4/5] overflow-hidden rounded-md bg-slate-100">
                  <img src={photo} alt={`Profile ${index + 1}`} className="h-full w-full object-cover" />
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemovePhoto(index)}
                  disabled={photoSaving}
                  className="mt-2 w-full rounded-md border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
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

      {chemistry?.enabled ? (
        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-lg font-semibold text-slate-900">Chemistry (optional)</h2>
          <p className="text-sm text-slate-700">
            Pick a few photos to help us understand your interests (like travel, cooking, outdoors).
          </p>
          <p className="text-xs text-slate-500">
            We only create general interest tags and never infer sensitive traits.
          </p>

          <input
            ref={chemistryFileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void handleChemistryPhotoSelected(file);
              }
              event.currentTarget.value = "";
            }}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => chemistryFileInputRef.current?.click()}
              disabled={chemistryBusy || chemistry.photoCount >= chemistry.maxPhotos}
              className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Upload Chemistry photo
            </button>
            <button
              type="button"
              onClick={() => void handleRunChemistry()}
              disabled={chemistryBusy}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Reprocess tags
            </button>
            <p className="text-xs text-slate-500">
              {chemistry.photoCount} / {chemistry.maxPhotos} uploaded
            </p>
          </div>

          <div className="mt-3">
            <label className="space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Chemistry tags</span>
              <textarea
                rows={2}
                value={chemistryTagsInput}
                onChange={(event) => setChemistryTagsInput(event.target.value)}
                placeholder="hiking, dogs, coffee, live_music"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleSaveChemistryTags()}
              disabled={chemistryBusy}
              className="mt-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Save tags
            </button>
          </div>

          {chemistry.photos.length ? (
            <ul className="mt-3 space-y-2">
              {chemistry.photos.map((photo) => (
                <li key={photo.id} className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-sm">
                  <div>
                    <p className="font-medium text-slate-700">Photo {photo.id.slice(0, 8)}</p>
                    <p className="text-xs text-slate-500">{photo.status}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteChemistryPhoto(photo.id)}
                    disabled={chemistryBusy}
                    className="rounded-md border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {chemistryNotice ? <p className="mt-2 text-sm text-emerald-700">{chemistryNotice}</p> : null}
          {chemistryError ? <p className="mt-2 text-sm text-rose-600">{chemistryError}</p> : null}
        </article>
      ) : null}
    </section>
  );
}
