import { Link } from "react-router-dom";

export function DashboardPrivacyPage() {
  return (
    <section className="space-y-4">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">Privacy</h1>
        <p className="text-sm text-slate-600">
          Download your data or request account deletion from one place.
        </p>
      </header>

      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="space-y-2 text-sm text-slate-700">
          <p>Review policy details, data export, and deletion workflows.</p>
          <p>We’ll guide you through export/deletion requests from one place.</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/privacy"
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Open privacy center
          </Link>
          <a
            href="mailto:support@verami.app?subject=Data%20export%20request"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"
          >
            Contact support
          </a>
        </div>
      </article>
    </section>
  );
}
