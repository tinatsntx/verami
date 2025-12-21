import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getProviders, getSession, signIn, type AuthProviders } from "../../lib/authClient";

const CALLBACK_URL = "/dashboard";

export function LoginPage() {
  const navigate = useNavigate();
  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let active = true;

    const loadSession = async () => {
      try {
        const session = await getSession();
        if (!active) {
          return;
        }
        if (session?.user) {
          navigate(CALLBACK_URL, { replace: true });
          return;
        }
      } catch (err) {
        console.warn("Failed to check session", err);
      } finally {
        if (active) {
          setCheckingSession(false);
        }
      }
    };

    void loadSession();

    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    let active = true;

    const loadProviders = async () => {
      try {
        const data = await getProviders();
        if (active) {
          setProviders(data);
        }
      } catch (err) {
        console.warn("Failed to load auth providers", err);
        if (active) {
          setProviders({});
        }
      }
    };

    void loadProviders();

    return () => {
      active = false;
    };
  }, []);

  const appleEnabled = useMemo(() => Boolean(providers?.apple), [providers]);

  const handleProvider = async (providerId: string) => {
    setError(null);
    setBusyProvider(providerId);
    try {
      await signIn(providerId, CALLBACK_URL);
    } catch (err) {
      console.error("Sign in failed", err);
      setError("We could not start sign in. Please try again.");
    } finally {
      setBusyProvider(null);
    }
  };

  const buttonBase =
    "flex w-full items-center justify-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition";

  if (checkingSession) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <div className="rounded-2xl bg-white px-6 py-4 shadow-md">
          <p className="text-sm text-slate-600">Checking your session...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl items-stretch px-4 py-10 sm:px-8">
        <div className="grid w-full overflow-hidden rounded-3xl bg-white shadow-2xl lg:grid-cols-[1.1fr_0.9fr]">
          <section className="flex flex-col justify-between gap-10 bg-white p-8 sm:p-12">
            <div className="space-y-3">
              <span className="inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-indigo-700">
                Verami
              </span>
              <h1 className="text-3xl font-semibold text-slate-900 sm:text-4xl">Log into your account</h1>
              <p className="text-sm text-slate-500 sm:text-base">
                Continue with a trusted provider to access your concierge dashboard and intake flow.
              </p>
            </div>

            <div className="space-y-4">
              <button
                type="button"
                className={`${buttonBase} border-slate-200 bg-white text-slate-900 hover:border-slate-300 hover:bg-slate-50`}
                onClick={() => void handleProvider("google")}
                disabled={busyProvider !== null}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                  G
                </span>
                Continue with Google
              </button>

              {appleEnabled && (
                <button
                  type="button"
                  className={`${buttonBase} border-transparent bg-slate-900 text-white hover:bg-black`}
                  onClick={() => void handleProvider("apple")}
                  disabled={busyProvider !== null}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white">
                    A
                  </span>
                  Continue with Apple
                </button>
              )}

              <button
                type="button"
                className={`${buttonBase} cursor-not-allowed border-slate-100 bg-slate-100 text-slate-400`}
                disabled
              >
                Continue with Email
              </button>

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600">
                  {error}
                </div>
              )}
            </div>

            <div className="text-xs text-slate-400">
              By continuing you agree to Verami&apos;s terms and privacy policy.
            </div>
          </section>

          <section className="relative overflow-hidden bg-slate-950 px-8 py-12 text-white sm:px-12">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_#1f2937,_#0f172a_55%,_#020617_100%)]" />
            <div className="absolute -left-20 top-10 h-48 w-48 rounded-full bg-indigo-500/30 blur-3xl" />
            <div className="absolute bottom-0 right-0 h-64 w-64 rounded-full bg-rose-400/20 blur-[120px]" />
            <div className="relative flex h-full flex-col justify-between gap-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-300">Members</p>
                <h2 className="text-2xl font-semibold leading-tight sm:text-3xl">
                  Make every introduction feel intentional.
                </h2>
                <p className="text-sm text-slate-300">
                  Verami pairs you with a concierge and a tailored journey. Sign in to pick up right where you left off.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-xs text-slate-200">
                Secure OAuth sessions. Your account details never leave the Verami platform.
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
