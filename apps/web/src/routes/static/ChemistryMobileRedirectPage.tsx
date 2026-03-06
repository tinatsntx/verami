import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { readErrorEnvelope } from "../../api/errorEnvelope";
import {
  completeChemistryScanSession,
  getChemistryScanSessionStatus,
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
  const [selectedPhotoCount, setSelectedPhotoCount] = useState(0);
  const [sessionVersion, setSessionVersion] = useState<"v2" | null>(null);
  const [sessionModules, setSessionModules] = useState<{
    visualAttraction: boolean;
    styleTrendFit: boolean;
    premiumPolishCues: boolean;
    bodyPresentation: boolean;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const isChemistryV2Session = sessionVersion === "v2";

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
        setExpiresAt(session.expiresAt);
        setUploadedCount(session.uploadedCount);
        setSelectedPhotoCount(session.selectedPhotoCount);
        setSessionVersion(session.version);
        setSessionModules(session.modules);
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
      await completeChemistryScanSession(
        {
          token,
          scannedAssets: isChemistryV2Session ? selectedPhotoCount : uploadedCount,
          uploadedAssets: isChemistryV2Session ? 0 : uploadedCount,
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
                  <p className="text-sm font-semibold text-slate-900">Selected profile photos</p>
                  <p className="mt-1 text-sm text-slate-700">
                    {selectedPhotoCount} profile photo{selectedPhotoCount === 1 ? "" : "s"} selected for Chemistry.
                  </p>
                  <p className="mt-2 text-xs text-slate-500">
                    Chemistry v2 only uses the profile photos you opted into on dashboard. Verification and selfie-review photos are never included.
                  </p>
                </div>
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <p className="text-sm font-semibold text-slate-900">Selected modules</p>
                  {selectedModuleLabels.length ? (
                    <ul className="mt-2 space-y-1 text-sm text-slate-700">
                      {selectedModuleLabels.map((label) => (
                        <li key={label}>- {label}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-sm text-slate-600">No Chemistry modules were attached to this session.</p>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleComplete()}
                    disabled={completing || selectedPhotoCount <= 0}
                    className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {completing ? "Submitting..." : "Use selected profile photos"}
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Need different photos or modules? Go back to dashboard profile and update your Chemistry selection there.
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
                    disabled={uploading || completing}
                    className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {uploading ? "Uploading..." : "Choose photos"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleComplete()}
                    disabled={uploading || completing || uploadedCount <= 0}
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
          <p className="mt-1 text-sm text-slate-700">Native app auto-scan is coming soon.</p>
        </div>

        {notice ? <p className="mt-3 text-sm text-emerald-700">{notice}</p> : null}
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}

        <Link to="/dashboard/profile" className="mt-4 inline-flex text-xs font-semibold text-[var(--verami-color-primary)] hover:underline">
          Back to profile
        </Link>
      </section>
    </main>
  );
}
