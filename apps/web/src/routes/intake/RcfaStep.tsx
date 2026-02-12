import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  const seenItemsRef = useRef<Map<string, RcfaClientItem>>(new Map());
  const answerHistoryRef = useRef<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [currentItem, setCurrentItem] = useState<RcfaClientItem | null>(null);
  const [startedAt, setStartedAt] = useState<number>(Date.now());
  const [completed, setCompleted] = useState(false);
  const [recheckSuggested, setRecheckSuggested] = useState(false);
  const [recheckPromptHandled, setRecheckPromptHandled] = useState(false);
  const [reviewQueue, setReviewQueue] = useState<RcfaClientItem[]>([]);
  const [selectedValue, setSelectedValue] = useState<string | number | null>(null);
  const [answered, setAnswered] = useState(0);
  const [totalItems, setTotalItems] = useState(44);

  const loadSession = useCallback(async () => {
    if (!FEATURE_RCFA_ENABLED) {
      navigate("/concierge?autostart=1&override=1");
      return;
    }
    setLoading(true);
    try {
      const { session } = await startRcfa("QUICK");
      setSessionId(session.sessionId);
      setCurrentItem(session.item);
      setRecheckSuggested(session.recheckSuggested);
      setCompleted(session.completed);
      setAnswered(session.answered ?? 0);
      setTotalItems(session.totalItems ?? 44);
      setSelectedValue(null);
      setReviewQueue([]);
      setRecheckPromptHandled(false);
      setStartedAt(Date.now());
      setStartupError(null);
      setSubmitError(null);
      seenItemsRef.current.clear();
      answerHistoryRef.current = [];
    } catch {
      setStartupError("We could not start the RCFA step. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    if (!FEATURE_RCFA_ENABLED) {
      navigate("/concierge?autostart=1&override=1");
      return;
    }
    const run = async () => {
      try {
        await loadSession();
      } catch {
        // no-op: loadSession already sets page-level errors
      }
    };
    void run();
  }, [loadSession, navigate]);

  const options = useMemo(() => {
    const activeItem = reviewQueue[0] ?? currentItem;
    if (!activeItem) return [];
    if (activeItem.options?.length) return activeItem.options;
    if (activeItem.format === "likert5" || activeItem.format === "likert5_attention_check") {
      return LIKERT_LABELS;
    }
    if (activeItem.format === "forced_choice_pair") {
      const a = activeItem.optionA ?? "Option A";
      const b = activeItem.optionB ?? "Option B";
      return [a, b];
    }
    return [];
  }, [currentItem, reviewQueue]);

  const handleSubmit = async (answer: string | number | null = selectedValue) => {
    const activeItem = reviewQueue[0] ?? currentItem;
    if (!activeItem || !sessionId || answer == null || answer === "" || submitting) return;

    const responseTimeMs = Date.now() - startedAt;
    const responsePayload: Record<string, unknown> = {};

    if (answer === "NA") {
      responsePayload.notApplicable = true;
    } else if (activeItem.format === "forced_choice_pair" || activeItem.format === "scenario_sjt") {
      responsePayload.choice = String(answer).toUpperCase();
    } else if (isAllocationFormat(activeItem.format)) {
      responsePayload.aPoints = Number(answer ?? 0);
    } else {
      responsePayload.value = answer;
    }

    try {
      setSubmitting(true);
      setSubmitError(null);
      const reviewing = reviewQueue.length > 0;
      const { session } = await submitRcfa(sessionId, activeItem.id, responsePayload, responseTimeMs);
      if (!reviewing) {
        seenItemsRef.current.set(activeItem.id, activeItem);
        answerHistoryRef.current = [...answerHistoryRef.current, activeItem.id];
      }
      setCurrentItem(session.item);
      setCompleted(session.completed);
      setRecheckSuggested(session.recheckSuggested);
      setAnswered(session.answered ?? answered);
      setTotalItems(session.totalItems ?? totalItems);
      if (reviewing) {
        setReviewQueue((prev) => prev.slice(1));
      }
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
    return (
      <div className="space-y-3 rounded-lg border border-rose-200 bg-rose-50 p-6 text-rose-700">
        <p>{startupError}</p>
        <button
          type="button"
          onClick={() => void loadSession()}
          className="inline-flex items-center justify-center rounded-md border border-rose-300 bg-white px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-100"
        >
          Try again
        </button>
      </div>
    );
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

  const activeItem = reviewQueue[0] ?? currentItem;
  if (!activeItem) {
    return null;
  }

  const isReviewMode = reviewQueue.length > 0;
  const allocationValue = typeof selectedValue === "number" ? selectedValue : 5;
  const showNotApplicable = activeItem.allowNotApplicable && !isAllocationFormat(activeItem.format);
  const allocationLabelA = (activeItem.labels?.A ?? activeItem.optionA ?? "option A").trim();
  const allocationLabelB = (activeItem.labels?.B ?? activeItem.optionB ?? "option B").trim();
  const progressPercent = Math.min(100, Math.max(0, Math.round((answered / Math.max(totalItems, 1)) * 100)));
  const canOfferRecheck =
    recheckSuggested && !recheckPromptHandled && !isReviewMode && answerHistoryRef.current.length >= 2;

  return (
    <section className="space-y-6 rounded-lg border border-slate-200 bg-white p-6">
      <header className="space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">RCFA Quick check-in</h2>
        <p className="text-sm text-slate-600">
          You're answering {totalItems} one-at-a-time items to improve match accuracy. This is non-diagnostic, and
          you can skip anytime.
        </p>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
          {isReviewMode
            ? `Review item ${Math.max(1, 3 - reviewQueue.length)} of ${Math.min(2, answerHistoryRef.current.length)}`
            : `Question ${Math.min(answered + 1, totalItems)} of ${totalItems}`}
        </p>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-brand-500 transition-[width] duration-300 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </header>

      <div className="space-y-4">
        {submitError && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            <span>{submitError}</span>
            {selectedValue !== null && selectedValue !== "" && (
              <button
                type="button"
                onClick={() => void handleSubmit(selectedValue)}
                disabled={submitting}
                className="rounded-md border border-rose-300 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-70"
              >
                Retry
              </button>
            )}
          </div>
        )}
        {canOfferRecheck && (
          <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p>A couple of answers don't match earlier responses. Want to quickly revisit your last two answers?</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const queueIds: string[] = [];
                  for (let idx = answerHistoryRef.current.length - 1; idx >= 0 && queueIds.length < 2; idx -= 1) {
                    const id = answerHistoryRef.current[idx];
                    if (!queueIds.includes(id)) {
                      queueIds.push(id);
                    }
                  }
                  const queueItems = queueIds
                    .map((id) => seenItemsRef.current.get(id))
                    .filter((item): item is RcfaClientItem => Boolean(item));
                  if (queueItems.length) {
                    setReviewQueue(queueItems);
                    setSelectedValue(null);
                    setStartedAt(Date.now());
                  }
                  setRecheckPromptHandled(true);
                }}
                className="inline-flex items-center justify-center rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-amber-500"
              >
                Revisit answers
              </button>
              <button
                type="button"
                onClick={() => setRecheckPromptHandled(true)}
                className="inline-flex items-center justify-center rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Keep going
              </button>
            </div>
          </div>
        )}
        <p className="text-base font-medium text-slate-900">{activeItem.stem}</p>
        {isAllocationFormat(activeItem.format) ? (
          <div className="space-y-2">
            <label className="text-sm text-slate-600">Allocate 0-10 points to {allocationLabelA}</label>
            <input
              type="range"
              min={0}
              max={10}
              value={allocationValue}
              onChange={(event) => setSelectedValue(Number(event.target.value))}
              disabled={submitting}
              className="w-full"
            />
            <div className="text-sm text-slate-700">
              {allocationLabelA}: {allocationValue} points, {allocationLabelB}: {10 - allocationValue} points
            </div>
            <button
              type="button"
              onClick={() => void handleSubmit(allocationValue)}
              disabled={submitting}
              className="inline-flex items-center justify-center rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {submitting ? "Saving..." : "Continue"}
            </button>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((option, index) => {
              const value = getOptionValue(activeItem, option, index);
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
        saveLabel={isReviewMode ? "Finish review later" : "Skip for now"}
        disableBack={submitting}
      />
    </section>
  );
}
