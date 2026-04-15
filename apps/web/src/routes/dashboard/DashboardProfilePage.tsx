import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  createDashboardChemistryMobileSession,
  fetchDashboardProfile,
  fetchDashboardSummary,
  fetchDashboardChemistry,
  patchDashboardProfile,
  removeDashboardProfilePhoto,
  resetDashboardChemistry,
  sendConciergeMessage,
  uploadDashboardProfilePhoto,
  type DashboardChemistryModules,
  type DashboardChemistryState,
  type DashboardProfile,
  type DashboardSummary,
} from "../../api/dashboard";
import { HttpError } from "../../api/http";
import { readErrorEnvelope } from "../../api/errorEnvelope";
import { ConversationPrompts } from "../../components/ConversationPrompts";
import { ProfileStrengthCard } from "../../components/ProfileStrengthCard";
import { buildProfileFieldVariants, type ProfileFieldVariant } from "../../lib/suggestions";
import { QRCodeSVG } from "qrcode.react";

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

function formatDateTime(value: string | null): string {
  if (!value) {
    return "Not set";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Not set";
  }
  return parsed.toLocaleString();
}

function formatChemistryStatusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

const DEFAULT_CHEMISTRY_MODULES: DashboardChemistryModules = {
  visualAttraction: true,
  styleTrendFit: true,
  premiumPolishCues: true,
  bodyPresentation: false,
};

const CHEMISTRY_MODULE_OPTIONS: Array<{
  key: keyof DashboardChemistryModules;
  title: string;
  helper: string;
}> = [
  {
    key: "visualAttraction",
    title: "Visual attraction cues",
    helper: "Face/grooming/presence/photo energy.",
  },
  {
    key: "styleTrendFit",
    title: "Style & trend fit",
    helper: "Aesthetic, fashion-forwardness, polish, vibe.",
  },
  {
    key: "premiumPolishCues",
    title: "Premium / polish cues",
    helper: "Broad style polish only; never exact clothing prices.",
  },
  {
    key: "bodyPresentation",
    title: "Body / physique presentation",
    helper: "Separate consent. Used only for chemistry matching, never as a public score.",
  },
];

