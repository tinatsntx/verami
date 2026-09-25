import { useEffect } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";

import { setLocalIntakeProgress } from "../../api/intakeStatus";
import { SignedInBar } from "../../components/SignedInBar";
import { HomeScreenHelp } from "../../components/HomeScreenHelp";
import { StepIndicator, type Step } from "../../components/StepIndicator";
import { IntakeProgressCard } from "../../components/member/IntakeProgressCard";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { intakeSteps } from "../../config/intakeSteps";
import { useAuthSession } from "../../hooks/useAuthSession";
import { useSession } from "../../hooks/useSession";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import "../../styles/warm-spark.css";
import {
  buildIntakeProgressModel,
  buildStaticMemberJourney,
  resolveMemberJourneyStepFromPath,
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
  } = useIntakeWizard();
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
  const resolvedMemberStep = resolveMemberJourneyStepFromPath(location.pathname);
  const intakeJourney = buildStaticMemberJourney({
    title: "Member journey",
    summary:
      "Join, build your profile, verify trust basics, use guided follow-up, review curated matches, and keep safety tools visible at every step.",
    currentStepId: resolvedMemberStep,
    // Visiting a profile page does not establish that trust checks have passed.
    completedStepIds: ["join"],
    attentionStepIds: [resolvedMemberStep],
    stepHrefs: { [resolvedMemberStep]: "#intake-form" },
    nextAction: {
      label: "Continue filling out your profile",
      detail: "Return to the form above, complete the current step, then use its continue button. You can also pause and come back later.",
      href: "#intake-form",
    },
    customSummaries: {
      verify: "Contact and selfie checks reduce trust blockers before messaging opens.",
      profile: "Finish the core intake so curated matches and concierge follow-up feel grounded in your real preferences.",
      matches: "Match fit stays human-readable and directional, not a deterministic score.",
      plans: "Membership and Date Stakes only matter after profile and trust basics are in place.",
    },
  });
  const intakeProgress = buildIntakeProgressModel((currentStep || intakeSteps[0].id) as IntakeFlowStepId);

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
            <img
              src="/media/verami/verami_logo_mark.svg"
              alt="Verami logo"
              className="h-9 w-9"
            />
            <span className="text-lg font-semibold tracking-tight text-brand-900">verami</span>
            </div>
            <Link to="/dashboard" className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700">Your account →</Link>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-600">Your next chapter</p>
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-4xl">{introduction?.title ?? "Let’s get to know you."}</h1>
          <p className="max-w-xl text-sm leading-relaxed text-slate-600">
            {introduction?.guidance ?? "A little about you. A clearer picture of who fits. Your profile is saved as you go, so you can come back anytime."}
          </p>
        </header>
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
                      : "Send a new sign-in link"}
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/intake/account")}
                  className="inline-flex items-center justify-center rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 transition hover:border-indigo-400 hover:text-indigo-600"
                >
                  Update email
                </button>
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
            <MemberJourneyCard model={intakeJourney} compact />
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
