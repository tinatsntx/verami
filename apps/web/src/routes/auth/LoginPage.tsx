import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { SESSION_STALL_TIMEOUT_MS } from "../../constants/sessionUi";
import { devSignIn, getProviders, signIn, type AuthProviders } from "../../lib/authClient";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { ConnectionArtwork } from "../../components/ConnectionArtwork";
import { HomeScreenHelp } from "../../components/HomeScreenHelp";
import { useAuthSession } from "../../hooks/useAuthSession";
import { fetchSession } from "../../api/session";
import { intakeSteps } from "../../config/intakeSteps";
import { buildStaticMemberJourney, resolveMemberJourneyStepFromPath } from "../../lib/memberJourney";
import "../../styles/warm-spark.css";

const INTAKE_START_PATH = "/intake/account";
const DASHBOARD_PATH = "/dashboard";
const DEV_AUTH_ENABLED = import.meta.env.VITE_DEV_AUTH_ENABLED === "true";
const DEV_AUTH_EMAIL = import.meta.env.VITE_DEV_AUTH_EMAIL ?? "browser-audit@example.com";

const isDashboardPath = (value: string): boolean => {
  if (value === DASHBOARD_PATH) {
    return true;
  }
  return value.startsWith(`${DASHBOARD_PATH}/`);
};

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { session, loading: sessionLoading, refreshSession } = useAuthSession();
  const [forceShowLogin, setForceShowLogin] = useState(false);
  const [sessionLoadingStalled, setSessionLoadingStalled] = useState(false);
  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const callbackUrl = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const raw = params.get("callbackUrl");
    if (!raw) {
      return INTAKE_START_PATH;
    }
    return raw.startsWith("/") ? raw : INTAKE_START_PATH;
  }, [location.search]);
  const googleEnabled = useMemo(() => Boolean(providers?.google), [providers]);
  const appleEnabled = useMemo(() => Boolean(providers?.apple), [providers]);
  const loginStep = useMemo(() => resolveMemberJourneyStepFromPath(callbackUrl), [callbackUrl]);
  const loginJourney = useMemo(() => {
    const completedStepIds: Array<"join"> = loginStep === "join" ? [] : ["join"];

    return buildStaticMemberJourney({
      title: "What happens after sign-in",
      summary:
        "Verami checks whether you should land in verification, profile setup, curated matches, planning, or safety tools instead of forcing you back to the start.",
      currentStepId: loginStep,
      completedStepIds,
      nextAction: null,
      customSummaries: {
        join: "Existing members keep their access and previous progress when they log back in.",
        verify: "If trust checks are still missing, we route you there before chat blockers surprise you.",
        profile: "If your profile still needs work, we send you back into setup instead of dropping you in the dashboard cold.",
        matches: "If your profile is ready, you land where curated intros and conversations already live.",
        plans: "Warm conversations can move into Date Stakes and planning without another disconnected handoff.",
        safety: "Privacy, reporting, and support tools stay accessible after login without leaving the member flow.",
      },
    });
  }, [loginStep]);

  const resolveRedirectTarget = async (
    target: string,
    user: { id?: string; email?: string | null } | null | undefined,
  ): Promise<string> => {
    if (!user) {
      return target;
    }
    try {
      const backendSession = await fetchSession();
      const intakeComplete = Boolean(backendSession?.user?.intakeComplete || backendSession?.intake?.status === "SUBMITTED");

      if (!intakeComplete && (isDashboardPath(target) || target === INTAKE_START_PATH)) {
        return intakeSteps.find((step) => step.id === backendSession?.intake?.currentStep)?.path ?? INTAKE_START_PATH;
      }

      if (intakeComplete && target.startsWith("/intake")) {
        return DASHBOARD_PATH;
      }

      return target;
    } catch {
      if (isDashboardPath(target)) {
        return INTAKE_START_PATH;
      }
      return target;
    }
  };

  useEffect(() => {
    if (!session?.user) {
      return;
    }
    let active = true;
    const navigateToTarget = async () => {
      const destination = await resolveRedirectTarget(callbackUrl, session.user ?? null);
      if (!active) {
        return;
      }
      navigate(destination, { replace: true });
    };
    void navigateToTarget();
    return () => {
      active = false;
    };
  }, [callbackUrl, navigate, session]);

  useEffect(() => {
    if (!sessionLoading) {
      setSessionLoadingStalled(false);
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setSessionLoadingStalled(true);
    }, SESSION_STALL_TIMEOUT_MS);
    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [sessionLoading]);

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

  const handleProvider = async (providerId: string) => {
    setError(null);
    setBusyProvider(providerId);
    try {
      await signIn(providerId, callbackUrl);
    } catch (err) {
      console.error("Sign in failed", err);
      setError("We could not start sign in. Please try again.");
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDevSignIn = async () => {
    setError(null);
    setBusyProvider("dev");
    try {
      const devSession = await devSignIn(DEV_AUTH_EMAIL);
      await refreshSession();
      const destination = await resolveRedirectTarget(callbackUrl, devSession.user);
      navigate(destination, { replace: true });
    } catch (err) {
      console.error("Dev sign in failed", err);
      setError("We could not start the local test sign in. Check the dev auth server settings.");
    } finally {
      setBusyProvider(null);
    }
  };

  const buttonBase =
    "flex w-full items-center justify-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";

  if (sessionLoading && !forceShowLogin) {
    if (sessionLoadingStalled) {
      return (
        <main className="warm-spark spark-session flex min-h-screen items-center justify-center px-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-md">
            <h1 className="text-base font-semibold text-slate-900">Still checking your session</h1>
            <p className="text-sm text-slate-600">
              This is taking longer than expected. You can retry, or continue to sign in.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void refreshSession()}
                className="inline-flex items-center justify-center rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-500"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => setForceShowLogin(true)}
                className="inline-flex items-center justify-center rounded-md border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                Continue anyway
              </button>
            </div>
          </div>
        </main>
      );
    }
    return (
      <main className="warm-spark spark-session flex min-h-screen items-center justify-center px-4">
        <div role="status" className="flex w-full max-w-sm items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-md">
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-semibold text-slate-800">Checking your session...</p>
            <p className="text-xs text-slate-500">Please wait while we check your sign-in.</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="warm-spark spark-login-page min-h-screen">
      <div className="spark-login-shell mx-auto flex min-h-screen w-full max-w-5xl items-center px-4 py-5 sm:px-8 sm:py-12">
        <div className="spark-login-grid grid w-full lg:grid-cols-[1.1fr_0.9fr]">
          <section className="spark-login-form flex flex-col justify-center gap-6 bg-white p-6 sm:p-10">
            <div className="space-y-3">
              <Link to="/launch-gate" aria-label="Verami home" className="mb-6 inline-flex min-h-11 items-center gap-2"><img src="/media/verami/verami_logo_mark.svg" alt="" className="h-9 w-9" /><span className="text-xl font-semibold tracking-tight text-brand-900">verami</span></Link>
              <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">Good to have you here.</h1>
              <p className="text-sm text-slate-600 sm:text-base">
                Create your account or log in to continue your next chapter.
              </p>
            </div>

            <div className="space-y-4">
              {sessionLoading && forceShowLogin && (
                <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  We&apos;re still checking your last session in the background. You can keep signing in now.
                </div>
              )}
              {providers === null && <p role="status" className="text-slate-600">Loading sign-in options…</p>}
              <p role="status" className="sr-only">{busyProvider ? "Starting sign-in…" : ""}</p>
              {googleEnabled && (
                <button
                  type="button"
                  className={`${buttonBase} border-brand-200 bg-white text-slate-900 hover:border-brand-300 hover:bg-brand-50/40`}
                  onClick={() => void handleProvider("google")}
                  disabled={busyProvider !== null}
                >
                  <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                    G
                  </span>
                  Continue with Google
                </button>
              )}

              {appleEnabled && (
                <button
                  type="button"
                  className={`${buttonBase} border-transparent bg-slate-900 text-white hover:bg-black`}
                  onClick={() => void handleProvider("apple")}
                  disabled={busyProvider !== null}
                >
                  <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white">
                    A
                  </span>
                  Continue with Apple
                </button>
              )}

              {DEV_AUTH_ENABLED && (
                <button
                  type="button"
                  data-testid="dev-auth-login"
                  className={`${buttonBase} border-emerald-200 bg-emerald-50 text-emerald-900 hover:border-emerald-300 hover:bg-emerald-100`}
                  onClick={() => void handleDevSignIn()}
                  disabled={busyProvider !== null}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-700">
                    D
                  </span>
                  Continue with local dev account
                </button>
              )}

              {providers && !googleEnabled && !appleEnabled && !DEV_AUTH_ENABLED && (
                <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  Sign in is temporarily unavailable. Please try again shortly.
                </div>
              )}

              {error && (
                <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600">
                  {error}
                </div>
              )}
            </div>

            <div className="spark-login-legal text-xs leading-relaxed text-slate-500">
              By continuing you agree to Verami&apos;s{" "}
              <Link className="text-brand-600 hover:underline" to="/terms">
                terms
              </Link>{" "}
              and{" "}
              <Link className="text-brand-600 hover:underline" to="/privacy">
                privacy policy
              </Link>
              .
            </div>
            <HomeScreenHelp />
            <details className="border-t border-slate-200 pt-3">
              <summary className="cursor-pointer py-2 text-sm font-medium text-slate-600">What happens after sign-in?</summary>
              <div className="mt-3"><MemberJourneyCard model={loginJourney} compact /></div>
            </details>
          </section>

          <section className="spark-login-note relative px-6 py-8 sm:px-10 lg:py-12">
            <div className="relative flex h-full flex-col justify-between gap-6">
              <div className="space-y-3">
                <ConnectionArtwork className="spark-login-artwork mx-auto hidden w-full max-w-64 lg:block" />
                <p className="spark-eyebrow">Serious dating, with a concierge.</p>
                <h2>
                  A little spark.<br />Something real.
                </h2>
                <p className="spark-note-copy">
                  A thoughtful introduction. An easy place to start. A little room for possibility.
                </p>
              </div>
              <div className="spark-provider-note">
                Your sign-in provider may share account details as described in our Privacy Policy.
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
