import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import {
  createFaceCheckAttempt,
  fetchIdentityStatus,
  submitFaceCheckAttempt,
  uploadFaceCheckStep,
  type IdentityStatusResponse,
} from "../../api/identity";
import { fetchDashboardSummary } from "../../api/dashboard";

function toLabel(value: string): string {
  return value.replace(/_/g, " ");
}

type FaceCheckStep = "front" | "left" | "right" | "smile";

const FACE_CHECK_STEPS: Array<{ step: FaceCheckStep; label: string; required: boolean }> = [
  { step: "front", label: "Front selfie", required: true },
  { step: "left", label: "Turn left", required: true },
  { step: "right", label: "Turn right", required: true },
  { step: "smile", label: "Smile (optional)", required: false },
];

export function DashboardVerificationPage() {
  const [status, setStatus] = useState<IdentityStatusResponse | null>(null);
  const [dashboardPhoneVerified, setDashboardPhoneVerified] = useState<boolean | null>(null);
  const [filesByStep, setFilesByStep] = useState<Partial<Record<FaceCheckStep, File>>>({});
  const [loading, setLoading] = useState(true);
  const [submittingFaceCheck, setSubmittingFaceCheck] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [faceCheckNotice, setFaceCheckNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void Promise.allSettled([fetchIdentityStatus("me"), fetchDashboardSummary()])
      .then(([identityResult, dashboardResult]) => {
        if (!active) {
          return;
        }
        if (identityResult.status === "fulfilled") {
          setStatus(identityResult.value);
        } else {
          console.error("verification status fetch failed", identityResult.reason);
          setStatus(null);
        }

        if (dashboardResult.status === "fulfilled") {
          setDashboardPhoneVerified(Boolean(dashboardResult.value.verification.phoneVerified));
        } else {
          console.error("dashboard summary fetch failed", dashboardResult.reason);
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
  }, []);

  const phoneVerified = dashboardPhoneVerified ?? status?.phoneVerified ?? false;
  const faceCheckState = status?.faceCheck;
  const faceCheckRequired = faceCheckState?.mode === "required_for_matching" || faceCheckState?.mode === "required_for_messaging";
  const faceCheckStatus = faceCheckState?.status ?? "not_started";
  const selectedRequiredCount = useMemo(
    () => FACE_CHECK_STEPS.filter((entry) => entry.required && filesByStep[entry.step]).length,
    [filesByStep],
  );

  const refreshStatus = async () => {
    try {
      const next = await fetchIdentityStatus("me");
      setStatus(next);
    } catch (refreshError) {
      console.error("verification refresh failed", refreshError);
    }
  };

  const handleFaceCheckSubmit = async () => {
    const requiredMissing = FACE_CHECK_STEPS.filter((entry) => entry.required && !filesByStep[entry.step]);
    if (requiredMissing.length > 0) {
      setFaceCheckNotice("Add front, left, and right selfies before submitting.");
      return;
    }

    setSubmittingFaceCheck(true);
    setFaceCheckNotice(null);
    try {
      const attempt = await createFaceCheckAttempt();
      for (const entry of FACE_CHECK_STEPS) {
        const file = filesByStep[entry.step];
        if (!file) {
          continue;
        }
        await uploadFaceCheckStep({
          attemptId: attempt.attemptId,
          step: entry.step,
          file,
        });
      }
      await submitFaceCheckAttempt(attempt.attemptId);
      setFilesByStep({});
      setFaceCheckNotice("Face Check submitted. We’re processing now.");
      await refreshStatus();
    } catch (submitError) {
      console.error("facecheck submit failed", submitError);
      setFaceCheckNotice("We couldn’t submit Face Check right now. Try again.");
    } finally {
      setSubmittingFaceCheck(false);
    }
  };

  return (
    <section className="space-y-4">
      <header className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <h1 className="text-2xl font-semibold text-slate-900">Verification &amp; Safety</h1>
        <p className="text-sm text-slate-600">Safety Verification is required for everyone (phone + selfie).</p>
      </header>

      <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        {loading ? <p className="text-sm text-slate-600">Loading verification status…</p> : null}
        {!loading && error ? <p className="text-sm text-rose-600">{error}</p> : null}
        {!loading && (status || dashboardPhoneVerified !== null) ? (
          <div className="space-y-2 text-sm text-slate-700">
            <p>Phone: {phoneVerified ? "Verified" : "Not verified"}</p>
            <p>Selfie: {toLabel(status?.selfieStatus ?? "none")}</p>
            {status?.ageGate?.enabled ? <p>Age gate: {status.ageGate.bucket ?? "pending"}</p> : null}
            {status?.idAgeCheck?.enabled ? <p>ID age check: {toLabel(status.idAgeCheck.status)}</p> : null}
            {faceCheckState?.enabled ? <p>Face Check: {toLabel(faceCheckStatus)}</p> : null}
            {faceCheckState?.lastReason ? <p>Last Face Check reason: {toLabel(faceCheckState.lastReason)}</p> : null}
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/intake/media"
            className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            Update verification
          </Link>
          <Link
            to="/settings/credentials"
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            Trust & credentials
          </Link>
        </div>
      </article>

      {faceCheckState?.enabled ? (
        <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <h2 className="text-lg font-semibold text-slate-900">Quick Safety Check</h2>
          <p className="text-sm text-slate-700">
            We’ll ask for a quick selfie check to confirm you’re a real person and reduce fake/duplicate accounts.
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-600">
            <li>Used for trust and safety only.</li>
            <li>Never used to infer sensitive traits.</li>
            <li>Raw Face Check selfies are deleted after processing.</li>
          </ul>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {FACE_CHECK_STEPS.map((entry) => (
              <label key={entry.step} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                <span className="font-semibold">{entry.label}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="mt-2 block w-full text-xs text-slate-600"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    setFilesByStep((current) => {
                      if (!file) {
                        const next = { ...current };
                        delete next[entry.step];
                        return next;
                      }
                      return { ...current, [entry.step]: file };
                    });
                  }}
                />
              </label>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleFaceCheckSubmit()}
              disabled={submittingFaceCheck}
              className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(79,70,229,0.35)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submittingFaceCheck ? "Submitting…" : "Run Face Check"}
            </button>
            <p className="text-xs text-slate-500">
              Required captures selected: {selectedRequiredCount} / 3
              {faceCheckRequired ? " (required for access)" : " (optional)"}
            </p>
          </div>
          {faceCheckNotice ? <p className="mt-2 text-sm text-slate-700">{faceCheckNotice}</p> : null}
        </article>
      ) : null}
    </section>
  );
}
