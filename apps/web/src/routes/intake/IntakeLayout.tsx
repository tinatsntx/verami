import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";

import { StepIndicator } from "../../components/StepIndicator";
import { SignedInBar } from "../../components/SignedInBar";
import { intakeSteps } from "../../config/intakeSteps";
import { useAuthSession } from "../../hooks/useAuthSession";
import { setLocalIntakeProgress } from "../../api/intakeStatus";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";

export function IntakeLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { session } = useAuthSession();
  const userId = session?.user?.id ?? null;
  const userEmail = session?.user?.email ?? null;
  const {
    setCurrentStep,
    currentStep,
    validationErrors,
    sessionErrorMessage,
    sessionReauthStatus,
    resendSessionLink,
  } = useIntakeWizard();
  const networkMessage = validationErrors.network;
  const alertMessages = [sessionErrorMessage, networkMessage && networkMessage !== sessionErrorMessage ? networkMessage : null].filter(
    (message): message is string => Boolean(message)
  );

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
    } else if (location.pathname.startsWith("/intake/rcfa") || location.pathname.startsWith("/intake/chemistry")) {
      // Post-submit flow runs through RCFA, then Chemistry, before membership.
      setCurrentStep("chemistry");
      if (userId || userEmail) {
        setLocalIntakeProgress({
          userId,
          email: userEmail,
          stepId: "chemistry",
          isComplete: true,
        });
      }
    } else if (location.pathname.startsWith("/intake/conversational")) {
      setCurrentStep(intakeSteps[0]?.id ?? "account");
    } else {
      navigate(intakeSteps[0].path, { replace: true });
    }
  }, [location.pathname, navigate, setCurrentStep, userEmail, userId]);

  return (
    <div className="min-h-screen bg-[var(--verami-color-neutral-light)]">
      <div className="mx-auto max-w-5xl px-6 py-10">
        <header className="mb-8 space-y-4">
          <div className="flex items-center gap-3">
            <img
              src="/media/verami/verami_logo_mark.svg"
              alt="Verami logo"
              className="h-10 w-10 rounded-[2px] bg-white p-2 shadow-sm"
            />
            <span className="text-sm font-semibold uppercase tracking-wide text-brand-600">Verami Concierge</span>
          </div>
          <h1 className="text-3xl font-bold text-neutral-900">Tell us what partnership looks like for you</h1>
          <p className="max-w-3xl text-neutral-700">
            This guided intake takes about 7 minutes. You can save at any time and pick up later. We only use this
            information to surface values-aligned matches and keep both sides safe.
          </p>
        </header>
        <div className="mb-4">
          <SignedInBar />
        </div>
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
        <StepIndicator steps={intakeSteps} currentStep={currentStep || intakeSteps[0].id} />
        <main className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
