import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CommunicationPreferences } from '../../components/CommunicationPreferences';

export function PreferencesPage() {
  useEffect(() => {
    document.title = 'Communication preferences - Verami';
  }, []);
  return (
    <main className="verami-canvas min-h-screen px-4 py-8">
      <section className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <Link
          to="/launch-gate"
          className="inline-flex min-h-11 items-center gap-2 text-lg font-semibold text-brand-900"
        >
          <img src="/media/verami/brand-2026-11/verami-wordmark.svg" alt="Verami" width={128} height={33} className="h-auto w-28 shrink-0" />
        </Link>
        <h1 className="mt-6 text-3xl font-semibold tracking-tight">
          Stay in touch, on your terms.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          Choose which optional emails you receive from Verami.
        </p>
        <CommunicationPreferences />
        <Link
          to="/privacy"
          className="mt-5 inline-flex min-h-11 items-center text-sm text-brand-700 underline"
        >
          Privacy Policy
        </Link>
      </section>
    </main>
  );
}
