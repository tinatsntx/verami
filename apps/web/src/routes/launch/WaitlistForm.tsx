import { useState, type FormEvent } from "react";

import { joinWaitlist } from "../../api/launch";
import {
  isRetryableError,
  logRequestId,
  normalizeFieldErrors,
  readErrorEnvelope,
  resolveRequestId,
} from "../../api/errorEnvelope";

type WaitlistFormProps = {
  initialEmail?: string;
  initialPhone?: string;
  zip?: string | null;
  lat?: number | null;
  lng?: number | null;
  source?: "landing" | "app" | "unknown";
  onSubmit?: () => void;
  onSuccess?: () => void;
};

export function WaitlistForm({
  initialEmail = "",
  initialPhone = "",
  zip = null,
  lat = null,
  lng = null,
  source = "app",
  onSubmit,
  onSuccess,
}: WaitlistFormProps) {
  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState(initialPhone);
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [retryable, setRetryable] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setRetryable(false);
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedEmail && !trimmedPhone) {
      setError("Add an email or phone number to join the waitlist.");
      return;
    }
    onSubmit?.();
    setStatus("submitting");
    try {
      await joinWaitlist({
        email: trimmedEmail || null,
        phone: trimmedPhone || null,
        zip,
        lat,
        lng,
        source,
      });
      setStatus("success");
      onSuccess?.();
    } catch (err) {
      console.error("waitlist submit failed", err);
      const envelope = await readErrorEnvelope(err);
      const fields = normalizeFieldErrors(envelope?.details?.fields as Record<string, unknown> | undefined);
      const requestId = resolveRequestId(err, envelope);
      logRequestId("waitlist", requestId);
      const retry = isRetryableError(envelope, err);
      setRetryable(retry);
      setFieldErrors(fields);
      setStatus("error");
      setError(envelope?.message ?? "We could not add you yet. Please try again.");
    }
  };

  if (status === "success") {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-700">
        You&apos;re on the list. We&apos;ll email you as soon as Verami opens in your area.
      </div>
    );
  }

  return (
    <form className="space-y-3" onSubmit={handleSubmit}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm text-slate-600">
          <span className="font-semibold text-slate-700">Email</span>
          <input
            type="email"
            placeholder="you@verami.app"
            className={`w-full rounded-xl border px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors.email ? "border-rose-400" : "border-slate-200"}`}
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (fieldErrors.email) {
                setFieldErrors((prev) => {
                  const next = { ...prev };
                  delete next.email;
                  return next;
                });
              }
            }}
          />
          {fieldErrors.email && (
            <span className="text-xs text-rose-600" role="alert">
              {fieldErrors.email}
            </span>
          )}
        </label>
        <label className="space-y-1 text-sm text-slate-600">
          <span className="font-semibold text-slate-700">Phone</span>
          <input
            type="tel"
            placeholder="+1 555 555 5555"
            className={`w-full rounded-xl border px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors.phone ? "border-rose-400" : "border-slate-200"}`}
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              if (fieldErrors.phone) {
                setFieldErrors((prev) => {
                  const next = { ...prev };
                  delete next.phone;
                  return next;
                });
              }
            }}
          />
          {fieldErrors.phone && (
            <span className="text-xs text-rose-600" role="alert">
              {fieldErrors.phone}
            </span>
          )}
        </label>
      </div>
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-600">
          {error}
        </div>
      )}
      <button
        type="submit"
        className="w-full rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
        disabled={status === "submitting"}
      >
        {status === "submitting" ? "Joining..." : retryable && status === "error" ? "Try again" : "Join the waitlist"}
      </button>
    </form>
  );
}
