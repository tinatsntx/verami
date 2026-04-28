import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { SESSION_STALL_TIMEOUT_MS } from "../../constants/sessionUi";
import { devSignIn, getProviders, signIn, type AuthProviders } from "../../lib/authClient";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { useAuthSession } from "../../hooks/useAuthSession";
import { fetchSession } from "../../api/session";
import { buildStaticMemberJourney, resolveMemberJourneyStepFromPath } from "../../lib/memberJourney";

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
  const [emailValue, setEmailValue] = useState("");
  const [emailStatus, setEmailStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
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
  const emailEnabled = useMemo(() => Boolean(providers?.email), [providers]);
  const emailCallbackUrl = useMemo(() => INTAKE_START_PATH, []);
  const loginStep = useMemo(() => resolveMemberJourneyStepFromPath(callbackUrl), [callbackUrl]);
  const sentFromQuery = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return params.get("sent") === "1";
  }, [location.search]);
  const isEmailFlow = emailEnabled && (emailStatus === "sent" || sentFromQuery);
  const redirectTarget = isEmailFlow ? INTAKE_START_PATH : callbackUrl;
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

      if (!intakeComplete && isDashboardPath(target)) {
        return INTAKE_START_PATH;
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
      const destination = await resolveRedirectTarget(redirectTarget, session.user ?? null);
      if (!active) {
        return;
      }
      navigate(destination, { replace: true });
    };
    void navigateToTarget();
    return () => {
      active = false;
    };
  }, [navigate, redirectTarget, session]);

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

  useEffect(() => {
    if (!emailEnabled) {
      return;
    }
    if (!sentFromQuery && emailStatus !== "sent") {
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 40;
    let timeoutId: number | null = null;

    const poll = async () => {
      attempts += 1;
      const next = await refreshSession();
      if (cancelled) {
        return;
      }
      if (next?.user) {
        const destination = await resolveRedirectTarget(redirectTarget, next.user);
        if (cancelled) {
          return;
        }
        navigate(destination, { replace: true });
        return;
      }
      if (attempts < maxAttempts) {
        timeoutId = window.setTimeout(poll, 3000);
      }
    };

    timeoutId = window.setTimeout(poll, 1500);

    return () => {
      cancelled = true;
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [emailEnabled, emailStatus, navigate, redirectTarget, refreshSession, sentFromQuery]);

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

  const handleEmailSignIn = async (event?: FormEvent) => {
    event?.preventDefault();
    setError(null);
    const trimmed = emailValue.trim();
    if (!trimmed || !/^\S+@\S+\.\S+$/.test(trimmed)) {
      setEmailStatus("error");
      setError("Enter a valid email to continue.");
      return;
    }
    try {
      setEmailStatus("sending");
      await signIn("email", emailCallbackUrl, { email: trimmed, redirect: false });
      setEmailStatus("sent");
    } catch (err) {
      console.error("Email sign in failed", err);
      setEmailStatus("error");
      setError("We could not send the link. Please try again.");
    }
  };

  const buttonBase =
    "flex w-full items-center justify-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";

  if (sessionLoading && !forceShowLogin) {
    if (sessionLoadingStalled) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-brand-50/30 to-slate-200 px-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-md">
            <h2 className="text-base font-semibold text-slate-900">Still checking your session</h2>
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
      <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-brand-50/30 to-slate-200 px-4">
        <div className="flex w-full max-w-sm items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-md">
          <span
            className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-semibold text-slate-800">Checking your session...</p>
            <p className="text-xs text-slate-500">Usually takes just a few seconds.</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--verami-color-neutral-light)]">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl items-stretch px-4 py-10 sm:px-8">
        <div className="grid w-full overflow-hidden rounded-3xl bg-white shadow-2xl lg:grid-cols-[1.1fr_0.9fr]">
          <section className="flex flex-col justify-between gap-10 bg-white p-8 sm:p-12">
            <div className="space-y-3">
              <span className="inline-flex items-center rounded-full border border-brand-200 bg-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-700">
                Verami
              </span>
              <h1 className="text-3xl font-semibold text-slate-900 sm:text-4xl">Log into your account</h1>
              <p className="text-sm text-slate-600 sm:text-base">
                Continue with a trusted provider to pick up at the right member step instead of guessing where Verami will send you next.
              </p>
            </div>

            <MemberJourneyCard model={loginJourney} compact />

            <div className="space-y-4">
              {sessionLoading && forceShowLogin && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  We&apos;re still checking your last session in the background. You can keep signing in now.
                </div>
              )}
              {googleEnabled && (
                <button
                  type="button"
                  className={`${buttonBase} border-brand-200 bg-white text-slate-900 hover:border-brand-300 hover:bg-brand-50/40`}
                  onClick={() => void handleProvider("google")}
                  disabled={busyProvider !== null}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">
                    G
                  </span>
                  Continue with Google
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

              {emailEnabled ? (
                <form className="space-y-3" onSubmit={handleEmailSignIn}>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Continue with Email
                  </label>
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <input
                      type="email"
                      autoComplete="email"
                      placeholder="you@verami.app"
                      className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-900 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
                      value={emailValue}
                      onChange={(event) => setEmailValue(event.target.value)}
                      disabled={emailStatus === "sending"}
                    />
                    <button
                      type="submit"
                      className={`${buttonBase} border-transparent bg-brand-600 text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60`}
                      disabled={emailStatus === "sending"}
                    >
                      {emailStatus === "sending" ? "Sending..." : "Send magic link"}
                    </button>
                  </div>
                  {(emailStatus === "sent" || sentFromQuery) && (
                    <p className="text-sm text-brand-600">
                      Check your inbox for the sign-in link. It expires in 15 minutes.
                    </p>
                  )}
                </form>
              ) : (
                <button
                  type="button"
                  className={`${buttonBase} cursor-not-allowed border-brand-100 bg-brand-50 text-brand-300`}
                  disabled
                >
                  Continue with Email
                </button>
              )}

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-600">
                  {error}
                </div>
              )}
            </div>

            <div className="text-xs text-slate-400">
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
          </section>

          <section className="relative overflow-hidden bg-brand-900 px-8 py-12 text-white sm:px-12">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_#4f46e5,_#1e1b4b_55%,_#0b1020_100%)]" />
            <div className="absolute -left-20 top-10 h-48 w-48 rounded-full bg-brand-500/30 blur-3xl" />
            <div className="absolute bottom-0 right-0 h-64 w-64 rounded-full bg-accent-500/20 blur-[120px]" />
            <div className="relative flex h-full flex-col justify-between gap-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-[0.3em] text-brand-200">Members</p>
                <h2 className="text-2xl font-semibold leading-tight text-white sm:text-3xl">
                  Make every introduction feel intentional.
                </h2>
                <p className="text-sm text-brand-100">
                  Verami pairs you with a concierge and a tailored journey. Sign in to pick up right where you left off.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/10 p-4 text-xs text-white/80">
                Secure OAuth sessions. Your account details never leave the Verami platform.
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