function formatChemistryModuleList(modules: DashboardChemistryModules): string {
  const labels = CHEMISTRY_MODULE_OPTIONS.filter((option) => modules[option.key]).map((option) => option.title);
  return labels.length ? labels.join(", ") : "None selected";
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
  const [chemistry, setChemistry] = useState<DashboardChemistryState | null>(null);
  const [chemistryBusy, setChemistryBusy] = useState(false);
  const [chemistryNotice, setChemistryNotice] = useState<string | null>(null);
  const [chemistryError, setChemistryError] = useState<string | null>(null);
  const [chemistrySessionLink, setChemistrySessionLink] = useState<{
    mobileDeepLink: string;
    mobileWebLink: string;
    expiresAt: string;
  } | null>(null);
  const [chemistryModules, setChemistryModules] = useState<DashboardChemistryModules>(DEFAULT_CHEMISTRY_MODULES);
  const [selectedChemistryPhotoIds, setSelectedChemistryPhotoIds] = useState<string[]>([]);
  const [bodyConsentConfirmed, setBodyConsentConfirmed] = useState(false);
  const [showBodyConsentModal, setShowBodyConsentModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
          setChemistry(chemistryResult.value.chemistry);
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

  const chemistryMobileWebLink = chemistrySessionLink?.mobileWebLink ?? chemistry?.scan.mobileWebLink ?? null;
  const chemistryExpiresAt = chemistrySessionLink?.expiresAt ?? chemistry?.scan.expiresAt ?? null;
  const chemistryHasSelectedModules = useMemo(
    () => Object.values(chemistryModules).some(Boolean),
    [chemistryModules],
  );
  const chemistryAvailablePhotoIds = useMemo(
    () => chemistry?.availablePhotos.map((photo) => photo.id) ?? [],
    [chemistry],
  );
  const selectedChemistryPhotoIdsForCurrentPhotos = useMemo(() => {
    const availablePhotoIdSet = new Set(chemistryAvailablePhotoIds);
    return selectedChemistryPhotoIds.filter((photoId) => availablePhotoIdSet.has(photoId));
  }, [chemistryAvailablePhotoIds, selectedChemistryPhotoIds]);
  const selectedChemistryPhotoIdSet = useMemo(
    () => new Set(selectedChemistryPhotoIdsForCurrentPhotos),
    [selectedChemistryPhotoIdsForCurrentPhotos],
  );
  const chemistrySelectionBadgeLabel = useMemo(() => {
    if (!chemistry?.v2Enabled) {
      return null;
    }
    if (!chemistry.availablePhotos.length) {
      return "No profile photos";
    }
    return `${selectedChemistryPhotoIdsForCurrentPhotos.length}/${chemistry.availablePhotos.length} selected`;
  }, [chemistry, selectedChemistryPhotoIdsForCurrentPhotos.length]);
  const chemistrySelectedPhotoCount = selectedChemistryPhotoIdsForCurrentPhotos.length;
  const chemistryCanShowActiveInsights = chemistry?.status === "ready" && chemistry.hasInsights;
  const chemistryCanStart =
    chemistry?.v2Enabled
      ? Boolean(chemistry.availablePhotos.length) &&
        chemistrySelectedPhotoCount > 0 &&
        chemistryHasSelectedModules &&
        !chemistryBusy
      : Boolean(chemistry?.enabled) && !chemistryBusy;

  useEffect(() => {
    if (!chemistry) {
      return;
    }
    const availablePhotoIdSet = new Set(chemistry.availablePhotos.map((photo) => photo.id));
    const selectedPhotoIds = chemistry.selectedPhotoIds.filter((photoId) => availablePhotoIdSet.has(photoId));
    setChemistryModules({ ...chemistry.modules });
    setSelectedChemistryPhotoIds(
      selectedPhotoIds.length ? selectedPhotoIds : chemistry.availablePhotos.map((photo) => photo.id),
    );
    setBodyConsentConfirmed(Boolean(chemistry.bodyConsentAt));
  }, [chemistry]);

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
          nextBestActions: summary?.nextBestActions?.slice(0, 3).map((action) => ({
            key: action.key,
            title: action.title,
            detail: action.detail,
            conciergeMode: action.conciergeMode,
          })),
          relationshipProfile: summary
            ? {
                band: summary.relationshipProfile.band,
                overallScore: summary.relationshipProfile.overallScore,
                summaryBullets: summary.relationshipProfile.summaryBullets.slice(0, 2),
              }
            : null,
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
      setChemistrySessionLink(null);
      await refreshChemistry().catch((err) => {
        console.error("dashboard chemistry refresh failed after photo upload", err);
      });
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
      setChemistrySessionLink(null);
      await refreshChemistry().catch((err) => {
        console.error("dashboard chemistry refresh failed after photo removal", err);
      });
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
    setChemistry(payload.chemistry);
  };

  const handleChemistryPhotoToggle = (photoId: string) => {
    setSelectedChemistryPhotoIds((current) =>
      current.includes(photoId) ? current.filter((value) => value !== photoId) : [...current, photoId],
    );
  };

  const handleChemistryModuleToggle = (key: keyof DashboardChemistryModules, checked: boolean) => {
    if (key === "bodyPresentation") {
      if (checked) {
        if (bodyConsentConfirmed || chemistry?.bodyConsentAt) {
          setChemistryModules((current) => ({ ...current, bodyPresentation: true }));
          return;
        }
        setShowBodyConsentModal(true);
        return;
      }
      setChemistryModules((current) => ({ ...current, bodyPresentation: false }));
      return;
    }

    setChemistryModules((current) => ({ ...current, [key]: checked }));
  };

  const confirmBodyPresentationConsent = () => {
    setBodyConsentConfirmed(true);
    setShowBodyConsentModal(false);
    setChemistryModules((current) => ({ ...current, bodyPresentation: true }));
  };

  const handleStartChemistryOnPhone = async () => {
    setChemistryBusy(true);
    setChemistryError(null);
    setChemistryNotice(null);
    try {
      const session = await createDashboardChemistryMobileSession(
        chemistry?.v2Enabled
          ? {
              selectedPhotoIds: selectedChemistryPhotoIdsForCurrentPhotos,
              modules: chemistryModules,
              bodyPresentationConfirmed:
                chemistryModules.bodyPresentation && (bodyConsentConfirmed || Boolean(chemistry?.bodyConsentAt)),
            }
          : undefined,
      );
      setChemistrySessionLink({
        mobileDeepLink: session.mobileDeepLink,
        mobileWebLink: session.mobileWebLink,
        expiresAt: session.expiresAt,
      });
      setChemistryNotice(
        chemistry?.v2Enabled
          ? "Chemistry v2 session created. Continue on your phone."
          : "Chemistry session created. Continue on your phone.",
      );
      if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
        window.location.assign(session.mobileWebLink);
        return;
      }
      await refreshChemistry();
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setChemistryError(envelope?.message ?? "Couldn’t start Chemistry on mobile right now.");
    } finally {
      setChemistryBusy(false);
    }
  };

  const handleResetChemistry = async () => {
    const confirmed = window.confirm("Delete all Chemistry insights and scan artifacts from your account?");
    if (!confirmed) {
      return;
    }
    setChemistryBusy(true);
    setChemistryError(null);
    setChemistryNotice(null);
    try {
      await resetDashboardChemistry();
      const nextSelectedPhotoIds = chemistry?.availablePhotos.map((photo) => photo.id) ?? [];
      setSelectedChemistryPhotoIds(nextSelectedPhotoIds);
      setBodyConsentConfirmed(false);
      setChemistry((current) =>
        current
          ? {
              ...current,
              status: "off",
              updatedAt: null,
              photoCount: nextSelectedPhotoIds.length,
              consentAt: null,
              hasInsights: false,
              consentVersion: null,
              selectedPhotoIds: nextSelectedPhotoIds,
              bodyConsentAt: null,
              insightsVersion: null,
              scan: {
                ...current.scan,
                status: "not_started",
                createdAt: null,
                expiresAt: null,
                uploadedCount: 0,
                mobileDeepLink: null,
                mobileWebLink: null,
              },
            }
          : current,
      );
      setChemistrySessionLink(null);
      setChemistryNotice("Chemistry data deleted.");
      await refreshChemistry();
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setChemistryError(envelope?.message ?? "Couldn’t delete Chemistry data right now.");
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
          {chemistry.v2Enabled ? (
            <>
              <p className="mt-1 text-sm text-slate-700">
                Choose whether Chemistry can use your selected profile photos to estimate first-pass attraction and style fit for curated match drops. We never infer sensitive traits or exact clothing prices. Chemistry insights are internal, exportable, and deletable anytime.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Chemistry only uses the profile photos you opt into here. Verification and selfie-review photos are never included. Opting out does not reduce profile visibility.
              </p>

              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Choose Chemistry modules</p>
                    <p className="text-xs text-slate-500">Chemistry stays additive and only acts as a soft reranker for curated drops.</p>
                  </div>
                  <span className="rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                    {chemistryHasSelectedModules ? "Modules selected" : "Choose modules"}
                  </span>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {CHEMISTRY_MODULE_OPTIONS.map((option) => {
                    const checked = chemistryModules[option.key];
                    return (
                      <label
                        key={option.key}
                        className={`rounded-2xl border p-3 transition ${
                          checked
                            ? "border-[var(--verami-color-primary)] bg-[rgba(79,70,229,0.06)]"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => handleChemistryModuleToggle(option.key, event.target.checked)}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-[var(--verami-color-primary)] focus:ring-[var(--verami-color-primary)]"
                          />
                          <div>
                            <p className="text-sm font-semibold text-slate-900">{option.title}</p>
                            <p className="mt-1 text-xs text-slate-500">{option.helper}</p>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Select profile photos for Chemistry</p>
                    <p className="text-xs text-slate-500">
                      Only the profile photos checked here can be used for Chemistry v2. Mobile continuation preserves this selection.
                    </p>
                  </div>
                  {chemistrySelectionBadgeLabel ? (
                    <span className="rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                      {chemistrySelectionBadgeLabel}
                    </span>
                  ) : null}
                </div>
                {chemistry.availablePhotos.length ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {chemistry.availablePhotos.map((photo, index) => {
                      const selected = selectedChemistryPhotoIdSet.has(photo.id);
                      return (
                        <label
                          key={photo.id}
                          className={`rounded-2xl border p-2 transition ${
                            selected
                              ? "border-[var(--verami-color-primary)] bg-[rgba(79,70,229,0.06)]"
                              : "border-slate-200 bg-white"
                          }`}
                        >
                          <div className="aspect-[4/5] overflow-hidden rounded-xl bg-slate-100">
                            <img src={photo.url} alt={`Chemistry option ${index + 1}`} className="h-full w-full object-cover" />
                          </div>
                          <div className="mt-2 flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => handleChemistryPhotoToggle(photo.id)}
                              className="h-4 w-4 rounded border-slate-300 text-[var(--verami-color-primary)] focus:ring-[var(--verami-color-primary)]"
                            />
                            <span className="text-xs font-semibold text-slate-700">
                              {selected ? "Selected for Chemistry" : "Exclude from Chemistry"}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">Add at least one profile photo above before starting Chemistry.</p>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-slate-700">
                Chemistry can use your opted-in scan photos to add a small first-pass visual/style rerank to curated match drops. It stays optional, additive, exportable, and deletable anytime.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Chemistry never changes your visibility when it is off.
              </p>
            </>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleStartChemistryOnPhone()}
              disabled={!chemistryCanStart}
              className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {chemistryBusy ? "Starting..." : "Start Chemistry on phone"}
            </button>
            <button
              type="button"
              onClick={() => void handleResetChemistry()}
              disabled={chemistryBusy}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-rose-300 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Delete Chemistry data
            </button>
          </div>
          {chemistry.v2Enabled && !chemistry.availablePhotos.length ? (
            <p className="mt-2 text-sm text-slate-500">Chemistry becomes available after you add profile photos above.</p>
          ) : null}
          {chemistry.v2Enabled && chemistry.availablePhotos.length > 0 && !chemistrySelectedPhotoCount ? (
            <p className="mt-2 text-sm text-slate-500">Choose at least one profile photo for Chemistry before starting scan.</p>
          ) : null}
          {chemistry.v2Enabled && chemistry.availablePhotos.length > 0 && !chemistryHasSelectedModules ? (
            <p className="mt-2 text-sm text-slate-500">Choose at least one Chemistry module before starting scan.</p>
          ) : null}

          {chemistryMobileWebLink ? (
            <div className="mt-4 grid gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-[180px,1fr]">
              <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2">
                <QRCodeSVG value={chemistryMobileWebLink} size={168} includeMargin />
              </div>
              <div className="space-y-2 text-sm text-slate-700">
                <p className="font-semibold text-slate-900">Continue scan on phone browser</p>
                <p>
                  {chemistry.v2Enabled
                    ? "Scan this QR code from your phone to continue Chemistry v2 with the profile photos and modules selected above."
                    : "Scan this QR code from your phone to continue Chemistry and finish the optional web scan."}
                </p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={chemistryMobileWebLink}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
                  >
                    Open mobile scan link
                  </a>
                </div>
                <p className="text-xs text-slate-500">
                  Chemistry continues in your phone browser today. Native-app handoff is not required.
                </p>
                <p className="text-xs text-slate-500">Session expires: {formatDateTime(chemistryExpiresAt)}</p>
              </div>
            </div>
          ) : null}

          <div className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
            <p>Status: {formatChemistryStatusLabel(chemistry.status)}</p>
            <p>Consent captured: {formatDateTime(chemistry.consentAt)}</p>
            <p>Last updated: {formatDateTime(chemistry.updatedAt)}</p>
            {chemistry.v2Enabled ? <p>Selected modules: {formatChemistryModuleList(chemistryModules)}</p> : null}
            {chemistry.v2Enabled ? <p>Selected profile photos: {chemistrySelectedPhotoCount}</p> : null}
            {chemistry.v2Enabled ? <p>Body consent captured: {formatDateTime(chemistry.bodyConsentAt)}</p> : null}
          </div>
          {chemistryCanShowActiveInsights ? (
            <p className="mt-2 text-sm text-emerald-700">
              Chemistry insights are active and can softly rerank curated match drops when confidence is high enough.
            </p>
          ) : null}
          {chemistryNotice ? <p className="mt-2 text-sm text-emerald-700">{chemistryNotice}</p> : null}
          {chemistryError ? <p className="mt-2 text-sm text-rose-600">{chemistryError}</p> : null}
        </article>
      ) : (
        <article className="rounded-3xl border border-slate-200 bg-white/80 p-5 shadow-[0_12px_30px_rgba(15,23,42,0.06)]">
          <h2 className="text-lg font-semibold text-slate-900">Chemistry</h2>
          <p className="mt-1 text-sm text-slate-600">Chemistry scan is currently unavailable for this account.</p>
        </article>
      )}
      {showBodyConsentModal && chemistry?.v2Enabled ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chemistry-body-consent-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <h3 id="chemistry-body-consent-title" className="text-lg font-semibold text-slate-900">
              Confirm body / physique presentation consent
            </h3>
            <p className="mt-2 text-sm text-slate-700">
              Body / physique presentation is more sensitive. If you opt in, Verami may use your selected profile photos to estimate broad presentation cues for chemistry matching. We do not infer sensitive traits, health, ethnicity, or exact measurements. This is optional and can be deleted anytime.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                onClick={() => setShowBodyConsentModal(false)}
              >
                Keep off
              </button>
              <button
                type="button"
                className="rounded-md bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
                onClick={confirmBodyPresentationConsent}
              >
                I consent
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

