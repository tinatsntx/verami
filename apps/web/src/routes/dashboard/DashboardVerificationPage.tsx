import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  createFaceCheckAttempt,
  fetchIdentityStatus,
  submitFaceCheckAttempt,
  uploadFaceCheckStep,
  type IdentityStatusResponse,
} from "../../api/identity";
import { fetchDashboardSummary, type DashboardSummary } from "../../api/dashboard";
import { MemberJourneyCard } from "../../components/member/MemberJourneyCard";
import { buildDashboardMemberJourney } from "../../lib/memberJourney";
import {
  faceCheckResolvedForAttempt,
  mergeIdentityStatusForActiveFaceCheck,
  withPendingFaceCheckAttempt,
} from "../../utils/faceCheckState";

type FaceCheckStep = "front" | "left" | "right" | "look_up" | "look_down" | "smile";

type FaceCheckSessionStep = {
  step: FaceCheckStep;
  nonce: string;
  instruction: string;
};

type FaceCheckSession = {
  attemptId: string;
  expiresAt: string;
  steps: FaceCheckSessionStep[];
  completedSteps: FaceCheckStep[];
};

function toLabel(value: string): string {
  return value.replace(/_/g, " ");
}

function getStepTitle(step: FaceCheckStep): string {
  switch (step) {
    case "front":
      return "Front";
    case "left":
      return "Turn left";
    case "right":
      return "Turn right";
    case "look_up":
      return "Look up";
    case "look_down":
      return "Look down";
    case "smile":
      return "Smile";
    default:
      return "Capture";
  }
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  stream.getTracks().forEach((track) => track.stop());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export function DashboardVerificationPage() {
  const [status, setStatus] = useState<IdentityStatusResponse | null>(null);
  const [dashboardSummary, setDashboardSummary] = useState<DashboardSummary | null>(null);
  const [dashboardPhoneVerified, setDashboardPhoneVerified] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [faceCheckNotice, setFaceCheckNotice] = useState<string | null>(null);
  const [faceCheckError, setFaceCheckError] = useState<string | null>(null);
  const [faceCheckSession, setFaceCheckSession] = useState<FaceCheckSession | null>(null);
  const [submittingFaceCheck, setSubmittingFaceCheck] = useState(false);
  const [capturingStep, setCapturingStep] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [devFilesByStep, setDevFilesByStep] = useState<Partial<Record<FaceCheckStep, File>>>({});
  const [devSubmitting, setDevSubmitting] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef<IdentityStatusResponse | null>(null);
  const statusRequestIdRef = useRef(0);
  const activeFaceCheckAttemptIdRef = useRef<string | null>(null);

  const commitStatus = useCallback((next: IdentityStatusResponse | null) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const applyFetchedStatus = useCallback(
    (next: IdentityStatusResponse, requestId?: number): IdentityStatusResponse | null => {
      if (typeof requestId === "number" && requestId !== statusRequestIdRef.current) {
        return null;
      }
      const merged = mergeIdentityStatusForActiveFaceCheck(statusRef.current, next, activeFaceCheckAttemptIdRef.current);
      commitStatus(merged);
      if (faceCheckResolvedForAttempt(merged.faceCheck, activeFaceCheckAttemptIdRef.current)) {
        activeFaceCheckAttemptIdRef.current = null;
      }
      return merged;
    },
    [commitStatus],
  );

  const markFaceCheckPending = useCallback(
    (attemptId: string) => {
      activeFaceCheckAttemptIdRef.current = attemptId;
      const next = withPendingFaceCheckAttempt(statusRef.current, attemptId);
      if (next) {
        commitStatus(next);
      }
    },
    [commitStatus],
  );

  useEffect(() => {
    let active = true;
    const requestId = statusRequestIdRef.current + 1;
    statusRequestIdRef.current = requestId;
    setLoading(true);
    setError(null);
    void Promise.allSettled([fetchIdentityStatus("me"), fetchDashboardSummary()])
      .then(([identityResult, dashboardResult]) => {
        if (!active || requestId !== statusRequestIdRef.current) {
          return;
        }
        if (identityResult.status === "fulfilled") {
          applyFetchedStatus(identityResult.value, requestId);
        } else {
          console.error("verification status fetch failed", identityResult.reason);
          commitStatus(null);
        }

        if (dashboardResult.status === "fulfilled") {
          setDashboardSummary(dashboardResult.value);
          setDashboardPhoneVerified(Boolean(dashboardResult.value.verification.phoneVerified));
        } else {
          console.error("dashboard summary fetch failed", dashboardResult.reason);
          setDashboardSummary(null);
          setDashboardPhoneVerified(null);
        }

        if (identityResult.status === "rejected" && dashboardResult.status === "rejected") {
          setError("We couldn’t load verification status.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [applyFetchedStatus, commitStatus]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    void video.play();
  }, [stream]);

  useEffect(() => {
    return () => {
      stopMediaStream(stream);
    };
  }, [stream]);

  const allowDevFilePicker =
    import.meta.env.DEV && String(import.meta.env.VITE_ALLOW_FILE_PICKER_DEV ?? "").trim() === "1";

  const phoneVerified = status?.phoneVerified ?? dashboardPhoneVerified ?? false;
  const baselineSelfieRequired = status?.selfieReview?.requiredForIntake ?? true;
  const faceCheckState = status?.faceCheck;
  const faceCheckEnabled = Boolean(faceCheckState?.enabled);
  const faceCheckRequired = faceCheckState?.mode === "required_for_matching" || faceCheckState?.mode === "required_for_messaging";
  const faceCheckStatus = faceCheckState?.status ?? "not_started";
  const faceCheckCompletedCount = faceCheckSession?.completedSteps.length ?? 0;
  const faceCheckTotalCount = faceCheckSession?.steps.length ?? 0;
  const currentStep = useMemo(() => {
    if (!faceCheckSession) return null;
    return faceCheckSession.steps.find((entry) => !faceCheckSession.completedSteps.includes(entry.step)) ?? null;
  }, [faceCheckSession]);
  const verificationChecklist = useMemo(
    () => [
      {
        key: "phone",
        label: "Phone verification",
        complete: phoneVerified,
        detail: phoneVerified ? "Ready" : "Required before trust-gated features unlock.",
        path: "/intake/account",
      },
      {
        key: "selfie",
        label: "Selfie review",
        complete: !baselineSelfieRequired || status?.selfieStatus === "approved",
        detail:
          !baselineSelfieRequired
            ? "Not required before intake completion in the current trust mode."
            : status?.selfieStatus === "approved"
            ? "Approved"
            : status?.selfieStatus === "pending" ||
                status?.selfieStatus === "uploading" ||
                status?.selfieStatus === "needs_manual_review"
              ? "Review in progress. Save and return when it is ready."
              : status?.selfieStatus === "rejected"
                ? "Please take a fresh selfie in good lighting."
                : "Required before intake can be completed.",
        path: "/intake/media",
      },
      {
        key: "facecheck",
        label: faceCheckRequired ? "Live selfie check" : "Optional live selfie re-check",
        complete: !faceCheckEnabled || faceCheckStatus === "passed" || !faceCheckRequired,
        detail:
          !faceCheckEnabled
            ? "Not required in this environment"
          : faceCheckStatus === "passed"
              ? "Passed"
              : faceCheckRequired
                ? faceCheckState?.mode === "required_for_matching"
                  ? "Required before matching features unlock."
                  : "Required before messaging features unlock."
                : "Available if we need a stronger trust signal later.",
        path: "/dashboard/verification#face-check",
      },
    ],
    [
      baselineSelfieRequired,
      faceCheckEnabled,
      faceCheckRequired,
      faceCheckState?.mode,
      faceCheckStatus,
      phoneVerified,
      status?.selfieStatus,
    ],
  );
  const nextVerificationStep = useMemo(
    () => verificationChecklist.find((item) => !item.complete) ?? null,
    [verificationChecklist],
  );
  const nextStepMessage = useMemo(() => {
    if (!nextVerificationStep) {
      return "Your trust basics are in place. You can move back into matches and messages with fewer blockers.";
    }
    return `Next best move: ${nextVerificationStep.label}. ${nextVerificationStep.detail}`;
  }, [nextVerificationStep]);
  const nextVerificationPath = nextVerificationStep?.path ?? "/dashboard";
  const dashboardJourney = useMemo(
    () =>
      dashboardSummary ? <MemberJourneyCard model={buildDashboardMemberJourney(dashboardSummary, "verify")} /> : null,
    [dashboardSummary],
  );

  const refreshStatus = async () => {
    const requestId = statusRequestIdRef.current + 1;
    statusRequestIdRef.current = requestId;
    try {
      const next = await fetchIdentityStatus("me");
      return applyFetchedStatus(next, requestId);
    } catch (refreshError) {
      console.error("verification refresh failed", refreshError);
      return null;
    }
  };

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access is not supported on this device.");
      return;
    }
    try {
      setCameraError(null);
      const media = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      setStream(media);
    } catch (cameraStartError) {
      console.warn("camera start failed", cameraStartError);
      setCameraError("We couldn’t access your camera. Please allow camera access and try again.");
    }
  };

  const beginFaceCheckSession = async () => {
    setFaceCheckError(null);
    setFaceCheckNotice(null);
    setDevFilesByStep({});
    try {
      const response = await createFaceCheckAttempt();
      const steps = response.steps.map((entry) => ({
        step: entry.step,
        nonce: entry.nonce,
        instruction: entry.instruction,
      }));
      setFaceCheckSession({
        attemptId: response.attemptId,
        expiresAt: response.expiresAt,
        steps,
        completedSteps: [],
      });
      markFaceCheckPending(response.attemptId);
      await startCamera();
    } catch (sessionError) {
      console.error("facecheck attempt failed", sessionError);
      setFaceCheckError("We couldn’t start Face Check right now. Try again.");
    }
  };

  const captureFrameBlob = async (): Promise<Blob> => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) {
      throw new Error("camera_not_ready");
    }
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) {
      throw new Error("camera_not_ready");
    }
    const maxDimension = 1280;
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("camera_not_ready");
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!blob) {
      throw new Error("capture_failed");
    }
    return blob;
  };

  const captureAndUploadCurrentStep = async () => {
    if (!faceCheckSession || !currentStep) {
      return;
    }
    setCapturingStep(true);
    setFaceCheckError(null);
    try {
      const blob = await captureFrameBlob();
      const file = new File([blob], `${currentStep.step}.jpg`, { type: "image/jpeg" });
      await uploadFaceCheckStep({
        attemptId: faceCheckSession.attemptId,
        step: currentStep.step,
        nonce: currentStep.nonce,
        file,
      });
      setFaceCheckSession((current) => {
        if (!current) return current;
        if (current.completedSteps.includes(currentStep.step)) return current;
        return {
          ...current,
          completedSteps: [...current.completedSteps, currentStep.step],
        };
      });
      setFaceCheckNotice(`${getStepTitle(currentStep.step)} captured.`);
    } catch (captureError) {
      console.error("facecheck capture failed", captureError);
      setFaceCheckError("Capture failed. Keep your face centered and try this step again.");
    } finally {
      setCapturingStep(false);
    }
  };

  const pollFaceCheckProcessing = async (attemptId: string) => {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const nextStatus = await refreshStatus();
      const faceCheck = nextStatus?.faceCheck;
      if (!faceCheck?.enabled || faceCheck.latestAttemptId !== attemptId || faceCheck.status === "pending") {
        await sleep(2500);
        continue;
      }
      return faceCheck.status;
    }
    return null;
  };

  const submitCapturedSession = async () => {
    if (!faceCheckSession) return;
    if (faceCheckSession.completedSteps.length < faceCheckSession.steps.length) {
      setFaceCheckError("Complete all capture steps before submitting.");
      return;
    }
    setSubmittingFaceCheck(true);
    setFaceCheckError(null);
    setFaceCheckNotice(null);
    try {
      const attemptId = faceCheckSession.attemptId;
      await submitFaceCheckAttempt(attemptId);
      markFaceCheckPending(attemptId);
      setFaceCheckNotice("Selfie verification submitted. Processing now.");
      const resultStatus = await pollFaceCheckProcessing(attemptId);
      if (resultStatus === "passed") {
        setFaceCheckNotice("Selfie verification passed.");
      } else if (resultStatus === "needs_retry" || resultStatus === "failed") {
        setFaceCheckError("We need one more live selfie check. Please retry.");
      } else {
        setFaceCheckNotice("Selfie verification is still processing. We'll keep refreshing the status.");
      }
    } catch (submitError) {
      console.error("facecheck submit failed", submitError);
      setFaceCheckError("We couldn’t submit Face Check right now. Try again.");
    } finally {
      setSubmittingFaceCheck(false);
      stopMediaStream(stream);
      setStream(null);
      setFaceCheckSession(null);
    }
  };

  const submitDevFilePickerFlow = async () => {
    if (!faceCheckSession) return;
    setDevSubmitting(true);
    setFaceCheckError(null);
    setFaceCheckNotice(null);
    try {
      for (const step of faceCheckSession.steps) {
        const file = devFilesByStep[step.step];
        if (!file) {
          throw new Error(`missing_${step.step}`);
        }
        await uploadFaceCheckStep({
          attemptId: faceCheckSession.attemptId,
          step: step.step,
          nonce: step.nonce,
          file,
        });
      }
      await submitFaceCheckAttempt(faceCheckSession.attemptId);
      markFaceCheckPending(faceCheckSession.attemptId);
      await pollFaceCheckProcessing(faceCheckSession.attemptId);
      setFaceCheckNotice("Dev upload submitted.");
    } catch (devError) {
      console.error("dev facecheck fallback failed", devError);
      setFaceCheckError("Dev fallback upload failed.");
    } finally {
      setDevSubmitting(false);
    }
  };

  return (
    <section className="spark-verification space-y-4">
      <header className="spark-member-hero rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <h1 className="text-2xl font-semibold text-slate-900">Verification &amp; Safety</h1>
        <p className="text-sm text-slate-600">
          Phone verification is required. When member photo review is enabled, baseline selfie approval is required
          for intake. Live Face Check requirements apply only at the matching or messaging boundary shown below.
        </p>
      </header>

      {dashboardJourney ? (
        <details className="spark-next-details">
          <summary>Your journey, at a glance</summary>
          <div className="mt-4">{dashboardJourney}</div>
        </details>
      ) : null}

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        {loading ? <p role="status" className="text-sm text-slate-600">Loading verification status…</p> : null}
        {!loading && error ? <p role="alert" className="text-sm text-rose-600">{error}</p> : null}
        {!loading && (status || dashboardPhoneVerified !== null) ? (
          <div className="space-y-2 text-sm text-slate-700">
            <p>Phone: {phoneVerified ? "Verified" : "Not verified"}</p>
            <p>Selfie verification: {toLabel(status?.selfieStatus ?? "none")}</p>
            {status?.ageGate?.enabled ? <p>18+ safety gate: {status.ageGate.bucket ?? "pending"}</p> : null}
            {status?.idAgeCheck?.enabled ? <p>ID age fallback: {toLabel(status.idAgeCheck.status)}</p> : null}
            {faceCheckEnabled ? <p>Live Face Check: {toLabel(faceCheckStatus)}</p> : null}
            {faceCheckState?.lastReason ? <p>Last Face Check reason: {toLabel(faceCheckState.lastReason)}</p> : null}
          </div>
        ) : null}

        <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <h2 className="text-sm font-semibold text-slate-900">Verification checklist</h2>
            <div className="mt-3 space-y-2">
              {verificationChecklist.map((item) => (
                <div
                  key={item.key}
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{item.label}</p>
                    <p className="text-xs text-slate-600">{item.detail}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      item.complete ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {item.complete ? "Ready" : "Needs action"}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <h2 className="text-sm font-semibold text-slate-900">What this unlocks</h2>
            <p className="mt-2 text-sm text-slate-700">{nextStepMessage}</p>
            <p className="mt-3 text-xs text-slate-500">
              Trust checks never change your preferences or matching logic. They only affect access to trust-gated features.
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to={nextVerificationPath}
            className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            Open verification flow
          </Link>
          <Link
            to="/dashboard/privacy"
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Privacy & support
          </Link>
          <Link
            to="/settings/credentials"
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Credentials
          </Link>
        </div>
      </article>

      {faceCheckEnabled ? (
        <article
          id="face-check"
          className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]"
        >
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900">Sentinel Face Check</h2>
            <p className="text-sm text-slate-700">
              Quick Safety Check is integrated into selfie verification. Capture each live step and submit.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
              <li>Used for trust & safety only.</li>
              <li>Not used for matching.</li>
              <li>Raw Face Check selfies are deleted after processing.</li>
            </ul>
          </div>

          {!faceCheckSession ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void beginFaceCheckSession()}
                className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)]"
              >
                {faceCheckStatus === "passed" ? "Run safety re-check" : "Start live selfie check"}
              </button>
              <p className="text-xs text-slate-500">
                {faceCheckRequired
                  ? faceCheckState?.mode === "required_for_matching"
                    ? "Required before matching features unlock."
                    : "Required before messaging features unlock."
                  : "Optional trust upgrade."}
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                <p className="font-semibold text-slate-800">
                  Step {faceCheckCompletedCount + 1} of {faceCheckTotalCount}
                </p>
                <p className="text-xs text-slate-500">
                  Expires: {new Date(faceCheckSession.expiresAt).toLocaleTimeString()}
                </p>
              </div>
              {currentStep ? (
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{getStepTitle(currentStep.step)}</p>
                  <p className="text-sm text-slate-700">{currentStep.instruction}</p>
                </div>
              ) : null}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
                <video ref={videoRef} autoPlay playsInline muted className="h-72 w-full object-cover" />
                <canvas ref={canvasRef} className="hidden" />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void captureAndUploadCurrentStep()}
                  disabled={!currentStep || capturingStep || submittingFaceCheck || Boolean(cameraError)}
                  className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {capturingStep ? "Capturing…" : "Capture step"}
                </button>
                <button
                  type="button"
                  onClick={() => void submitCapturedSession()}
                  disabled={submittingFaceCheck || faceCheckCompletedCount < faceCheckTotalCount}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submittingFaceCheck ? "Submitting…" : "Submit verification"}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {faceCheckSession.steps.map((step) => (
                  <div key={step.step} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700">
                    <span className="font-semibold">{getStepTitle(step.step)}:</span>{" "}
                    {faceCheckSession.completedSteps.includes(step.step) ? "Captured" : "Pending"}
                  </div>
                ))}
              </div>
            </div>
          )}

          {allowDevFilePicker && faceCheckSession ? (
            <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Dev fallback enabled</p>
              <p className="text-xs text-amber-700">
                `ALLOW_FILE_PICKER_DEV=1` is active. This file-picker path is for local testing only.
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {faceCheckSession.steps.map((step) => (
                  <label key={`dev-${step.step}`} className="text-xs text-slate-700">
                    {getStepTitle(step.step)}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="mt-1 block w-full"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        setDevFilesByStep((current) => ({
                          ...current,
                          [step.step]: file ?? undefined,
                        }));
                      }}
                    />
                  </label>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void submitDevFilePickerFlow()}
                disabled={devSubmitting}
                className="mt-3 rounded-md border border-amber-400 px-3 py-1.5 text-xs font-semibold text-amber-800"
              >
                {devSubmitting ? "Submitting…" : "Submit dev files"}
              </button>
            </div>
          ) : null}

          {cameraError ? <p className="mt-2 text-sm text-rose-600">{cameraError}</p> : null}
          {faceCheckNotice ? <p className="mt-2 text-sm text-slate-700">{faceCheckNotice}</p> : null}
          {faceCheckError ? <p className="mt-2 text-sm text-rose-600">{faceCheckError}</p> : null}
        </article>
      ) : null}
    </section>
  );
}
