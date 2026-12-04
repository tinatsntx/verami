import { useEffect, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";

import { setLocalIntakeProgress } from "../../api/intakeStatus";
import { SignedInBar } from "../../components/SignedInBar";
import { HomeScreenHelp } from "../../components/HomeScreenHelp";
import { StepIndicator, type Step } from "../../components/StepIndicator";
import { IntakeProgressCard } from "../../components/member/IntakeProgressCard";
import { getRcfaStatus } from "../../api/rcfa";
import { hasCompletedRcfa } from "../../lib/rcfaGate";
import { FEATURE_RCFA_ENABLED } from "../../config/featureFlags";
import { intakeSteps } from "../../config/intakeSteps";
import { useAuthSession } from "../../hooks/useAuthSession";
import { useSession } from "../../hooks/useSession";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import "../../styles/warm-spark.css";
import {
  buildIntakeProgressModel,
  type IntakeFlowStepId,
} from "../../lib/memberJourney";

const stepIntroductions: Record<string, { title: string; guidance: string }> = {
  account: { title: "Let’s start with you.", guidance: "First, confirm your contact details. Then we’ll get to what makes you, you. Use Save progress if you need a pause." },
  basics: { title: "A little more you.", guidance: "Start with the basics, in your own words. Use Save progress whenever you need a pause." },
  location: { title: "Make room for real life.", guidance: "Share where you are and when you’re usually free. Keep your answers as practical as you like." },
  preferences: { title: "What draws you in?", guidance: "Tell us about the values and interests you’d like to share. Optional questions stay optional." },
  dealbreakers: { title: "What matters most.", guidance: "Be clear about the boundaries that matter to you. Your stated preferences guide this step." },
  media: { title: "Put a face to your hello.", guidance: "Add your photos, then review the verification steps below. Each check explains what it’s used for." },
  review: { title: "Take one more look.", guidance: "Review your details and the consent choices before submitting. You can go back to make a change." },
  rcfa: { title: "A thoughtful check-in.", guidance: "Take one question at a time. Choose the answer that feels most like you; there’s no perfect answer." },
  chemistry: { title: "A little extra perspective.", guidance: "This step is optional. Review the choices and consent details, then decide whether to continue or skip." },
};

export function IntakeLayout() {
  const location = useLocation();
  const isFirstStep = /^\/intake\/account\/?$/.test(location.pathname);
  const introduction = stepIntroductions[location.pathname.replace(/^\/intake\//, "").replace(/\/$/, "")];
  const navigate = useNavigate();
  const { session } = useAuthSession();
  const { session: backendSession } = useSession();
  const intakeSubmitted = Boolean(backendSession?.user?.intakeComplete || backendSession?.intake?.status === "SUBMITTED");
  const reviewingSavedProfile = intakeSubmitted && !/^\/intake\/(rcfa|chemistry)\/?$/.test(location.pathname);
  const [rcfaCompleted, setRcfaCompleted] = useState<boolean | null>(null);
  const userId = session?.user?.id ?? null;
  const userEmail = session?.user?.email ?? null;
  const {
    setCurrentStep,
    currentStep,
    validationErrors,
    sessionErrorMessage,
    sessionReauthStatus,
    resendSessionLink,
    saveDraft,
    saving,
    loadingDraft,
    draftLoadFailed,
    loadDraft,
  } = useIntakeWizard();
  const [retryingDraftLoad, setRetryingDraftLoad] = useState(false);
  const retryDraftLoad = async () => {
    if (retryingDraftLoad) return;
    setRetryingDraftLoad(true);
    try {
      await loadDraft(userEmail ?? "");
    } finally {
      setRetryingDraftLoad(false);
    }
  };
  const changeStep = async (step: Step) => {
    if (saving || loadingDraft) return;
    if (!intakeSubmitted && await saveDraft({ currentStep: step.id }) === false) return;
    setCurrentStep(step.id);
    navigate(step.path);
  };
  const networkMessage = validationErrors.network;
  const alertMessages = [sessionErrorMessage, networkMessage && networkMessage !== sessionErrorMessage ? networkMessage : null].filter(
    (message): message is string => Boolean(message),
  );
  const intakeProgress = buildIntakeProgressModel((currentStep || intakeSteps[0].id) as IntakeFlowStepId, { intakeSubmitted, rcfaCompleted: rcfaCompleted === true });

  useEffect(() => {
    let active = true;
    setRcfaCompleted(null);
    if (intakeSubmitted && FEATURE_RCFA_ENABLED) {
      void getRcfaStatus().then((result) => {
        if (active) setRcfaCompleted(hasCompletedRcfa(result.latest));
      }).catch(() => { /* Keep completion unknown when the saved status is unavailable. */ });
    }
    return () => { active = false; };
  }, [intakeSubmitted, location.pathname, userId]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [location.pathname]);

  useEffect(() => {
    const step = intakeSteps.find((item) => location.pathname.startsWith(item.path));
    if (step) {
      setCurrentStep(step.id);
      if (userId || userEmail) {
        setLocalIntakeProgress({
          userId,
          email: userEmail,
          stepId: step.id,
        });
      }
    } else if (location.pathname.startsWith("/intake/conversational")) {
      setCurrentStep(intakeSteps[0]?.id ?? "account");
    } else {
      navigate(intakeSteps[0].path, { replace: true });
    }
  }, [location.pathname, navigate, setCurrentStep, userEmail, userId]);

  return (
    <div className={introduction ? `warm-spark spark-intake ${isFirstStep ? "spark-first-intake" : ""} min-h-screen` : "verami-canvas min-h-screen"}>
      <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6 sm:py-10">
        <header className="mb-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <img src="/media/verami/brand-2026-11/verami-wordmark.svg" alt="Verami" width={128} height={33} className="h-auto w-28 shrink-0" />
            </div>
            <Link to="/dashboard" className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700">Your account →</Link>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Your next chapter</p>
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-4xl">{reviewingSavedProfile ? "Your saved profile." : introduction?.title ?? "Let’s get to know you."}</h1>
          <p className="max-w-xl text-sm leading-relaxed text-slate-600">
            {reviewingSavedProfile ? "Review your answers, or see what comes next." : introduction?.guidance ?? "A little about you. A clearer picture of who fits. Your profile is saved as you go, so you can come back anytime."}
          </p>
        </header>
        {reviewingSavedProfile && (
          <section aria-label="Saved profile status" className="mb-5 space-y-3 rounded-2xl border border-brand-200 bg-brand-50 p-4">
            <p className="font-semibold text-slate-900">{backendSession?.nextStep === "FIX_CHANGES" ? "Your profile needs an update" : "Your profile is submitted"}</p>
            <p className="text-sm text-slate-700">Your saved answers are here. You do not need to start over.</p>
            {rcfaCompleted === true && <p className="text-sm text-slate-700">RCFA check-in completed. Chemistry is optional.</p>}
            <Link to={rcfaCompleted === false ? "/intake/rcfa" : "/dashboard"} className="flex min-h-12 items-center justify-center rounded-xl bg-brand-600 px-4 py-3 text-center font-semibold text-white">
              {rcfaCompleted === false ? "Continue my RCFA check-in" : "See my next step"}
            </Link>
            <Link to="/dashboard/verification" className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline">Check selfie review status</Link>
          </section>
        )}
        {draftLoadFailed && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <p>We couldn&apos;t load your saved answers, so saving is paused to protect them.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void retryDraftLoad()}
                className="inline-flex items-center justify-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={retryingDraftLoad}
              >
                {retryingDraftLoad ? "Trying again…" : "Try again"}
              </button>
            </div>
          </div>
        )}
        {alertMessages.length > 0 && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <div className="space-y-2">
              {alertMessages.map((message, index) => (
                <p key={index}>{message}</p>
              ))}
            </div>
            {(sessionErrorMessage || sessionReauthStatus !== "idle") && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void resendSessionLink()}
                  className="inline-flex items-center justify-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={sessionReauthStatus === "pending"}
                >
                  {sessionReauthStatus === "pending"
                    ? "Sending…"
                    : sessionReauthStatus === "sent"
                      ? "Send again"
                      : "Send verification email"}
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/intake/account")}
                  className="inline-flex items-center justify-center rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600"
                >
                  Update email
                </button>
                {sessionErrorMessage && (
                  <button
                    type="button"
                    onClick={() => navigate("/login")}
                    className="inline-flex items-center justify-center rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600"
                  >
                    Go to login
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        <StepIndicator steps={intakeSteps} currentStep={currentStep || intakeSteps[0].id} onStepChange={(step) => void changeStep(step)} />
        <main id="intake-form" tabIndex={-1} aria-label="Current profile step" className="verami-form scroll-mt-4 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_8px_32px_rgba(30,27,75,0.04)] sm:p-8">
          <Outlet />
        </main>
        <details className="mt-5 rounded-2xl border border-slate-200 bg-white/60 p-4">
          <summary className="cursor-pointer py-1 text-sm font-medium text-slate-600">Your progress & what comes next</summary>
          <div className="mt-4 space-y-4">
            <a href="#intake-form" className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">Back to the form</a>
            <IntakeProgressCard model={intakeProgress} onStepChange={(step) => void changeStep(step)} />
          </div>
        </details>
        <details className="mt-3 rounded-2xl border border-slate-200 bg-white/60 p-4">
          <summary className="cursor-pointer py-1 text-sm font-medium text-slate-600">Signed-in account</summary>
          <div className="mt-3"><SignedInBar beforeSignOut={intakeSubmitted ? undefined : saveDraft} /></div>
        </details>
        <div className="mt-3"><HomeScreenHelp /></div>
        <p className="px-2 py-5 text-xs leading-relaxed text-slate-500">
          RCFA Quick follows with 44 neutral, non-diagnostic items. We use your answers for matching, verification,
          and member support as described in our <Link to="/privacy" className="underline">Privacy Policy</Link>.
        </p>
      </div>
    </div>
  );
}
