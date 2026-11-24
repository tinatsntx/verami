import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuthSession } from '../../hooks/useAuthSession';
import { postJSON } from '../../api/http';

const opaque = /^[A-Za-z0-9_-]{43}$/;
export function nativeSignInParameters(
  search: string,
): { challenge: string; state: string } | null {
  const params = new URLSearchParams(search);
  const challenge = params.get('challenge') || '';
  const state = params.get('state') || '';
  return params.getAll('challenge').length === 1 &&
    params.getAll('state').length === 1 &&
    opaque.test(challenge) &&
    opaque.test(state)
    ? { challenge, state }
    : null;
}
export function nativeCallback(
  code: string,
  state: string,
  scheme = import.meta.env.VITE_NATIVE_CALLBACK_SCHEME || 'verami',
) {
  if (!opaque.test(code) || !opaque.test(state)) throw new Error('Invalid sign-in response');
  if (scheme !== 'verami' && scheme !== 'verami-staging')
    throw new Error('Invalid native build configuration');
  return `${scheme}://auth/callback?${new URLSearchParams({ code, state })}`;
}
export function NativeSignInPage() {
  const { session, loading } = useAuthSession();
  const { search } = useLocation();
  const params = nativeSignInParameters(search);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const callback = params ? `/native/sign-in?${new URLSearchParams(params)}` : '';
  async function continueInApp() {
    if (!params || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await postJSON<{ code: string }>('/v1/auth/native/grant', {
        challenge: params.challenge,
      });
      window.location.assign(nativeCallback(result.code, params.state));
    } catch {
      setError(
        'We couldn’t connect to the iPhone app. Please try again or reopen sign-in from Verami.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-[#f8f8fc] px-6 py-20 text-[#15172d]">
      <div className="mx-auto max-w-md space-y-6 rounded-3xl bg-white p-8 shadow-sm">
        <div className="flex items-center gap-2.5">
          <img src="/media/verami/verami_logo_mark.svg" alt="" width={36} height={36} />
          <span className="text-2xl font-extrabold text-[#1f2937]">Verami</span>
        </div>
        <h1 className="text-4xl font-semibold">Your connection starts here.</h1>
        {!params ? (
          <p role="alert">
            This sign-in link has expired or is incomplete. Please open Verami on your iPhone and
            start again.
          </p>
        ) : loading ? (
          <p role="status">Checking your account…</p>
        ) : !session?.user ? (
          <>
            <p>Sign in securely, then return to the Verami iPhone app.</p>
            <Link
              className="inline-block rounded-full bg-brand-600 hover:bg-brand-700 focus-visible:outline-brand-600 px-6 py-3 text-white"
              to={`/login?callbackUrl=${encodeURIComponent(callback)}`}
            >
              Sign in to Verami
            </Link>
          </>
        ) : (
          <>
            <p>
              Continue as {session.user.email}. Only continue if you opened this page from the
              Verami iPhone app.
            </p>
            <button
              className="rounded-full bg-brand-600 hover:bg-brand-700 focus-visible:outline-brand-600 px-6 py-3 text-white disabled:opacity-50"
              disabled={busy}
              onClick={() => void continueInApp()}
            >
              {busy ? 'Connecting…' : 'Continue in Verami'}
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <p className="text-sm">Verami never shares your sign-in password with the app.</p>
      </div>
    </main>
  );
}
