import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";

import { StepIndicator, type Step } from "../../components/StepIndicator";
import { IntakeWizardProvider, useIntakeWizard } from "../../hooks/useIntakeWizard";

export const INTAKE_STEPS: Step[] = [
  { id: "account", title: "Account", description: "Verify email & contact", path: "/intake/account" },
  { id: "basics", title: "Basics", description: "Name, intent, pronouns", path: "/intake/basics" },
  { id: "location", title: "Location", description: "City & availability", path: "/intake/location" },
  { id: "preferences", title: "Preferences", description: "Values & interests", path: "/intake/preferences" },
  { id: "dealbreakers", title: "Deal-breakers", description: "Lifestyle & safety", path: "/intake/dealbreakers" },
  { id: "media", title: "Media", description: "Photos & identity", path: "/intake/media" },
  { id: "review", title: "Review & Consent", description: "Confirm & submit", path: "/intake/review" },
];

function IntakeLayoutInner() {
  const location = useLocation();
  const navigate = useNavigate();
  const { setCurrentStep, currentStep, validationErrors } = useIntakeWizard();

  useEffect(() => {
    const step = INTAKE_STEPS.find((item) => location.pathname.startsWith(item.path));
    if (step) {
      setCurrentStep(step.id);
    } else {
      navigate(INTAKE_STEPS[0].path, { replace: true });
    }
  }, [location.pathname, navigate, setCurrentStep]);

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-5xl px-6 py-10">
        <header className="mb-8 space-y-2">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Duet Concierge</p>
          <h1 className="text-3xl font-bold text-slate-900">Tell us what partnership looks like for you</h1>
          <p className="max-w-3xl text-slate-600">
            This guided intake takes about 7 minutes. You can save at any time and pick up later. We only use this
            information to surface values-aligned matches and keep both sides safe.
          </p>
        </header>
        {validationErrors.network && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {validationErrors.network}
          </div>
        )}
        <StepIndicator steps={INTAKE_STEPS} currentStep={currentStep || INTAKE_STEPS[0].id} />
        <main className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function IntakeLayout() {
  return (
    <IntakeWizardProvider>
      <IntakeLayoutInner />
    </IntakeWizardProvider>
  );
}