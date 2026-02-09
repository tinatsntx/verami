import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { startRcfa, submitRcfa, skipRcfa, type RcfaClientItem } from "../../api/rcfa";
import { WizardNavigation } from "../../components/WizardNavigation";
import { FEATURE_RCFA_ENABLED } from "../../config/featureFlags";

const LIKERT_LABELS = ["Strongly disagree", "Disagree", "Neutral", "Agree", "Strongly agree"];
const CHOICE_LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function isAllocationFormat(format: string): boolean {
  return format === "allocation_10" || format === "microtask_allocation_10";
}

function getOptionValue(item: RcfaClientItem, option: string, index: number): string | number {
  if (item.format === "forced_choice_pair") {
    return index === 0 ? "A" : "B";
  }
  if (item.format === "scenario_sjt") {
    return CHOICE_LABELS[index] ?? option;
  }
  if (item.format === "likert5" || item.format === "likert5_attention_check") {
    return index + 1;
  }
  return option;
}

export function RcfaStep() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [currentItem, setCurrentItem] = useState<RcfaClientItem | null>(null);
  const [startedAt, setStartedAt] = useState<number>(Date.now());
  const [completed, setCompleted] = useState(false);
  const [recheckSuggested, setRecheckSuggested] = useState(false);
  const [selectedValue, setSelectedValue] = useState<string | number | null>(null);
  const [answered, setAnswered] = useState(0);
  const [totalItems, setTotalItems] = useState(44);

  useEffect(() => {
    if (!FEATURE_RCFA_ENABLED) {
      navigate("/concierge?autostart=1&override=1");
      return;
    }
    const run = async () => {
      try {
        const { session } = await startRcfa("QUICK");
        setSessionId(session.sessionId);
        setCurrentItem(session.item);
        setRecheckSuggested(session.recheckSuggested);
        setCompleted(session.completed);
        setAnswered(session.answered ?? 0);
        setTotalItems(session.totalItems ?? 44);
        setStartedAt(Date.now());
        setStartupError(null);
      } catch {
        setStartupError("We could not start the RCFA step. Please try again.");
      } finally {
        setLoading(false);
      }
    };
    void run();
  }, [navigate]);

  const options = useMemo(() => {
    if (!currentItem) return [];
    if (currentItem.options?.length) return currentItem.options;
    if (currentItem.format === "likert5" || currentItem.format === "likert5_attention_check") {
      return LIKERT_LABELS;
    }
    if (currentItem.format === "forced_choice_pair") {
      const a = currentItem.optionA ?? "Option A";
      const b = currentItem.optionB ?? "Option B";
      return [a, b];
    }
    return [];
  }, [currentItem]);

  const handleSubmit = async (answer: string | number | null = selectedValue) => {
    if (!currentItem || !sessionId || answer == null || answer === "" || submitting) return;

    const responseTimeMs = Date.now() - startedAt;
    const responsePayload: Record<string, unknown> = {};

    if (answer === "NA") {
      responsePayload.notApplicable = true;
    } else if (currentItem.format === "forced_choice_pair" || currentItem.format === "scenario_sjt") {
      responsePayload.choice = String(answer).toUpperCase();
    } else if (isAllocationFormat(currentItem.format)) {
      responsePayload.aPoints = Number(answer ?? 0);
    } else {
      responsePayload.value = answer;
    }

    try {
      setSubmitting(true);
      setSubmitError(null);
      const { session } = await submitRcfa(sessionId, currentItem.id, responsePayload, responseTimeMs);
      setCurrentItem(session.item);
      setCompleted(session.completed);
      setRecheckSuggested(session.recheckSuggested);
      setAnswered(session.answered ?? answered);
      setTotalItems(session.totalItems ?? totalItems);
      setSelectedValue(null);
      setStartedAt(Date.now());
    } catch {
      setSubmitError("We could not save that response. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    await skipRcfa();
    navigate("/concierge?autostart=1&override=1");
  };

  if (!FEATURE_RCFA_ENABLED) return null;

  if (loading && !currentItem && !completed) {
    return <div className="rounded-lg border border-slate-200 bg-white p-6">Loading assessment...</div>;
  }

  if (startupError) {
    return <div className="rounded-lg border border-rose-200 bg-rose-50 p-6 text-rose-700">{startupError}</div>;
  }

  if (completed) {
    return (
      <div className="space-y-4 rounded-lg border border-emerald-200 bg-emerald-50 p-6 text-emerald-800">
        <h2 className="text-lg font-semibold">Thanks - you're done.</h2>
        <p>Your answers help improve matching quality. We never treat this as a diagnosis.</p>
        {recheckSuggested && (
          <p className="text-sm text-emerald-700">
            A couple answers didn't match earlier responses. You can retake later to improve accuracy.
          </p>
        )}
        <button
          type="button"
          onClick={() => navigate("/concierge?autostart=1&override=1")}
          className="inline-flex items-center justify-center rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
        >
          Continue to concierge
        </button>
      </div>
    );
  }

  if (!currentItem) {
    return null;
  }

  const allocationValue = typeof selectedValue === "number" ? selectedValue : 5;
  const showNotApplicable = currentItem.allowNotApplicable && !isAllocationFormat(currentItem.format);
  const allocationLabelA = (currentItem.labels?.A ?? currentItem.optionA ?? "option A").trim();
  const allocationLabelB = (currentItem.labels?.B ?? currentItem.optionB ?? "option B").trim();

  return (
    <section className="space-y-6 rounded-lg border border-slate-200 bg-white p-6">
      <header className="space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">RCFA Quick check-in</h2>
        <p className="text-sm text-slate-600">
          You're answering {totalItems} one-at-a-time items to improve match accuracy. This is non-diagnostic, and
          you can skip anytime.
        </p>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Question {Math.min(answered + 1, totalItems)} of {totalItems}
        </p>
      </header>

      <div className="space-y-4">
        {submitError && <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{submitError}</div>}
        <p className="text-base font-medium text-slate-900">{currentItem.stem}</p>
        {isAllocationFormat(currentItem.format) ? (
          <div className="space-y-2">
            <label className="text-sm text-slate-600">Allocate 0-10 points to {allocationLabelA}</label>
            <input
              type="range"
              min={0}
              max={10}
              value={allocationValue}
              onChange={(event) => setSelectedValue(Number(event.target.value))}
              onMouseUp={(event) => {
                const value = Number(event.currentTarget.value);
                setSelectedValue(value);
                void handleSubmit(value);
              }}
              onTouchEnd={(event) => {
                const value = Number(event.currentTarget.value);
                setSelectedValue(value);
                void handleSubmit(value);
              }}
              onKeyUp={(event) => {
                const value = Number(event.currentTarget.value);
                setSelectedValue(value);
                void handleSubmit(value);
              }}
              disabled={submitting}
              className="w-full"
            />
            <div className="text-sm text-slate-700">
              {allocationLabelA}: {allocationValue} points, {allocationLabelB}: {10 - allocationValue} points
            </div>
            <p className="text-xs text-slate-500">Release the slider to submit and continue.</p>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((option, index) => {
              const value = getOptionValue(currentItem, option, index);
              return (
                <button
                  type="button"
                  key={`${index}:${option}`}
                  onClick={() => {
                    setSelectedValue(value);
                    void handleSubmit(value);
                  }}
                  disabled={submitting}
                  className={`rounded-md border px-3 py-2 text-left text-sm shadow-sm ${
                    selectedValue === value ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200"
                  } ${submitting ? "cursor-not-allowed opacity-60" : ""}`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        )}

        {showNotApplicable && (
          <button
            type="button"
            onClick={() => {
              setSelectedValue("NA");
              void handleSubmit("NA");
            }}
            disabled={submitting}
            className={`text-sm font-medium ${selectedValue === "NA" ? "text-brand-600" : "text-slate-500"}`}
          >
            Not applicable
          </button>
        )}
      </div>

      <WizardNavigation
        onBack={() => navigate("/intake/review")}
        backLabel="Back to Review"
        onSave={handleSkip}
        saveLabel="Skip for now"
        disableBack={submitting}
      />
    </section>
  );
}
