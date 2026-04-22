import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { readErrorEnvelope } from "../../api/errorEnvelope";
import {
  completeChemistryScanSession,
  getChemistryScanSessionStatus,
  type ChemistryScanSessionStatusResponse,
  type ChemistrySessionModules,
  type ChemistrySessionPhotoOption,
  updateChemistryScanSessionSelection,
  uploadChemistryScanPhoto,
} from "../../api/identity";
import { HttpError } from "../../api/http";

type ChemistrySessionState = "loading" | "ready" | "invalid" | "expired" | "completed";

const MAX_BROWSER_SCAN_FILES = 100;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ACCEPTED_BROWSER_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);
const ACCEPTED_UPLOAD_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const DEFAULT_CHEMISTRY_MODULES: ChemistrySessionModules = {
  visualAttraction: true,
  styleTrendFit: true,
  premiumPolishCues: true,
  bodyPresentation: false,
};
const CHEMISTRY_MODULE_OPTIONS: Array<{
  key: keyof ChemistrySessionModules;
  title: string;
  helper: string;
}> = [
  {
    key: "visualAttraction",
    title: "Visual attraction cues",
    helper: "Face, grooming, presence, and overall photo energy.",
  },
  {
    key: "styleTrendFit",
    title: "Style and trend fit",
    helper: "Aesthetic, fashion-forwardness, polish, and vibe.",
  },
  {
    key: "premiumPolishCues",
    title: "Premium and polish cues",
    helper: "Broad style polish only. Never exact clothing prices.",
  },
  {
    key: "bodyPresentation",
    title: "Body and physique presentation",
    helper: "Separate consent. Used only for chemistry matching, never as a public score.",
  },
];

function formatDateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Unknown";
  }
  return parsed.toLocaleString();
}

function normalizeApiBase(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.length) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (!/^https?:$/i.test(parsed.protocol)) {
      return null;
    }
    parsed.pathname = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

async function convertToUploadFile(file: File): Promise<File> {
  const currentType = file.type.toLowerCase();
  if (ACCEPTED_UPLOAD_MIME.has(currentType) && file.size <= MAX_UPLOAD_BYTES) {
    return file;
  }

  if (!ACCEPTED_BROWSER_MIME.has(currentType) && !currentType.length) {
    throw new Error("unsupported_type");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("decode_failed"));
      img.src = objectUrl;
    });

    const maxDimension = 2048;
    const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("canvas_unavailable");
    }
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.84));
    if (!blob) {
      throw new Error("encode_failed");
    }
    const base = file.name.replace(/\.[^.]+$/, "") || "chemistry-photo";
    const convertedName = `${base}.jpg`;
    const converted = new File([blob], convertedName, { type: "image/jpeg" });
    if (converted.size > MAX_UPLOAD_BYTES) {
      throw new Error("file_too_large");
    }
    return converted;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function toHumanError(err: unknown): string {
  if (err instanceof Error) {
    if (err.message === "unsupported_type") {
      return "This photo format isn’t supported. Choose JPG, PNG, WEBP, or HEIC.";
    }
    if (err.message === "file_too_large") {
      return "That photo is too large. Choose a smaller photo.";
    }
  }
  return "Couldn’t prepare one of the photos. Try another selection.";
}

export function ChemistryMobileRedirectPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const apiBaseFromQuery = searchParams.get("api") ?? "";
  const apiBaseUrl = useMemo(() => normalizeApiBase(apiBaseFromQuery), [apiBaseFromQuery]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sessionState, setSessionState] = useState<ChemistrySessionState>("loading");
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [sessionVersion, setSessionVersion] = useState<"v2" | null>(null);
  const [sessionModules, setSessionModules] = useState<ChemistrySessionModules | null>(null);
  const [availablePhotos, setAvailablePhotos] = useState<ChemistrySessionPhotoOption[]>([]);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [bodyConsentAt, setBodyConsentAt] = useState<string | null>(null);
  const [bodyConsentConfirmed, setBodyConsentConfirmed] = useState(false);
  const [showBodyConsentModal, setShowBodyConsentModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [savingSelection, setSavingSelection] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const availablePhotoIdSet = useMemo(() => new Set(availablePhotos.map((photo) => photo.id)), [availablePhotos]);
  const selectedPhotoIdsForCurrentPhotos = useMemo(
    () => selectedPhotoIds.filter((photoId) => availablePhotoIdSet.has(photoId)),
    [availablePhotoIdSet, selectedPhotoIds],
  );
  const selectedPhotoCount = selectedPhotoIdsForCurrentPhotos.length;
  const selectedPhotoIdSet = useMemo(() => new Set(selectedPhotoIdsForCurrentPhotos), [selectedPhotoIdsForCurrentPhotos]);
  const selectedModuleLabels = useMemo(() => {
    if (!sessionModules) {
      return [];
    }
    return [
      sessionModules.visualAttraction ? "Visual attraction cues" : null,
      sessionModules.styleTrendFit ? "Style and trend fit" : null,
      sessionModules.premiumPolishCues ? "Premium and polish cues" : null,
      sessionModules.bodyPresentation ? "Body and physique presentation" : null,
    ].filter((value): value is string => typeof value === "string");
  }, [sessionModules]);
  const chemistryHasSelectedModules = useMemo(
    () => (sessionModules ? Object.values(sessionModules).some(Boolean) : false),
    [sessionModules],
  );

  const isChemistryV2Session = sessionVersion === "v2";

  const applySession = (session: ChemistryScanSessionStatusResponse) => {
    setExpiresAt(session.expiresAt);
    setUploadedCount(session.uploadedCount);
    setSessionVersion(session.version);
    setSessionModules(session.version === "v2" ? session.modules ?? DEFAULT_CHEMISTRY_MODULES : null);
    setAvailablePhotos(session.availablePhotos);
    setSelectedPhotoIds(session.selectedPhotoIds);
    setBodyConsentAt(session.bodyConsentAt);
    setBodyConsentConfirmed(Boolean(session.bodyConsentAt));
  };

  useEffect(() => {
    let active = true;
    if (!token.length) {
      setSessionState("invalid");
      return;
    }
    setSessionState("loading");
    setNotice(null);
    setError(null);

    void getChemistryScanSessionStatus(token, { apiBaseUrl })
      .then((session) => {
        if (!active) return;
        applySession(session);
        if (session.status === "active") {
          setSessionState("ready");
          return;
        }
        if (session.status === "completed") {
          setSessionState("completed");
          return;
        }
        setSessionState("expired");
      })
      .catch(async (err) => {
        if (!active) return;
        if (err instanceof HttpError) {
          const envelope = await readErrorEnvelope(err);
          const reason = envelope?.details?.reason;
          if (reason === "chemistry_scan_session_expired") {
            setSessionState("expired");
            return;
          }
          setError(envelope?.message ?? "Couldn’t load this Chemistry session.");
        } else {
          setError("Couldn’t load this Chemistry session.");
        }
        setSessionState("invalid");
      });

    return () => {
      active = false;
    };
  }, [apiBaseUrl, token]);

  const handleBrowserFiles = async (fileList: FileList | null) => {
    if (!fileList || !token.length || sessionState !== "ready") {
      return;
    }
    const selected = Array.from(fileList).slice(0, MAX_BROWSER_SCAN_FILES);
    if (!selected.length) {
      setError("Choose at least one photo to continue.");
      return;
    }

    setUploading(true);
    setNotice(null);
    setError(null);

    let uploaded = 0;
    for (const selectedFile of selected) {
      try {
        const uploadFile = await convertToUploadFile(selectedFile);
        await uploadChemistryScanPhoto({ token, file: uploadFile }, { apiBaseUrl });
        uploaded += 1;
        setUploadedCount((current) => current + 1);
      } catch (err) {
        const envelope = await readErrorEnvelope(err);
        const nextError = envelope?.message ?? toHumanError(err);
        setError(nextError);
        break;
      }
    }

    if (uploaded > 0) {
      setNotice(`Uploaded ${uploaded} photo${uploaded === 1 ? "" : "s"}.`);
    }
    setUploading(false);
  };

  const handleChemistryPhotoToggle = (photoId: string) => {
    setSelectedPhotoIds((current) =>
      current.includes(photoId) ? current.filter((value) => value !== photoId) : [...current, photoId],
    );
  };

  const handleChemistryModuleToggle = (key: keyof ChemistrySessionModules, checked: boolean) => {
    if (!sessionModules) {
      return;
    }
    if (key === "bodyPresentation") {
      if (checked) {
        if (bodyConsentConfirmed || bodyConsentAt) {
          setSessionModules((current) => (current ? { ...current, bodyPresentation: true } : current));
          return;
        }
        setShowBodyConsentModal(true);
        return;
      }
      setSessionModules((current) => (current ? { ...current, bodyPresentation: false } : current));
      return;
    }

    setSessionModules((current) => (current ? { ...current, [key]: checked } : current));
  };

  const confirmBodyPresentationConsent = () => {
    setBodyConsentConfirmed(true);
    setShowBodyConsentModal(false);
    setSessionModules((current) => (current ? { ...current, bodyPresentation: true } : current));
  };

  const persistChemistrySelection = async (showSuccessNotice: boolean, manageBusy = true) => {
    if (!token.length || sessionState !== "ready" || !isChemistryV2Session || !sessionModules) {
      return null;
    }
    if (!selectedPhotoIdsForCurrentPhotos.length) {
      setError("Choose at least one profile photo for Chemistry.");
      return null;
    }
    if (!chemistryHasSelectedModules) {
      setError("Choose at least one Chemistry module.");
      return null;
    }

    const bodyPresentationConfirmed = sessionModules.bodyPresentation && (bodyConsentConfirmed || Boolean(bodyConsentAt));
    if (sessionModules.bodyPresentation && !bodyPresentationConfirmed) {
      setError("Body presentation requires separate consent.");
      return null;
    }

    if (manageBusy) {
      setSavingSelection(true);
    }
    setNotice(null);
    setError(null);
    try {
      const session = await updateChemistryScanSessionSelection(
        {
          token,
          selectedPhotoIds: selectedPhotoIdsForCurrentPhotos,
          modules: sessionModules,
          bodyPresentationConfirmed,
        },
        { apiBaseUrl },
      );
      applySession(session);
      if (showSuccessNotice) {
        setNotice("Chemistry selection updated.");
      }
      return session;
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setError(envelope?.message ?? "Couldn't update Chemistry selection right now.");
      return null;
    } finally {
      if (manageBusy) {
        setSavingSelection(false);
      }
    }
  };

  const handleComplete = async () => {
    if (!token.length || sessionState !== "ready") {
      return;
    }
    if (!isChemistryV2Session && uploadedCount <= 0) {
      setError("Upload at least one photo before completing Chemistry scan.");
      return;
    }
    setCompleting(true);
    setNotice(null);
    setError(null);
    try {
      let scannedAssets = uploadedCount;
      let uploadedAssets = uploadedCount;
      if (isChemistryV2Session) {
        const updatedSession = await persistChemistrySelection(false, false);
        if (!updatedSession) {
          return;
        }
        scannedAssets = updatedSession.selectedPhotoIds.length;
        uploadedAssets = 0;
      }
      await completeChemistryScanSession(
        {
          token,
          scannedAssets,
          uploadedAssets,
        },
        { apiBaseUrl },
      );
      setSessionState("completed");
      setNotice("Chemistry scan submitted. Return to profile to continue.");
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      setError(envelope?.message ?? "Couldn’t complete Chemistry scan right now.");
    } finally {
      setCompleting(false);
    }
  };

  const busy = uploading || savingSelection || completing;

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10">
      <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--verami-color-primary)]">Verami Chemistry</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Chemistry web scan</h1>
        <p className="mt-2 text-sm text-slate-700">
          {isChemistryV2Session
            ? "This Chemistry v2 session uses the profile photos and modules you selected on dashboard to improve curated match drops."
            : "Choose photos you want included in this scan. We use them to infer non-sensitive interest themes for better match drops."}
        </p>

        {sessionState === "loading" ? (
          <p className="mt-4 text-sm text-slate-600">Checking your Chemistry scan session…</p>
        ) : null}

        {sessionState === "invalid" ? (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            This Chemistry link is invalid. Start a new Chemistry session from your dashboard profile page.
          </div>
        ) : null}

        {sessionState === "expired" ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            This Chemistry session expired. Go back to profile and start a new scan.
          </div>
        ) : null}

        {sessionState === "completed" ? (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            Chemistry scan complete. Return to profile to see status updates.
          </div>
        ) : null}

        {sessionState === "ready" ? (
          <>
            {expiresAt ? <p className="mt-4 text-xs text-slate-500">Session expires: {formatDateTime(expiresAt)}</p> : null}
            {isChemistryV2Session ? (
              <>
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Choose Chemistry modules</p>
                      <p className="mt-1 text-xs text-slate-500">
                        Chemistry stays additive and only soft-reranks curated drops when confidence is high enough.
                      </p>
                    </div>
                    <span className="rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                      {chemistryHasSelectedModules ? "Modules selected" : "Choose modules"}
                    </span>
                  </div>
                  <div className="mt-3 grid gap-3">
                    {CHEMISTRY_MODULE_OPTIONS.map((option) => {
                      const checked = sessionModules?.[option.key] ?? false;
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
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Select profile photos for Chemistry</p>
                      <p className="mt-1 text-xs text-slate-500">
                        Only the profile photos checked here can be used for Chemistry. Verification and selfie-review photos are never included.
                      </p>
                    </div>
                    <span className="rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                      {selectedPhotoCount}/{availablePhotos.length} selected
                    </span>
                  </div>
                  {availablePhotos.length ? (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {availablePhotos.map((photo, index) => {
                        const selected = selectedPhotoIdSet.has(photo.id);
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
                    <p className="mt-3 text-sm text-slate-500">No current profile photos are available for Chemistry in this session.</p>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void persistChemistrySelection(true)}
                    disabled={busy || !availablePhotos.length}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {savingSelection ? "Saving..." : "Save Chemistry selection"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleComplete()}
                    disabled={busy || !availablePhotos.length || selectedPhotoCount <= 0 || !chemistryHasSelectedModules}
                    className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {completing ? "Submitting..." : "Use selected profile photos"}
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Selected modules: {selectedModuleLabels.length ? selectedModuleLabels.join(", ") : "None selected"}.
                </p>
              </>
            ) : (
              <>
                <p className="mt-1 text-xs text-slate-500">Uploaded so far: {uploadedCount}</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    void handleBrowserFiles(event.target.files);
                    event.currentTarget.value = "";
                  }}
                />
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busy}
                    className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {uploading ? "Uploading..." : "Choose photos"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleComplete()}
                    disabled={busy || uploadedCount <= 0}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {completing ? "Submitting..." : "Complete Chemistry scan"}
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate-500">Accepted: JPG, PNG, WEBP, HEIC. Large files are auto-compressed.</p>
              </>
            )}
          </>
        ) : null}

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">App setup</p>
          <p className="mt-1 text-sm text-slate-700">Use this phone web flow today. Native-app handoff is not required.</p>
        </div>

        {notice ? <p className="mt-3 text-sm text-emerald-700">{notice}</p> : null}
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}

        <Link to="/dashboard/profile" className="mt-4 inline-flex text-xs font-semibold text-[var(--verami-color-primary)] hover:underline">
          Back to profile
        </Link>
      </section>
      {showBodyConsentModal && isChemistryV2Session ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chemistry-body-consent-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <h3 id="chemistry-body-consent-title" className="text-lg font-semibold text-slate-900">
              Confirm body and physique presentation consent
            </h3>
            <p className="mt-2 text-sm text-slate-700">
              Body and physique presentation is more sensitive. If you opt in, Verami may use your selected profile photos to estimate broad presentation cues for chemistry matching. We do not infer sensitive traits, health, ethnicity, or exact measurements. This is optional and can be deleted anytime.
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
    </main>
  );
}
