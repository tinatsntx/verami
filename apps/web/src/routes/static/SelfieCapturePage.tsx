import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { HttpError } from "../../api/http";
import {
  logRequestId,
  readErrorEnvelope,
  resolveRequestId,
} from "../../api/errorEnvelope";
import { getSelfieSessionStatus, uploadSelfie } from "../../api/identity";
import "../../styles/warm-spark.css";

type SessionState = "loading" | "ready" | "invalid" | "submitted";
type AgeGateFeedback = {
  bucket: "unsure" | "likely_minor";
  blocked: boolean;
  retriesRemaining: number;
  requiresIdAgeCheck: boolean;
  idAgeCheckCaptureUrl: string | null;
};

const stopMediaStream = (stream: MediaStream | null) => {
  if (!stream) return;
  stream.getTracks().forEach((track) => track.stop());
};

export function resolveSelfieReturnUrl(candidate: string | null, origin: string): string {
  const fallback = `${origin}/intake/media`;
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) {
    return fallback;
  }
  try {
    const resolved = new URL(candidate, origin);
    if (resolved.origin !== origin) {
      return fallback;
    }
    return resolved.toString();
  } catch {
    return fallback;
  }
}

export function SelfieCapturePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const [sessionState, setSessionState] = useState<SessionState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [ageGateFeedback, setAgeGateFeedback] = useState<AgeGateFeedback | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isReady = sessionState === "ready";
  const returnUrl = useMemo(() => {
    if (typeof window === "undefined") {
      return "/intake/media";
    }
    try {
      const url = new URL(window.location.href);
      const param =
        url.searchParams.get("return") ??
        url.searchParams.get("continue") ??
        url.searchParams.get("returnTo");
      return resolveSelfieReturnUrl(param, window.location.origin);
    } catch {
      return "/intake/media";
    }
  }, []);

  const startCamera = useCallback(async () => {
    if (!isReady || capturedBlob) {
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access isn’t supported on this device.");
      return;
    }
    setCameraError(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      setStream(media);
    } catch (err) {
      console.warn("Selfie camera error", err);
      setCameraError("We couldn't access your camera. Please allow camera access and try again.");
    }
  }, [capturedBlob, isReady]);

  useEffect(() => {
    if (!token) {
      setSessionState("invalid");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        await getSelfieSessionStatus(token);
        if (!cancelled) {
          setSessionState("ready");
        }
      } catch {
        if (!cancelled) {
          setSessionState("invalid");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!isReady) {
      stopMediaStream(stream);
      return;
    }
    if (!stream && !capturedBlob) {
      void startCamera();
    }
  }, [capturedBlob, isReady, startCamera, stream]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !stream) {
      return;
    }
    video.srcObject = stream;
    video.play().catch(() => undefined);
  }, [stream]);

  useEffect(() => {
    return () => {
      stopMediaStream(stream);
      if (capturedUrl) {
        URL.revokeObjectURL(capturedUrl);
      }
    };
  }, [capturedUrl, stream]);

  const captureSelfie = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) {
      setError("Camera not ready. Please try again.");
      return;
    }
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) {
      setError("Camera not ready. Please wait a moment and try again.");
      return;
    }
    const maxDimension = 1280;
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setError("Camera not ready. Please try again.");
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86),
    );
    if (!blob) {
      setError("We couldn't capture that selfie. Please try again.");
      return;
    }
    stopMediaStream(stream);
    setStream(null);
    if (capturedUrl) {
      URL.revokeObjectURL(capturedUrl);
    }
    setCapturedBlob(blob);
    setCapturedUrl(URL.createObjectURL(blob));
    setError(null);
  }, [capturedUrl, stream]);

  const retakeSelfie = useCallback(() => {
    if (capturedUrl) {
      URL.revokeObjectURL(capturedUrl);
    }
    setCapturedBlob(null);
    setCapturedUrl(null);
    setAgeGateFeedback(null);
    setError(null);
    void startCamera();
  }, [capturedUrl, startCamera]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!capturedBlob || !token) {
      setError("Take a selfie before uploading.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const file = new File([capturedBlob], "selfie.jpg", { type: "image/jpeg" });
      const response = await uploadSelfie({ token, file });
      if (response.ageGate?.enabled && response.ageGate.bucket && response.ageGate.bucket !== "likely_adult") {
        const requiresIdAgeCheck = Boolean(response.ageGate.requiresIdAgeCheck || response.idAgeCheckFallback?.required);
        setAgeGateFeedback({
          bucket: response.ageGate.bucket,
          blocked: Boolean(response.ageGate.blocked),
          retriesRemaining:
            typeof response.ageGate.retriesRemaining === "number" && Number.isFinite(response.ageGate.retriesRemaining)
              ? Math.max(0, Math.floor(response.ageGate.retriesRemaining))
              : 0,
          requiresIdAgeCheck,
          idAgeCheckCaptureUrl: response.idAgeCheckFallback?.captureUrl ?? null,
        });
        return;
      }
      setSessionState("submitted");
    } catch (err) {
      if (err instanceof HttpError) {
        const envelope = await readErrorEnvelope(err);
        const requestId = resolveRequestId(err, envelope);
        logRequestId("selfie-upload", requestId);
        const reason = envelope?.details?.reason;
        if (reason === "session_invalid") {
          setError("This link has expired. Ask the concierge for a new QR code.");
        } else if (reason === "unsupported_type") {
          setError("Upload a JPEG or PNG image.");
        } else {
          setError(envelope?.message ?? "We could not upload that selfie. Please try again.");
        }
      } else {
        setError("We could not upload that selfie. Please try again.");
      }
    } finally {
      setUploading(false);
    }
  };

  const helperText = useMemo(() => {
    if (cameraError) {
      return cameraError;
    }
    return "Good lighting, no sunglasses, face centered.";
  }, [cameraError]);

  let body: JSX.Element;

  if (!token) {
    body = (
      <p className="text-sm text-red-600">
        This link is missing a token. Please scan the QR code shown on your computer again.
      </p>
    );
  } else if (sessionState === "loading") {
    body = <p className="text-sm text-slate-600">Checking your selfie link...</p>;
  } else if (sessionState === "invalid") {
    body = (
      <div className="space-y-4 text-center">
        <p className="text-sm text-red-600">
          This selfie link has expired. Return to your computer and create a new QR code.
        </p>
        <a
          href={returnUrl}
          className="inline-flex items-center justify-center rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-brand-300"
        >
          Back to intake
        </a>
      </div>
    );
  } else if (sessionState === "submitted") {
    body = (
      <div className="space-y-4 text-center">
        <p className="text-lg font-semibold text-emerald-700">Safety check complete</p>
        <p className="text-sm text-slate-600">You can close this page and continue onboarding.</p>
        <div className="flex flex-col gap-3">
          <a
            href={returnUrl}
            className="inline-flex items-center justify-center rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
          >
            Continue to intake
          </a>
          <button
            type="button"
            onClick={() => window.close()}
            className="inline-flex items-center justify-center rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-brand-300"
          >
            Close this tab
          </button>
        </div>
        <p className="text-xs text-slate-500">
          If the button does not open, return to your computer to finish your intake.
        </p>
      </div>
    );
  } else if (ageGateFeedback?.requiresIdAgeCheck) {
    body = (
      <div className="space-y-4">
        <h2 className="text-xl font-semibold text-slate-900">One more quick step</h2>
        <p className="text-sm text-slate-700">To keep Verami 18+, we need a little more confirmation.</p>
        <p className="text-xs text-slate-600">
          Capture your ID and a quick selfie. This is used only for 18+ eligibility and authenticity.
        </p>
        <div className="flex flex-col gap-3">
          {ageGateFeedback.idAgeCheckCaptureUrl ? (
            <a
              href={ageGateFeedback.idAgeCheckCaptureUrl}
              className="w-full rounded-md bg-brand-600 px-4 py-2 text-center text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              Start ID check
            </a>
          ) : (
            <a
              href={returnUrl}
              className="w-full rounded-md bg-brand-600 px-4 py-2 text-center text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              Continue on computer
            </a>
          )}
          <a
            href={returnUrl}
            className="w-full rounded-md border border-slate-300 px-4 py-2 text-center text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-400"
          >
            Back to intake
          </a>
        </div>
      </div>
    );
  } else if (ageGateFeedback?.bucket === "unsure") {
    body = (
      <div className="space-y-4">
        <h2 className="text-xl font-semibold text-slate-900">Let&apos;s try that again</h2>
        <p className="text-sm text-slate-700">We couldn&apos;t confirm eligibility from that selfie.</p>
        <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">
          <li>Remove hats/sunglasses</li>
          <li>Face the camera straight on</li>
        </ul>
        <button
          type="button"
          onClick={() => void retakeSelfie()}
          className="w-full rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
        >
          Retake selfie
        </button>
      </div>
    );
  } else if (ageGateFeedback?.bucket === "likely_minor") {
    body = (
      <div className="space-y-4">
        <h2 className="text-xl font-semibold text-slate-900">Verami is 18+</h2>
        <p className="text-sm text-slate-700">We couldn&apos;t confirm that you&apos;re 18+.</p>
        {!ageGateFeedback.blocked && (
          <p className="text-xs text-slate-600">
            If you think this is a mistake, you can try one more selfie in better lighting.
          </p>
        )}
        <div className="flex flex-col gap-3">
          {!ageGateFeedback.blocked && ageGateFeedback.retriesRemaining > 0 && (
            <button
              type="button"
              onClick={() => void retakeSelfie()}
              className="w-full rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              Try again
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.location.assign(returnUrl);
              }
            }}
            className="w-full rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-400"
          >
            Exit
          </button>
        </div>
      </div>
    );
  } else {
    body = (
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <p className="text-sm text-slate-600">To help keep Verami 18+ and reduce fake profiles, we ask for a quick selfie.</p>
        <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600">
          <li>Takes ~10 seconds</li>
          <li>Used only to verify eligibility (18+) and authenticity</li>
          <li>Not used for matching</li>
          <li>Not shown on your profile</li>
        </ul>
        <div className="space-y-3">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100">
            {capturedUrl ? (
              <img src={capturedUrl} alt="Your selfie" className="h-72 w-full object-cover" />
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-72 w-full object-cover"
              />
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />
          <p className={`text-xs ${cameraError ? "text-red-600" : "text-slate-500"}`}>{helperText}</p>
        </div>
        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          {!capturedBlob ? (
            <button
              type="button"
              onClick={() => void captureSelfie()}
              disabled={Boolean(cameraError) || !isReady || uploading}
              className="flex-1 rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Take selfie
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void retakeSelfie()}
              className="flex-1 rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-brand-300"
            >
              Retake
            </button>
          )}
          <button
            type="submit"
            disabled={!capturedBlob || uploading}
            className="flex-1 rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {uploading ? "Uploading..." : "Submit selfie"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <main className="warm-spark spark-capture min-h-screen">
      <div className="mx-auto max-w-md px-6 py-10">
        <header className="mb-6 space-y-2 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Verami Concierge</p>
          <h1 className="text-2xl font-bold text-slate-900">Quick safety check</h1>
        </header>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">{body}</div>
      </div>
    </main>
  );
}
