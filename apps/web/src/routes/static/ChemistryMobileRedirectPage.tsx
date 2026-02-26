import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

function buildDeepLink(token: string): string {
  const encoded = encodeURIComponent(token.trim());
  return `verami://chemistry-scan?token=${encoded}`;
}

export function ChemistryMobileRedirectPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const deepLink = useMemo(() => (token.length ? buildDeepLink(token) : "verami://chemistry-scan"), [token]);
  const [opening, setOpening] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const installUrl = useMemo(() => {
    const raw = String(import.meta.env.VITE_VERAMI_APP_INSTALL_URL ?? "").trim();
    return raw.length ? raw : null;
  }, []);

  const handleOpenApp = () => {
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
        {openFailed ? (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">Couldn’t open the Verami app from this browser.</p>
            <p className="mt-1">
              Make sure the Verami app is installed. Then return here and tap “Open Chemistry scan” again.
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
        <Link to="/dashboard/profile" className="mt-4 inline-flex text-xs font-semibold text-[var(--verami-color-primary)] hover:underline">
          Back to profile
        </Link>
      </section>
    </main>
  );
}
