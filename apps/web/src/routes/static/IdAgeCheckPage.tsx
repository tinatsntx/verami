import { FormEvent, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { HttpError } from "../../api/http";
import { getIdAgeCheckSessionStatus, uploadIdAgeCheck } from "../../api/identity";
import { logRequestId, readErrorEnvelope, resolveRequestId } from "../../api/errorEnvelope";
import "../../styles/warm-spark.css";

type SessionState = "loading" | "ready" | "invalid" | "submitted";

type CheckResult = {
  ageVerified: boolean;
  faceMatch: boolean;
  reasonCodes: string[];
  checkedAt: string;
} | null;

export function IdAgeCheckPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const [sessionState, setSessionState] = useState<SessionState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [idFront, setIdFront] = useState<File | null>(null);
  const [idBack, setIdBack] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [checkResult, setCheckResult] = useState<CheckResult>(null);
  const [didTurnLeft, setDidTurnLeft] = useState(false);
  const [didTurnRight, setDidTurnRight] = useState(false);
  const [didSmile, setDidSmile] = useState(false);

  const returnUrl = useMemo(() => {
    if (typeof window === "undefined") {
      return "/intake/media";
    }
    return `${window.location.origin}/intake/media`;
  }, []);

  useEffect(() => {
    if (!token) {
      setSessionState("invalid");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        await getIdAgeCheckSessionStatus(token);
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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token) {
      setError("This link is invalid.");
      return;
    }
    if (!idFront || !selfie) {
      setError("Upload your ID front and selfie to continue.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await uploadIdAgeCheck({
        token,
        idFront,
        idBack,
        selfie,
        promptResponses: [didTurnLeft ? "turn_left" : "", didTurnRight ? "turn_right" : "", didSmile ? "smile" : ""].filter(
          (value) => value.length > 0,
        ),
      });
      setCheckResult(result.result);
      setSessionState("submitted");
    } catch (err) {
      if (err instanceof HttpError) {
        const envelope = await readErrorEnvelope(err);
        const requestId = resolveRequestId(err, envelope);
        logRequestId("id-age-check-upload", requestId);
        const reason = envelope?.details?.reason;
        if (reason === "session_invalid") {
          setError("This link has expired. Return to your computer and start again.");
        } else if (reason === "unsupported_type") {
          setError("Upload JPEG or PNG images.");
        } else {
          setError(envelope?.message ?? "We couldn't complete that check. Please try again.");
        }
      } else {
        setError("We couldn't complete that check. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  let body: JSX.Element;
  if (!token) {
    body = (
      <p className="text-sm text-red-600">
        This link is missing a token. Return to your computer and start the check again.
      </p>
    );
  } else if (sessionState === "loading") {
    body = <p className="text-sm text-slate-600">Checking your ID verification link...</p>;
  } else if (sessionState === "invalid") {
    body = (
      <div className="space-y-4 text-center">
        <p className="text-sm text-red-600">This ID check link has expired.</p>
        <a
          href={returnUrl}
          className="inline-flex items-center justify-center rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-brand-300"
        >
          Back to intake
        </a>
      </div>
    );
  } else if (sessionState === "submitted" && checkResult && checkResult.ageVerified && checkResult.faceMatch) {
    body = (
      <div className="space-y-4 text-center">
        <p className="text-lg font-semibold text-emerald-700">Verification complete</p>
        <p className="text-sm text-slate-600">You can close this page and continue onboarding.</p>
        <a
          href={returnUrl}
          className="inline-flex items-center justify-center rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
        >
          Continue to intake
        </a>
      </div>
    );
  } else if (sessionState === "submitted") {
    body = (
      <div className="space-y-4 text-center">
        <h2 className="text-xl font-semibold text-slate-900">Verami is 18+</h2>
        <p className="text-sm text-slate-700">We couldn't confirm that you're 18+.</p>
        <a
          href={returnUrl}
          className="inline-flex items-center justify-center rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-400"
        >
          Exit
        </a>
      </div>
    );
  } else {
    body = (
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <p className="text-sm text-slate-700">Capture your ID and a quick selfie for an 18+ review and authenticity check.</p>
        <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600">
          <li>Used only for eligibility (18+) and authenticity</li>
          <li>Not used for matching</li>
          <li>Not shown on your profile</li>
        </ul>

        <label className="block space-y-1 text-sm text-slate-700">
          <span className="font-medium">ID front</span>
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(event) => setIdFront(event.currentTarget.files?.[0] ?? null)}
            className="block w-full text-sm"
          />
        </label>

        <label className="block space-y-1 text-sm text-slate-700">
          <span className="font-medium">ID back (optional)</span>
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(event) => setIdBack(event.currentTarget.files?.[0] ?? null)}
            className="block w-full text-sm"
          />
        </label>

        <label className="block space-y-1 text-sm text-slate-700">
          <span className="font-medium">Selfie</span>
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={(event) => setSelfie(event.currentTarget.files?.[0] ?? null)}
            className="block w-full text-sm"
          />
        </label>

        <fieldset className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
          <legend className="px-1 text-xs font-semibold text-slate-600">Liveness prompt (quick check)</legend>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={didTurnLeft} onChange={(event) => setDidTurnLeft(event.target.checked)} />
            Turned slightly left
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={didTurnRight} onChange={(event) => setDidTurnRight(event.target.checked)} />
            Turned slightly right
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={didSmile} onChange={(event) => setDidSmile(event.target.checked)} />
            Smiled
          </label>
        </fieldset>

        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? "Submitting..." : "Submit check"}
        </button>
      </form>
    );
  }

  return (
    <main className="warm-spark spark-capture min-h-screen">
      <div className="mx-auto max-w-md px-6 py-10">
        <header className="mb-6 space-y-2 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">Verami Concierge</p>
          <h1 className="text-2xl font-bold text-slate-900">One more quick step</h1>
        </header>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">{body}</div>
      </div>
    </main>
  );
}
