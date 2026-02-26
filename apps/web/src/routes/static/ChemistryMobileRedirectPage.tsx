import { useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";

function buildDeepLink(token: string): string {
  const encoded = encodeURIComponent(token.trim());
  return `verami://chemistry-scan?token=${encoded}`;
}

export function ChemistryMobileRedirectPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const deepLink = useMemo(() => (token.length ? buildDeepLink(token) : "verami://chemistry-scan"), [token]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      window.location.assign(deepLink);
    }, 250);
    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [deepLink]);

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10">
      <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--verami-color-primary)]">Verami Chemistry</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">Open in the Verami app</h1>
        <p className="mt-2 text-sm text-slate-700">
          We use your phone camera roll permissions to run Chemistry scan and improve curated match drops.
        </p>
        <a
          href={deepLink}
          className="mt-4 inline-flex rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] hover:opacity-95"
        >
          Open Chemistry scan
        </a>
        <p className="mt-3 text-xs text-slate-500">If the app did not open automatically, tap the button above.</p>
        <Link to="/dashboard/profile" className="mt-4 inline-flex text-xs font-semibold text-[var(--verami-color-primary)] hover:underline">
          Back to profile
        </Link>
      </section>
    </main>
  );
}
