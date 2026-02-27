import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { readErrorEnvelope } from "../../api/errorEnvelope";
import {
  completeChemistryScanSession,
  getChemistryScanSessionStatus,
  uploadChemistryScanPhoto,
} from "../../api/identity";
import { HttpError } from "../../api/http";

function buildDeepLink(token: string): string {
  const encoded = encodeURIComponent(token.trim());
  return `verami://chemistry-scan?token=${encoded}`;
}

function formatDateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Unknown";
  }
  return parsed.toLocaleString();
}

type ChemistrySessionState = "loading" | "ready" | "invalid" | "expired" | "completed";

const ACCEPTED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_BROWSER_SCAN_FILES = 100;

export function ChemistryMobileRedirectPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const deepLinkOverride = searchParams.get("open")?.trim() ?? "";
  const deepLink = useMemo(() => {
    if (deepLinkOverride.length) {
      return deepLinkOverride;
    }
    return token.length ? buildDeepLink(token) : "verami://chemistry-scan";
  }, [deepLinkOverride, token]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sessionState, setSessionState] = useState<ChemistrySessionState>("loading");
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [opening, setOpening] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const [showBrowserFallback, setShowBrowserFallback] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const installUrl = useMemo(() => {
    const raw = String(import.meta.env.VITE_VERAMI_APP_INSTALL_URL ?? "").trim();
    return raw.length ? raw : null;
  }, []);

  useEffect(() => {
    let active = true;
    if (!token.length) {
      setSessionState("invalid");
      return;
    }
    setSessionState("loading");
    setNotice(null);
    setError(null);

    void getChemistryScanSessionStatus(token)
      .then((session) => {
        if (!active) return;
        setExpiresAt(session.expiresAt);
        setUploadedCount(session.uploadedCount);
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
        }
        setSessionState("invalid");
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleOpenApp = () => {
    if (sessionState !== "ready") {
      return;
    }
    setOpening(true);
    setOpenFailed(false);
    setError(null);
    setNotice(null);
    const startedAt = Date.now();
    window.location.assign(deepLink);
    window.setTimeout(() => {
      if (document.visibilityState === "visible" && Date.now() - startedAt >= 1200) {
        setOpenFailed(true);
      }
      setOpening(false);
    }, 1500);
  };

  const handleBrowserFiles = async (fileList: FileList | null) => {
    if (!fileList || !token.length || sessionState !== "ready") {
      return;
    }
    const files = Array.from(fileList)
      .filter((file) => ACCEPTED_MIME.has(file.type))
      .slice(0, MAX_BROWSER_SCAN_FILES);
    if (!files.length) {
      setError("Choose JPG, PNG, or WEBP photos.");
      return;
    }
    setUploading(true);
    setError(null);
    setNotice(null);

    let uploaded = 0;
    let stoppedByError = false;
    for (const file of files) {
      try {
        await uploadChemistryScanPhoto({ token, file });
        uploaded += 1;
      } catch (err) {
        stoppedByError = true;
        const envelope = await readErrorEnvelope(err);
        setError(envelope?.message ?? "Couldn’t upload one of the photos. You can retry.");
        break;
      }
    }

    if (uploaded > 0) {
      const nextCount = uploadedCount + uploaded;
      setUploadedCount(nextCount);
      setNotice(stoppedByError ? `Uploaded ${uploaded} photo(s) before stopping.` : `Uploaded ${uploaded} photo(s).`);
    }
    setUploading(false);
  };

  const handleCompleteInBrowser = async () => {
    if (!token.length || sessionState !== "ready") {
      return;
    }
    if (uploadedCount <= 0) {
      setError("Upload at least one photo before completing Chemistry scan.");
      return;
    }
    setCompleting(true);
    setError(null);
    setNotice(null);
    try {
      await completeChemistryScanSession({
        token,
        scannedAssets: uploadedCount,
        uploadedAssets: uploadedCount,
      });
      setSessionState("completed");
      setNotice("Chemistry scan submitted. You can return to profile.");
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
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Open in the Verami app</h1>
        <p className="mt-2 text-sm text-slate-700">
          We use your phone camera roll permissions to run Chemistry scan and improve curated match drops.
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
            This Chemistry scan link expired. Go back to profile and start a new session.
          </div>
        ) : null}

        {sessionState === "completed" ? (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            Chemistry scan is already complete for this session. Return to profile to see status updates.
          </div>
        ) : null}

        {sessionState === "ready" ? (
          <>
            <button
              type="button"
              onClick={handleOpenApp}
              className="mt-4 inline-flex rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] hover:opacity-95"
            >
              {opening ? "Opening app..." : "Open Chemistry scan"}
            </button>
            <p className="mt-3 text-xs text-slate-500">
              Tap once to open the app. If your phone blocks it, allow opening external apps when prompted.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Automatic Chemistry scan runs only in the Verami app. Browser mode requires manually choosing photos due iOS privacy rules.
            </p>
            {expiresAt ? <p className="mt-1 text-xs text-slate-500">Session expires: {formatDateTime(expiresAt)}</p> : null}
            <p className="mt-1 text-xs text-slate-500">Uploaded so far: {uploadedCount}</p>
            <button
              type="button"
              onClick={() => setShowBrowserFallback((current) => !current)}
              className="mt-2 inline-flex text-xs font-semibold text-[var(--verami-color-primary)] hover:underline"
            >
              {showBrowserFallback ? "Hide browser fallback" : "Can’t open app? Continue in browser"}
            </button>
          </>
        ) : null}

        {openFailed ? (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">Couldn’t open the Verami app from this browser.</p>
            <p className="mt-1">
              Make sure the Verami app is installed. You can also finish Chemistry scan in this browser below.
            </p>
            {installUrl ? (
              <a
                href={installUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Install / open Verami app
              </a>
            ) : null}
          </div>
        ) : null}

        {sessionState === "ready" && showBrowserFallback ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h2 className="text-sm font-semibold text-slate-900">Browser fallback scan</h2>
            <p className="mt-1 text-xs text-slate-600">
              Choose photos from your device, upload them, then submit this Chemistry session.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(event) => {
                const files = event.target.files;
                void handleBrowserFiles(files);
                event.currentTarget.value = "";
              }}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || completing}
                className="rounded-md bg-[var(--verami-color-primary)] px-3 py-2 text-xs font-semibold text-white shadow-[0_8px_18px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {uploading ? "Uploading photos..." : "Choose photos"}
              </button>
              <button
                type="button"
                onClick={() => void handleCompleteInBrowser()}
                disabled={uploading || completing || uploadedCount <= 0}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {completing ? "Submitting..." : "Complete Chemistry scan"}
              </button>
            </div>
            {notice ? <p className="mt-2 text-xs text-emerald-700">{notice}</p> : null}
            {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
          </div>
        ) : null}

        <Link to="/dashboard/profile" className="mt-4 inline-flex text-xs font-semibold text-[var(--verami-color-primary)] hover:underline">
          Back to profile
        </Link>
      </section>
    </main>
  );
}
