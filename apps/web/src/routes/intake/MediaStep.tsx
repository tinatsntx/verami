import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { readErrorEnvelope, resolveRequestId, logRequestId } from "../../api/errorEnvelope";
import {
  fetchDashboardProfilePhotos,
  removeDashboardProfilePhoto,
  readStaleProfilePhotos,
  PHOTO_SELECTION_STALE_MESSAGE,
  uploadDashboardProfilePhoto,
} from "../../api/dashboard";
import { HttpError } from "../../api/http";
import { WizardNavigation } from "../../components/WizardNavigation";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";
import { useSession } from "../../hooks/useSession";
import {
  createFaceCheckAttempt,
  createIdAgeCheckSession,
  createSelfieSession,
  fetchIdentityStatus,
  submitFaceCheckAttempt,
  uploadFaceCheckStep,
  type IdentityStatusResponse,
} from "../../api/identity";
import { QRCodeSVG } from "qrcode.react";
import { intakeSteps } from "../../config/intakeSteps";
import {
  faceCheckResolvedForAttempt,
  mergeIdentityStatusForActiveFaceCheck,
  withPendingFaceCheckAttempt,
} from "../../utils/faceCheckState";
import { evaluateIntakeVerificationGate } from "../../utils/intakeVerificationGate";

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

function formatFaceCheckReason(reason: string | null | undefined): string | null {
  const normalized = reason?.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  if (normalized.startsWith("face_count_invalid_")) {
    return "We could not clearly isolate one face in one of the captures. Use brighter light and keep only your face in frame.";
  }
  if (normalized === "identity_inconsistent") {
    return "The captures did not look consistent enough across steps. Keep the camera steady and your face centered for each step.";
  }
  if (normalized === "left_pose_change_too_small" || normalized === "right_pose_change_too_small") {
    return "One of the head-turn steps was too subtle. Turn a bit farther when prompted.";
  }
  if (normalized === "up_pose_change_too_small" || normalized === "down_pose_change_too_small") {
    return "One of the tilt steps was too subtle. Move a bit farther when prompted.";
  }
  if (normalized === "horizontal_pose_change_missing") {
    return "We need a clearer left or right head-turn step.";
  }
  if (normalized === "too_dark") {
    return "The capture was too dark. Try brighter front lighting.";
  }
  if (normalized === "too_bright") {
    return "The capture was too bright. Reduce glare and use softer lighting.";
  }
  if (normalized === "low_contrast") {
    return "The capture contrast was too low. Move to more even lighting.";
  }
  if (normalized === "blurry") {
    return "The capture was blurry. Hold still and keep the camera steady.";
  }
  if (normalized === "resolution_too_low") {
    return "The capture quality was too low. Make sure the camera has a clear view of your face.";
  }
  if (normalized === "duplicate_risk_high") {
    return "We could not approve this check automatically. Please retry with a fresh live capture.";
  }
  if (normalized === "profile_face_match_low") {
    return "The capture did not match your existing reference photos closely enough. Retry with your face centered and evenly lit.";
  }
  if (normalized === "facecheck_processing_error") {
    return "We could not finish processing that check. Retry once with a fresh live capture.";
  }
  return normalized.replace(/_/g, " ");
}

