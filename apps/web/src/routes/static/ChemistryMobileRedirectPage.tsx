import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { readErrorEnvelope } from "../../api/errorEnvelope";
import { getChemistryScanSessionStatus } from "../../api/identity";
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
  const [sessionState, setSessionState] = useState<ChemistrySessionState>("loading");
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [opening, setOpening] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const [showMoreHelp, setShowMoreHelp] = useState(false);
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
    const startedAt = Date.now();
    window.location.assign(deepLink);
    window.setTimeout(() => {
      if (document.visibilityState === "visible" && Date.now() - startedAt >= 1200) {
        setOpenFailed(true);
      }
      setOpening(false);
    }, 1500);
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
              Chemistry auto-scan runs only inside the Verami app after photo-library permission.
            </p>
            {expiresAt ? <p className="mt-1 text-xs text-slate-500">Session expires: {formatDateTime(expiresAt)}</p> : null}
            <p className="mt-1 text-xs text-slate-500">Uploaded so far: {uploadedCount}</p>
            <button
              type="button"
              onClick={() => setShowMoreHelp((current) => !current)}
              className="mt-2 inline-flex text-xs font-semibold text-[var(--verami-color-primary)] hover:underline"
            >
              {showMoreHelp ? "Hide help" : "Can’t open app? Troubleshooting"}
            </button>
          </>
        ) : null}

        {openFailed ? (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">Couldn’t open the Verami app from this browser.</p>
            <p className="mt-1">
              Make sure the Verami app is installed and up to date, then tap “Open Chemistry scan” again.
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

        {sessionState === "ready" && showMoreHelp ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <h2 className="text-sm font-semibold text-slate-900">Troubleshooting</h2>
            <p className="mt-1 text-xs text-slate-600">
              Browser pages cannot auto-scan camera roll thumbnails on iOS. That permission is available only in the Verami app.
            </p>
            <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-slate-600">
              <li>Install or update Verami app on this phone.</li>
              <li>Return here and tap “Open Chemistry scan”.</li>
              <li>Approve photo-library permission in the app.</li>
            </ol>
          </div>
        ) : null}

        <Link to="/dashboard/profile" className="mt-4 inline-flex text-xs font-semibold text-[var(--verami-color-primary)] hover:underline">
          Back to profile
        </Link>
      </section>
    </main>
  );
}
