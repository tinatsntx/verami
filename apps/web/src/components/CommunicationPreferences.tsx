import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChatBubbleLeftRightIcon, EnvelopeIcon } from '@heroicons/react/24/outline';
import { useAuthSession } from '../hooks/useAuthSession';
import { FEATURE_EMAIL_PREFERENCES_ENABLED } from '../config/featureFlags';
import {
  fetchEmailPreferences,
  saveEmailPreferences,
  type EmailPreferences,
} from '../api/emailPreferences';

export function CommunicationPreferences() {
  const { session, loading } = useAuthSession();
  const [values, setValues] = useState<EmailPreferences | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  const principal = session?.user?.email ?? session?.user?.id;
  useEffect(() => {
    let active = true;
    setValues(null);
    setError('');
    setSaved(false);
    if (!FEATURE_EMAIL_PREFERENCES_ENABLED || !principal) return;
    setBusy(true);
    void fetchEmailPreferences()
      .then((data) => {
        if (active) setValues(data);
      })
      .catch(() => {
        if (active) setError('We couldn’t load your preferences. Please retry.');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [principal, reload]);
  async function save(allOff = false) {
    if (!values) return;
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const next = await saveEmailPreferences(
        allOff
          ? { launch: false, product: false }
          : { launch: values.launch, product: values.product },
      );
      setValues(next);
      setSaved(true);
    } catch {
      setError('Your changes weren’t saved. Please retry.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-4 grid gap-4">
      <section
        className="rounded-2xl border border-slate-200 p-4"
        aria-labelledby="email-updates-title"
      >
        <div className="flex items-center gap-3">
          <EnvelopeIcon className="h-5 w-5 text-brand-600" aria-hidden="true" />
          <h3 id="email-updates-title" className="text-base font-semibold text-slate-900">
            Email updates
          </h3>
        </div>
        {!FEATURE_EMAIL_PREFERENCES_ENABLED ? (
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Use the unsubscribe link in an email or{' '}
            <a href="mailto:privacy@verami.app" className="underline">
              contact privacy@verami.app
            </a>{' '}
            for help.
          </p>
        ) : loading ? (
          <p role="status" className="mt-3">
            Loading your account…
          </p>
        ) : !principal ? (
          <div className="mt-3">
            <p className="text-sm text-slate-600">
              Sign in to view and change your email preferences. You can also unsubscribe directly
              from a link in a Verami email.
            </p>
            <Link
              className="mt-3 inline-flex min-h-11 items-center font-semibold text-brand-700 underline"
              to="/login?callbackUrl=%2Fpreferences"
            >
              Sign in to manage email
            </Link>
          </div>
        ) : (
          <>
            {!values && busy && (
              <p role="status" className="mt-3">
                Loading preferences…
              </p>
            )}
            {values && (
              <form
                className="mt-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <fieldset disabled={busy} className="grid gap-3">
                  <legend className="sr-only">Optional email categories</legend>
                  {(
                    [
                      ['launch', 'Email me when Verami launches near me'],
                      ['product', 'Product news and offers'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3 text-base"
                    >
                      <input
                        type="checkbox"
                        className="h-5 w-5 shrink-0 accent-brand-600"
                        checked={values[key]}
                        disabled={!values.canSubscribe && !values[key]}
                        onChange={(event) => {
                          setValues({ ...values, [key]: event.target.checked });
                          setSaved(false);
                        }}
                      />
                      {label}
                    </label>
                  ))}
                  {!values.canSubscribe && (
                    <p className="text-sm text-slate-600">
                      You can turn emails off. To subscribe, verify your email and resolve any
                      pending account deletion.
                    </p>
                  )}
                  <button
                    type="submit"
                    className="min-h-12 rounded-xl bg-brand-600 px-4 py-3 font-semibold text-white disabled:opacity-60"
                  >
                    {busy ? 'Saving…' : 'Save preferences'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void save(true)}
                    className="min-h-11 px-2 text-sm font-semibold text-brand-700 underline"
                  >
                    Unsubscribe from all optional emails
                  </button>
                </fieldset>
              </form>
            )}
            {error && (
              <div className="mt-3">
                <p role="alert" className="text-sm text-red-700">
                  {error}
                </p>
                {!values && (
                  <button
                    type="button"
                    onClick={() => setReload((n) => n + 1)}
                    className="min-h-11 font-semibold text-brand-700 underline"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
            {saved && (
              <p role="status" className="mt-3 text-sm text-emerald-800">
                Your email preferences are saved.
              </p>
            )}
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Account verification, recovery, security, and transaction emails remain available.
            </p>
          </>
        )}
      </section>
      <section className="flex items-start gap-3 rounded-2xl border border-slate-200 p-4">
        <ChatBubbleLeftRightIcon
          className="mt-1 h-5 w-5 shrink-0 text-brand-600"
          aria-hidden="true"
        />
        <div>
          <h3 className="text-base font-semibold text-slate-900">Text messages</h3>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">
            To stop texts, reply STOP to a Verami message. Reply HELP for assistance.
          </p>
        </div>
      </section>
    </div>
  );
}