export function MediaStep() {
  const navigate = useNavigate();
  const {
    draft,
    updateDraft,
    validateSection,
    setCurrentStep,
    saveDraft,
    saving,
    validationErrors,
    fieldErrors,
  } = useIntakeWizard();
  const currentIndex = intakeSteps.findIndex((step) => step.id === "media");
  const previous = intakeSteps[currentIndex - 1];
  const next = intakeSteps[currentIndex + 1];
  const photoError = fieldErrors["media.photos"] ?? Object.entries(fieldErrors).find(([key]) => key.startsWith("media.photos."))?.[1];
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const [identityStatus, setIdentityStatus] = useState<IdentityStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [selfieSession, setSelfieSession] = useState<{ token: string; captureUrl: string } | null>(null);
  const [idAgeCheckSession, setIdAgeCheckSession] = useState<{ token: string; captureUrl: string } | null>(null);
  const [creatingSession, setCreatingSession] = useState(false);
  const [creatingIdSession, setCreatingIdSession] = useState(false);
  const [selfieError, setSelfieError] = useState<string | null>(null);
  const [faceCheckSession, setFaceCheckSession] = useState<FaceCheckSession | null>(null);
  const [capturingFaceCheckStep, setCapturingFaceCheckStep] = useState(false);
  const [submittingFaceCheck, setSubmittingFaceCheck] = useState(false);
  const [faceCheckNotice, setFaceCheckNotice] = useState<string | null>(null);
  const [faceCheckError, setFaceCheckError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [profilePhotos, setProfilePhotos] = useState<string[]>([]);
  const [profilePhotoIds, setProfilePhotoIds] = useState<string[]>([]);
  const [profilePhotoLimit, setProfilePhotoLimit] = useState(3);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  const [photoUploadNotice, setPhotoUploadNotice] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const identityStatusRef = useRef<IdentityStatusResponse | null>(null);
  const identityRequestIdRef = useRef(0);
  const activeFaceCheckAttemptIdRef = useRef<string | null>(null);

  const commitIdentityStatus = useCallback((next: IdentityStatusResponse | null) => {
    identityStatusRef.current = next;
    setIdentityStatus(next);
  }, []);

  const applyFetchedIdentityStatus = useCallback(
    (next: IdentityStatusResponse, requestId?: number): IdentityStatusResponse | null => {
      if (typeof requestId === "number" && requestId !== identityRequestIdRef.current) {
        return null;
      }
      const merged = mergeIdentityStatusForActiveFaceCheck(
        identityStatusRef.current,
        next,
        activeFaceCheckAttemptIdRef.current,
      );
      commitIdentityStatus(merged);
      if (faceCheckResolvedForAttempt(merged.faceCheck, activeFaceCheckAttemptIdRef.current)) {
        activeFaceCheckAttemptIdRef.current = null;
      }
      return merged;
    },
    [commitIdentityStatus],
  );

  const markFaceCheckPending = useCallback(
    (attemptId: string) => {
      activeFaceCheckAttemptIdRef.current = attemptId;
      const next = withPendingFaceCheckAttempt(identityStatusRef.current, attemptId);
      if (next) {
        commitIdentityStatus(next);
      }
    },
    [commitIdentityStatus],
  );

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const loadStatus = async () => {
      const requestId = identityRequestIdRef.current + 1;
      identityRequestIdRef.current = requestId;
      try {
        const data = await fetchIdentityStatus(userId);
        if (!cancelled) {
          const applied = applyFetchedIdentityStatus(data, requestId);
          if (!applied) {
            return;
          }
          setStatusError(null);
        }
      } catch {
        if (!cancelled && requestId === identityRequestIdRef.current) {
          setStatusError("Unable to refresh selfie status. We'll keep trying in the background.");
        }
      }
    };
    loadStatus();
    const intervalId = window.setInterval(loadStatus, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [applyFetchedIdentityStatus, userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void fetchDashboardProfilePhotos()
      .then((response) => {
        if (cancelled) return;
        setProfilePhotos(response.photos);
        setProfilePhotoIds(response.photoIds ?? []);
        setProfilePhotoLimit(response.limit);
      })
      .catch((error) => {
        console.error("profile photo load failed during intake", error);
        if (!cancelled) {
          setPhotoUploadError("We couldn’t load your saved profile photos. You can still try adding one.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (identityStatus?.selfieStatus === "approved") {
      setSelfieSession(null);
    }
  }, [identityStatus?.selfieStatus]);

  useEffect(() => {
    if (identityStatus?.idAgeCheck?.status === "passed") {
      setIdAgeCheckSession(null);
    }
  }, [identityStatus?.idAgeCheck?.status]);

  useEffect(() => {
    if (identityStatus?.faceCheck?.status === "passed") {
      setFaceCheckSession(null);
      stopMediaStream(cameraStream);
      setCameraStream(null);
    }
  }, [cameraStream, identityStatus?.faceCheck?.status]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !cameraStream) return;
    video.srcObject = cameraStream;
    void video.play();
  }, [cameraStream]);

  useEffect(() => {
    return () => {
      stopMediaStream(cameraStream);
    };
  }, [cameraStream]);

  const selfieStatus = identityStatus?.selfieStatus ?? "none";
  const selfieStatusLabel = useMemo(() => {
    switch (selfieStatus) {
      case "approved":
        return "Approved";
      case "pending":
        return "Pending review";
      case "needs_manual_review":
        return "Pending review";
      case "rejected":
        return "Needs another selfie";
      case "uploading":
        return "Uploading";
      default:
        return "Not started";
    }
  }, [selfieStatus]);

  const selfieStatusClass = useMemo(() => {
    switch (selfieStatus) {
      case "approved":
        return "bg-emerald-100 text-emerald-800";
      case "pending":
        return "bg-amber-100 text-amber-800";
      case "needs_manual_review":
        return "bg-amber-100 text-amber-800";
      case "rejected":
        return "bg-red-100 text-red-700";
      default:
        return "bg-slate-200 text-slate-700";
    }
  }, [selfieStatus]);

  const ageGate = identityStatus?.ageGate;
  const ageGateEnabled = Boolean(ageGate?.enabled);
  const ageGateBucket = ageGate?.bucket ?? null;
  const ageGateBlocked = ageGate?.blocked ?? false;
  const idAgeCheck = identityStatus?.idAgeCheck;
  const idAgeCheckPassed = idAgeCheck?.status === "passed";
  const requiresIdAgeCheck = Boolean(ageGateEnabled && ageGate?.requiresIdAgeCheck && !idAgeCheckPassed);
  const faceCheck = identityStatus?.faceCheck;
  const faceCheckEnabled = Boolean(faceCheck?.enabled);
  const faceCheckStatus = faceCheck?.status ?? "not_started";
  const faceCheckRequired =
    faceCheck?.mode === "required_for_matching" || faceCheck?.mode === "required_for_messaging";
  const baselineSelfieRequired = identityStatus?.selfieReview?.requiredForIntake ?? true;
  const baselineSelfieCaptureEnabled = baselineSelfieRequired || ageGateEnabled;
  const verificationGate = useMemo(
    () => evaluateIntakeVerificationGate(identityStatus),
    [identityStatus],
  );
  const ageGateReady = !ageGateEnabled || ageGateBucket === "likely_adult" || idAgeCheckPassed;
  const canContinue = verificationGate.ready && ageGateReady;
  const faceCheckCompletedCount = faceCheckSession?.completedSteps.length ?? 0;
  const faceCheckTotalCount = faceCheckSession?.steps.length ?? 0;
  const currentFaceCheckStep = useMemo(() => {
    if (!faceCheckSession) return null;
    return faceCheckSession.steps.find((entry) => !faceCheckSession.completedSteps.includes(entry.step)) ?? null;
  }, [faceCheckSession]);

  const faceCheckStatusLabel = useMemo(() => {
    switch (faceCheckStatus) {
      case "passed":
        return "Approved";
      case "pending":
        return "Pending review";
      case "needs_retry":
        return "Needs retry";
      case "failed":
        return "Needs retry";
      default:
        return "Not started";
    }
  }, [faceCheckStatus]);

  const faceCheckStatusClass = useMemo(() => {
    switch (faceCheckStatus) {
      case "passed":
        return "bg-emerald-100 text-emerald-800";
      case "pending":
        return "bg-amber-100 text-amber-800";
      case "needs_retry":
      case "failed":
        return "bg-red-100 text-red-700";
      default:
        return "bg-slate-200 text-slate-700";
    }
  }, [faceCheckStatus]);

  const formattedSelfieReason = useMemo(() => {
    if (!identityStatus?.selfieReviewReason) {
      return null;
    }
    const reason = identityStatus.selfieReviewReason.trim().toLowerCase();
    if (reason === "resolution_too_low") {
      return "Image resolution was too low. Please retake in good lighting and keep your face close to the camera.";
    }
    if (reason === "too_dark") {
      return "Image was too dark. Please retake in brighter lighting.";
    }
    if (reason === "too_bright") {
      return "Image was too bright. Please retake in softer lighting.";
    }
    if (reason === "low_contrast") {
      return "Image contrast was too low. Please retake with your face clearly lit.";
    }
    if (reason === "blurry") {
      return "Image was blurry. Hold still and retake.";
    }
    return identityStatus.selfieReviewReason.replace(/_/g, " ");
  }, [identityStatus?.selfieReviewReason]);

  const formattedFaceCheckReason = useMemo(() => formatFaceCheckReason(faceCheck?.lastReason), [faceCheck?.lastReason]);

  const handleCreateSelfieSession = useCallback(async () => {
    if (!userId) {
      setSelfieError("Please sign in again to start a selfie session.");
      return;
    }
    setCreatingSession(true);
    setSelfieError(null);
    try {
      const session = await createSelfieSession(userId);
      setSelfieSession({ token: session.token, captureUrl: session.captureUrl });
    } catch (error) {
      console.error(error);
      setSelfieError("We couldn't start a selfie session. Try again in a moment.");
    } finally {
      setCreatingSession(false);
    }
  }, [userId]);

  const handleCreateIdAgeCheckSession = useCallback(async () => {
    if (!userId) {
      setSelfieError("Please sign in again to continue with the ID check.");
      return;
    }
    setCreatingIdSession(true);
    setSelfieError(null);
    try {
      const response = await createIdAgeCheckSession(userId);
      if ("alreadyVerified" in response) {
        setIdAgeCheckSession(null);
        return;
      }
      setIdAgeCheckSession({ token: response.token, captureUrl: response.captureUrl });
    } catch (error) {
      console.error(error);
      setSelfieError("We couldn't start an ID check session. Try again in a moment.");
    } finally {
      setCreatingIdSession(false);
    }
  }, [userId]);

  const refreshIdentity = useCallback(async () => {
    if (!userId) return null;
    const requestId = identityRequestIdRef.current + 1;
    identityRequestIdRef.current = requestId;
    try {
      const data = await fetchIdentityStatus(userId);
      const applied = applyFetchedIdentityStatus(data, requestId);
      if (applied) {
        setStatusError(null);
      }
      return applied;
    } catch (error) {
      console.error("identity refresh failed", error);
      return null;
    }
  }, [applyFetchedIdentityStatus, userId]);

  const startCamera = useCallback(async () => {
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
      setCameraStream(media);
    } catch (error) {
      console.warn("camera start failed", error);
      setCameraError("We could not access your camera. Allow camera access and try again.");
    }
  }, []);

  const beginLiveFaceCheck = useCallback(async () => {
    setFaceCheckError(null);
    setFaceCheckNotice(null);
    try {
      const response = await createFaceCheckAttempt();
      setFaceCheckSession({
        attemptId: response.attemptId,
        expiresAt: response.expiresAt,
        steps: response.steps.map((step) => ({
          step: step.step,
          nonce: step.nonce,
          instruction: step.instruction,
        })),
        completedSteps: [],
      });
      markFaceCheckPending(response.attemptId);
      await startCamera();
    } catch (error) {
      console.error("facecheck attempt failed", error);
      if (error instanceof HttpError) {
        const envelope = await readErrorEnvelope(error);
        const requestId = resolveRequestId(error, envelope);
        logRequestId("facecheck-attempt", requestId);
        const reason = envelope?.details?.reason;
        if (reason === "facecheck_ip_rate_limit") {
          setFaceCheckError("This network has hit the live selfie retry limit. Please wait a bit and try again.");
          return;
        }
        if (reason === "facecheck_attempt_limit") {
          setFaceCheckError("You have used the current live selfie retry allowance. Please try again later.");
          return;
        }
        if (typeof envelope?.message === "string" && envelope.message.trim().length > 0) {
          setFaceCheckError(envelope.message.trim());
          return;
        }
      }
      setFaceCheckError("We could not start a live selfie check right now. Try again.");
    }
  }, [markFaceCheckPending, startCamera]);

  const captureFrameBlob = useCallback(async (): Promise<Blob> => {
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
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) {
      throw new Error("capture_failed");
    }
    return blob;
  }, []);

  const captureAndUploadCurrentStep = useCallback(async () => {
    if (!faceCheckSession || !currentFaceCheckStep) {
      return;
    }
    setCapturingFaceCheckStep(true);
    setFaceCheckError(null);
    try {
      const blob = await captureFrameBlob();
      const file = new File([blob], `${currentFaceCheckStep.step}.jpg`, { type: "image/jpeg" });
      await uploadFaceCheckStep({
        attemptId: faceCheckSession.attemptId,
        step: currentFaceCheckStep.step,
        nonce: currentFaceCheckStep.nonce,
        file,
      });
      setFaceCheckSession((current) => {
        if (!current) return current;
        if (current.completedSteps.includes(currentFaceCheckStep.step)) return current;
        return {
          ...current,
          completedSteps: [...current.completedSteps, currentFaceCheckStep.step],
        };
      });
      setFaceCheckNotice(`${getStepTitle(currentFaceCheckStep.step)} captured.`);
    } catch (error) {
      console.error("facecheck capture failed", error);
      setFaceCheckError("Capture failed. Keep your face centered and retry this step.");
    } finally {
      setCapturingFaceCheckStep(false);
    }
  }, [captureFrameBlob, currentFaceCheckStep, faceCheckSession]);

  const submitLiveFaceCheck = useCallback(async () => {
    if (!faceCheckSession) return;
    if (faceCheckSession.completedSteps.length < faceCheckSession.steps.length) {
      setFaceCheckError("Complete all steps before submitting.");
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
      let resolved = false;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const next = await refreshIdentity();
        const nextFaceCheck = next?.faceCheck;
        if (!nextFaceCheck?.enabled || nextFaceCheck.latestAttemptId !== attemptId || nextFaceCheck.status === "pending") {
          await sleep(2500);
          continue;
        }
        resolved = true;
        if (nextFaceCheck.status === "passed") {
          setFaceCheckNotice("Selfie verification passed.");
        } else {
          setFaceCheckError(formatFaceCheckReason(nextFaceCheck.lastReason) ?? "We need one more live selfie check. Please retry.");
        }
        break;
      }
      if (!resolved) {
        setFaceCheckNotice("Selfie verification is still processing. We'll keep refreshing the status.");
      }
    } catch (error) {
      console.error("facecheck submit failed", error);
      setFaceCheckError("We could not submit this check right now. Try again.");
    } finally {
      setSubmittingFaceCheck(false);
      stopMediaStream(cameraStream);
      setCameraStream(null);
      setFaceCheckSession(null);
      await refreshIdentity();
    }
  }, [cameraStream, faceCheckSession, markFaceCheckPending, refreshIdentity]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validateSection("media")) return;
    if (!canContinue) {
      setSelfieError(
        !verificationGate.ready
          ? verificationGate.message
          : requiresIdAgeCheck
          ? "Please complete the ID age check before continuing."
          : ageGateBucket === "likely_minor"
          ? "Verami is 18+ only. Please complete the safety retry step before continuing."
          : "We need one more selfie check before you continue.",
      );
      return;
    }
    if (next) {
      if (await saveDraft({ currentStep: next.id }) === false) return;
      setCurrentStep(next.id);
      navigate(next.path);
    }
  };

  const removePhoto = (index: number) => {
    const nextPhotos = (draft.media.photos ?? []).filter((_, idx) => idx !== index);
    updateDraft("media", { photos: nextPhotos });
  };

  const addPhoto = (value: string) => {
    if (!value.trim()) return;
    updateDraft("media", { photos: [...(draft.media.photos ?? []), value.trim()] });
  };

  const uploadPhoto = async (file: File) => {
    setPhotoUploading(true);
    setPhotoUploadError(null);
    setPhotoUploadNotice(null);
    try {
      const response = await uploadDashboardProfilePhoto(file);
      setProfilePhotos(response.photos);
      setProfilePhotoIds(response.photoIds ?? []);
      setProfilePhotoLimit(response.limit);
      setPhotoUploadNotice("Photo added from your device.");
    } catch (error) {
      const envelope = await readErrorEnvelope(error);
      setPhotoUploadError(envelope?.message === "profile_not_found"
        ? "We couldn’t prepare your profile for this photo. Save your progress, reload, and try again."
        : envelope?.message ?? "We couldn’t upload that photo yet. Try another image.");
    } finally {
      setPhotoUploading(false);
    }
  };

  const removeUploadedPhoto = async (index: number, photoId: string) => {
    if (!photoId) return;
    setPhotoUploading(true);
    setPhotoUploadError(null);
    setPhotoUploadNotice(null);
    try {
      const response = await removeDashboardProfilePhoto(index, photoId);
      setProfilePhotos(response.photos);
      setProfilePhotoIds(response.photoIds ?? []);
      setProfilePhotoLimit(response.limit);
      setPhotoUploadNotice("Photo removed.");
    } catch (error) {
      const envelope = await readErrorEnvelope(error);
      const stale = await readStaleProfilePhotos(error);
      if (stale) {
        setProfilePhotos(stale.photos);
        setProfilePhotoIds(stale.photoIds);
        if (stale.limit !== undefined) setProfilePhotoLimit(stale.limit);
        setPhotoUploadError(PHOTO_SELECTION_STALE_MESSAGE);
      } else {
        setPhotoUploadError(envelope?.message ?? "We couldn’t remove that photo yet.");
      }
    } finally {
      setPhotoUploading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <fieldset className="min-w-0 space-y-4">
        <legend className="text-lg font-semibold text-slate-900">Let matches meet you</legend>

        <div className="space-y-2">
          <label htmlFor="profilePhotoFile" className="block text-sm font-medium text-slate-700">
            Choose a photo from your device
          </label>
          <input
            id="profilePhotoFile"
            name="profilePhotoFile"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            disabled={photoUploading || profilePhotos.length >= profilePhotoLimit}
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:font-medium file:text-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) {
                void uploadPhoto(file);
              }
              event.currentTarget.value = "";
            }}
          />
          <p className="text-xs text-slate-500">
            Opens Photos or your file picker. JPG, PNG, WEBP, HEIC, or HEIF; max 10MB. {profilePhotos.length} / {profilePhotoLimit} uploaded.
          </p>
          {photoUploadNotice ? <p className="text-sm text-emerald-700" role="status">{photoUploadNotice}</p> : null}
          {photoUploadError ? <p className="text-sm text-red-600" role="alert">{photoUploadError}</p> : null}

          {profilePhotos.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {profilePhotos.map((photo, index) => (
                <li key={`${photo}-${index}`} className="rounded-md border border-slate-200 p-2">
                  <div className="aspect-[4/5] overflow-hidden rounded-md bg-slate-100">
                    <img src={photo} alt={`Profile ${index + 1}`} className="h-full w-full object-cover" />
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeUploadedPhoto(index, profilePhotoIds[index])}
                    disabled={photoUploading || !profilePhotoIds[index]}
                    className="mt-2 w-full rounded-md border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="border-t border-slate-200 pt-4">
          <label htmlFor="photoUrl" className="block text-sm font-medium text-slate-700">
            Photo link (optional)
          </label>
          <div className="flex gap-2">
            <input
              id="photoUrl"
              name="photoUrl"
              type="url"
              placeholder="https://..."
              aria-invalid={photoError ? "true" : undefined}
              className={`flex-1 rounded-md border px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${photoError ? "border-red-500" : "border-slate-300"}`}
            />
            <button
              type="button"
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:border-brand-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              onClick={() => {
                const input = document.getElementById("photoUrl") as HTMLInputElement | null;
                if (!input) return;
                addPhoto(input.value);
                input.value = "";
              }}
            >
              Add
            </button>
          </div>
          <p className="text-xs text-slate-500">If you already have a direct image link, you can add it here instead.</p>
          {photoError && (
            <p className="text-sm text-red-600" role="alert">
              {photoError}
            </p>
          )}
          <ul className="space-y-2">
            {(draft.media.photos ?? []).map((photo, index) => (
              <li key={photo} className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-sm">
                <span className="truncate text-slate-600" title={photo}>
                  {photo}
                </span>
                <button
                  type="button"
                  onClick={() => removePhoto(index)}
                  className="text-sm font-medium text-brand-600 hover:text-brand-700"
                >
                  Remove
                </button>
              </li>
            ))}
            {!(draft.media.photos ?? []).length && !profilePhotos.length ? <li className="text-sm text-slate-500">No photos added yet.</li> : null}
          </ul>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
          Video checks are requested later in the match flow if needed.
        </div>
      </fieldset>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Quick safety check</h3>
            <p className="text-sm text-slate-600">
              When member photo review is enabled, we ask for one baseline selfie before intake is complete.
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600">
              <li>Takes ~10 seconds</li>
              <li>Used for photo review and, where enabled, an 18+ follow-up</li>
              <li>Not used for matching</li>
              <li>Not shown on your profile</li>
            </ul>
          </div>
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${selfieStatusClass}`}
          >
            {selfieStatusLabel}
          </span>
        </div>
        <p className="text-xs text-slate-500">Good lighting, no sunglasses, face centered.</p>
        {!verificationGate.ready && verificationGate.reason !== "status_loading" ? (
          <p
            className={`rounded-md border px-3 py-2 text-sm ${
              verificationGate.reason === "selfie_verification_retry_required"
                ? "border-amber-200 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-700"
            }`}
            role="status"
          >
            {verificationGate.message}
          </p>
        ) : null}
        {statusError && <p className="text-sm text-amber-600">{statusError}</p>}
        {ageGateEnabled && ageGateBucket === "unsure" && !requiresIdAgeCheck && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h4 className="text-base font-semibold text-slate-900">Let&apos;s try that again</h4>
            <p className="text-sm text-slate-700">We couldn&apos;t confirm eligibility from that selfie.</p>
            <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">
              <li>Remove hats/sunglasses</li>
              <li>Face the camera straight on</li>
            </ul>
            <button
              type="button"
              onClick={() => void handleCreateSelfieSession()}
              disabled={!userId || creatingSession}
              className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {creatingSession ? "Generating..." : "Retake selfie"}
            </button>
          </div>
        )}
        {ageGateEnabled && ageGateBucket === "likely_minor" && !requiresIdAgeCheck && (
          <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
            <h4 className="text-base font-semibold text-slate-900">Verami is 18+</h4>
            <p className="text-sm text-slate-700">We couldn&apos;t confirm that you&apos;re 18+.</p>
            {!ageGateBlocked && (
              <p className="text-xs text-slate-600">
                If you think this is a mistake, you can try one more selfie in better lighting.
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              {!ageGateBlocked && (
                <button
                  type="button"
                  onClick={() => void handleCreateSelfieSession()}
                  disabled={!userId || creatingSession}
                  className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {creatingSession ? "Generating..." : "Try again"}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate("/")}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-400"
              >
                Exit
              </button>
            </div>
          </div>
        )}
        {requiresIdAgeCheck && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <h4 className="text-base font-semibold text-slate-900">One more quick step</h4>
            <p className="text-sm text-slate-700">
              To keep Verami 18+, we need a little more confirmation.
            </p>
            <p className="text-xs text-slate-600">
              Capture your ID and a quick selfie. This is used only for eligibility (18+) and authenticity.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleCreateIdAgeCheckSession}
                disabled={!userId || creatingIdSession}
                className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {creatingIdSession ? "Generating..." : "Start ID check"}
              </button>
            </div>
            {idAgeCheckSession && (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-white bg-white p-4 text-center shadow-sm">
                <QRCodeSVG value={idAgeCheckSession.captureUrl} size={180} />
                <p className="text-sm text-slate-600">Scan to continue the ID check on your phone.</p>
                <a
                  href={idAgeCheckSession.captureUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-semibold text-brand-600 hover:text-brand-700"
                >
                  Open ID check link
                </a>
              </div>
            )}
          </div>
        )}
        {idAgeCheck?.status === "passed" && (
          <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            Thanks. Your ID age check passed and you can continue.
          </p>
        )}
        {idAgeCheck?.status === "failed" && (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            We couldn&apos;t confirm 18+ eligibility from the ID check.
          </p>
        )}
        {selfieStatus === "rejected" && formattedSelfieReason && (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            Last review: {formattedSelfieReason}
          </p>
        )}
        {faceCheckEnabled && (faceCheckStatus === "needs_retry" || faceCheckStatus === "failed") && formattedFaceCheckReason && (
          <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            Last live check: {formattedFaceCheckReason}
          </p>
        )}
        {!identityStatus ? (
          <p className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
            Checking your photo-review status…
          </p>
        ) : !baselineSelfieCaptureEnabled ? (
          <p className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
            Baseline photo review is not required before you continue.
          </p>
        ) : selfieStatus === "approved" ? (
          <p className="text-sm text-emerald-700">
            Thanks! Your baseline selfie is approved and this intake step is ready.
          </p>
        ) : selfieStatus === "pending" ||
          selfieStatus === "uploading" ||
          selfieStatus === "needs_manual_review" ? (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Thanks — your photo is in review. Save and return later; this page will update when it is ready.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleCreateSelfieSession}
                disabled={!userId || creatingSession}
                className="inline-flex items-center rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {creatingSession
                  ? "Generating..."
                  : selfieStatus === "rejected"
                    ? "Retake selfie"
                    : "Prepare selfie camera"}
              </button>
              <p className="text-xs text-slate-500">
                Continue on this device or scan a code with another phone. The link expires after 15 minutes.
              </p>
            </div>
            {selfieSession && (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-white bg-white p-4 text-center shadow-sm">
                <a
                  href={selfieSession.captureUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-700"
                >
                  Open camera on this device
                </a>
                <details className="w-full text-sm text-slate-600">
                  <summary className="cursor-pointer py-3">Use another phone instead</summary>
                  <div className="flex justify-center py-3"><QRCodeSVG value={selfieSession.captureUrl} size={180} /></div>
                  <p className="text-sm">Scan this code with the other phone’s camera.</p>
                </details>
              </div>
            )}
            <p className="text-xs text-slate-500">
              Leave this page open. We'll refresh the status automatically once your selfie is uploaded and reviewed.
            </p>
          </div>
        )}
        {faceCheckEnabled ? (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">Live Face Check</h4>
                <p className="text-xs text-slate-600">
                  {faceCheckRequired
                    ? faceCheck?.mode === "required_for_matching"
                      ? "Required before matching unlocks; you can finish intake first."
                      : "Required before messaging unlocks; you can finish intake first."
                    : "Optional. It does not block intake."}
                </p>
              </div>
              <span
                className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${faceCheckStatusClass}`}
              >
                {faceCheckStatusLabel}
              </span>
            </div>
            {faceCheckStatus === "passed" ? (
              <p className="text-sm text-emerald-700">Your live Face Check has passed.</p>
            ) : !faceCheckSession ? (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void beginLiveFaceCheck()}
                  className="inline-flex items-center rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
                >
                  {faceCheckStatus === "needs_retry" || faceCheckStatus === "failed"
                    ? "Retry live selfie check"
                    : "Start live selfie check"}
                </button>
                <p className="text-xs text-slate-500">
                  Live camera capture only. No uploads from files or camera roll.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <p className="font-semibold text-slate-800">
                    Step {faceCheckCompletedCount + 1} of {faceCheckTotalCount}
                  </p>
                  <p>Expires: {new Date(faceCheckSession.expiresAt).toLocaleTimeString()}</p>
                </div>
                {currentFaceCheckStep ? (
                  <div className="rounded-lg border border-slate-200 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {getStepTitle(currentFaceCheckStep.step)}
                    </p>
                    <p className="text-sm text-slate-700">{currentFaceCheckStep.instruction}</p>
                  </div>
                ) : null}
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                  <video ref={videoRef} autoPlay playsInline muted className="h-72 w-full object-cover" />
                  <canvas ref={canvasRef} className="hidden" />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void captureAndUploadCurrentStep()}
                    disabled={!currentFaceCheckStep || capturingFaceCheckStep || submittingFaceCheck || Boolean(cameraError)}
                    className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {capturingFaceCheckStep ? "Capturing..." : "Capture step"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitLiveFaceCheck()}
                    disabled={submittingFaceCheck || faceCheckCompletedCount < faceCheckTotalCount}
                    className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-brand-400 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submittingFaceCheck ? "Submitting..." : "Submit verification"}
                  </button>
                </div>
                <div className="grid gap-2 text-xs text-slate-600 sm:grid-cols-3">
                  {faceCheckSession.steps.map((step) => (
                    <div key={step.step} className="rounded-md border border-slate-200 bg-white px-2 py-1">
                      <span className="font-semibold">{getStepTitle(step.step)}:</span>{" "}
                      {faceCheckSession.completedSteps.includes(step.step) ? "Captured" : "Pending"}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
        {faceCheckNotice ? <p className="text-sm text-emerald-700">{faceCheckNotice}</p> : null}
        {faceCheckError ? <p className="text-sm text-red-600">{faceCheckError}</p> : null}
        {cameraError ? <p className="text-sm text-red-600">{cameraError}</p> : null}
        {selfieError && (
          <p className="text-sm text-red-600" role="alert">
            {selfieError}
          </p>
        )}
      </section>

      {validationErrors.media && (
        <p role="alert" className="text-sm text-red-600">
          {validationErrors.media}
        </p>
      )}

      <WizardNavigation
        onBack={previous ? () => { setCurrentStep(previous.id); navigate(previous.path); } : undefined}
        backLabel="Back"
        onNext={() => undefined}
        nextLabel="Save and continue"
        onSave={() => saveDraft()}
        saving={saving}
        disableNext={!canContinue}
        saveLabel="Save progress"
      />
    </form>
  );
}
