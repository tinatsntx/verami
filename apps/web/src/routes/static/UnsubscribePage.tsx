import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { unsubscribeEmail } from '../../api/emailPreferences';
export function UnsubscribePage() {
  const [token] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '',
  );
  const [category, setCategory] = useState<'all' | 'launch' | 'product'>('all');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    document.title = 'Email preferences - Verami';
    if (window.location.hash)
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search,
      );
  }, []);
  async function submit() {
    setBusy(true);
    setError('');
    try {
      await unsubscribeEmail(token, category);
      setDone(true);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Please retry or contact privacy@verami.app.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="verami-canvas min-h-screen px-4 py-8">
      <section className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <img src="/media/verami/brand-2026-11/verami-icon-flat.svg" alt="Verami" className="mb-6 h-10 w-10" />
        <h1 className="text-3xl font-semibold tracking-tight">
          {done ? 'Your email choice is saved' : 'Unsubscribe from email'}
        </h1>
        {done ? (
          <p role="status" className="mt-4 leading-relaxed">
            {category === 'all'
              ? 'You’re unsubscribed from all optional Verami emails.'
              : category === 'launch'
                ? 'You’re unsubscribed from local launch emails.'
                : 'You’re unsubscribed from product news and offers.'}{' '}
            Account verification, recovery, security, and transaction emails remain available.
          </p>
        ) : token ? (
          <form
            className="mt-5 grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label className="grid gap-2 text-base font-medium">
              Emails to stop
              <select
                value={category}
                disabled={busy}
                onChange={(e) => setCategory(e.target.value as typeof category)}
                className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base"
              >
                <option value="all">All optional emails</option>
                <option value="launch">Local launch emails</option>
                <option value="product">Product news and offers</option>
              </select>
            </label>
            <button
              disabled={busy}
              className="min-h-12 rounded-xl bg-brand-600 px-4 py-3 font-semibold text-white disabled:opacity-60"
            >
              {busy ? 'Saving…' : 'Unsubscribe'}
            </button>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
          </form>
        ) : (
          <p className="mt-4 leading-relaxed text-slate-600">
            Open the unsubscribe link in your Verami email, sign in to manage preferences, or
            contact us below. No subscription change has been made.
          </p>
        )}
        <a
          href="mailto:privacy@verami.app?subject=Unsubscribe%20request"
          className="mt-5 inline-flex min-h-11 items-center font-semibold text-brand-700 underline"
        >
          Email privacy@verami.app for help
        </a>
        <div className="mt-3 flex flex-wrap gap-5">
          <Link
            to="/preferences"
            className="inline-flex min-h-11 items-center text-sm text-brand-700 underline"
          >
            Communication preferences
          </Link>
          <Link
            to="/privacy"
            className="inline-flex min-h-11 items-center text-sm text-brand-700 underline"
          >
            Privacy Policy
          </Link>
        </div>
      </section>
    </main>
  );
}
