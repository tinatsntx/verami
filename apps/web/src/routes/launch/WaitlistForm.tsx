import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import {
  joinWaitlist,
  type WaitlistInput,
  type WaitlistIntent,
  type WaitlistResponse,
} from "../../api/launch";
import { normalizeFieldErrors, readErrorEnvelope } from "../../api/errorEnvelope";
import { HttpError } from "../../api/http";
import { launchCopy } from "../../content/launchCopy";
import { hasTexasAdmissionSignal, isTexasLocation, isTexasState } from "../../lib/launchRegion";

type WaitlistFormProps = {
  initialEmail?: string;
  zip?: string | null;
  city?: string | null;
  state?: string | null;
  lat?: number | null;
  lng?: number | null;
  accuracyMeters?: number | null;
  source?: "landing" | "app" | "unknown";
  onSubmit?: () => void;
  onSuccess?: () => void;
};

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isValidZip(value: string): boolean {
  return /^[0-9]{5}$/.test(value);
}

const isServerLaunchEligible = (response: WaitlistResponse): boolean => {
  const reason = response.reason?.trim().toUpperCase() ?? "";
  return Boolean(response.allowed) ||
    response.mode === "IN_PILOT" ||
    response.recommendedNextStep === "CONTINUE" ||
    reason === "TEXAS_ELIGIBLE" ||
    reason === "TEXAS_ALREADY_LIVE" ||
    hasTexasAdmissionSignal(response.reasonCodes);
};

const buildLaunchGatePath = (zip: string, state?: string | null): string => {
  const locationParams = new URLSearchParams();
  if (zip) {
    locationParams.set("zip", zip);
  }
  if (isTexasState(state)) {
    locationParams.set("state", "TX");
  }
  const locationQuery = locationParams.toString();
  const querySuffix = locationQuery ? `&${locationQuery}` : "";
  return `/launch-gate?callbackUrl=${encodeURIComponent("/intake/account")}${querySuffix}`;
};

const waitlistIntentOptions: Array<{ value: WaitlistIntent; label: string }> = [
  { value: "serious_partnership", label: launchCopy.waitlist.fields.intent.options[0] },
  { value: "intentional_dating", label: launchCopy.waitlist.fields.intent.options[1] },
  { value: "not_sure_yet", label: launchCopy.waitlist.fields.intent.options[2] },
];

export function WaitlistForm({
  initialEmail = "",
  zip = null,
  city = null,
  state = null,
  lat = null,
  lng = null,
  accuracyMeters = null,
  source = "app",
  onSubmit,
  onSuccess,
}: WaitlistFormProps) {
  const navigate = useNavigate();
  const [email, setEmail] = useState(initialEmail);
  const [zipCode, setZipCode] = useState(zip ?? "");
  const [intent, setIntent] = useState<WaitlistIntent | "">("");
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [copyToast, setCopyToast] = useState<string | null>(null);

  const shareUrl = useMemo(() => {
    if (typeof window === "undefined") {
      return "/waitlist";
    }
    return `${window.location.origin}/waitlist`;
  }, []);
  const hasTexasEvidence = isTexasLocation({ state, zip: zipCode, city });
  const texasLaunchGatePath = buildLaunchGatePath(zipCode.trim(), state);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setCopyToast(null);

    const trimmedEmail = email.trim();
    const trimmedZip = zipCode.trim();
    const nextFieldErrors: Record<string, string> = {};

    if (!isValidEmail(trimmedEmail)) {
      nextFieldErrors.email = launchCopy.waitlist.fields.email.error;
    }
    if (!isValidZip(trimmedZip)) {
      nextFieldErrors.zip = launchCopy.waitlist.fields.zip.error;
    }
    if (!intent) {
      nextFieldErrors.intent = launchCopy.waitlist.fields.intent.error;
    }
    if (!consent) {
      nextFieldErrors.emailConsent = launchCopy.waitlist.fields.consent.error;
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setStatus("error");
      return;
    }

    if (!intent || !consent) {
      return;
    }

    // Texas is part of the live beta now. Never create a waitlist record for a
    // Texas ZIP, even if an older launch page or backend still presents the
    // waitlist form. Send the person through the normal launch/registration
    // handoff instead.
    if (isTexasLocation({ state, zip: trimmedZip, city })) {
      setError(launchCopy.waitlist.errors.texasAvailable);
      navigate(buildLaunchGatePath(trimmedZip, state));
      return;
    }

    onSubmit?.();
    setStatus("submitting");
    try {
      const waitlistInput: WaitlistInput = {
        email: trimmedEmail,
        zip: trimmedZip,
        lat,
        lng,
        source,
        intent,
        emailConsent: consent,
      };
      if (typeof accuracyMeters === "number" && Number.isFinite(accuracyMeters)) {
        waitlistInput.accuracyMeters = accuracyMeters;
      }
      if (typeof city === "string" && city.trim()) {
        waitlistInput.city = city.trim();
      }
      if (typeof state === "string" && state.trim()) {
        waitlistInput.state = isTexasState(state) ? "TX" : state.trim();
      }
      const response = await joinWaitlist(waitlistInput);
      if (isServerLaunchEligible(response)) {
        setStatus("error");
        setError(launchCopy.waitlist.errors.texasAvailable);
        navigate(buildLaunchGatePath(trimmedZip, state));
        return;
      }
      setStatus("success");
      onSuccess?.();
    } catch (err) {
      const envelope = await readErrorEnvelope(err);
      const normalizedCode = envelope?.code?.toUpperCase() ?? "";
      const normalizedMessage = envelope?.message?.toLowerCase() ?? "";
      const normalizedFields = normalizeFieldErrors(envelope?.details?.fields as Record<string, unknown> | undefined);

      setFieldErrors(normalizedFields);
      setStatus("error");

      if (
        normalizedCode === "TEXAS_ALREADY_LIVE" ||
        normalizedCode === "TEXAS_ACCESS_AVAILABLE" ||
        normalizedCode === "WAITLIST_NOT_REQUIRED" ||
        normalizedMessage.includes("texas access is open")
      ) {
        setError(launchCopy.waitlist.errors.texasAvailable);
        navigate(buildLaunchGatePath(trimmedZip, state));
        return;
      }
      if (err instanceof HttpError && err.response.status === 429) {
        setError(launchCopy.waitlist.errors.rateLimited);
        return;
      }
      if (
        (err instanceof HttpError && err.response.status === 409) ||
        normalizedCode.includes("DUPLICATE") ||
        normalizedCode.includes("ALREADY") ||
        normalizedMessage.includes("already")
      ) {
        setError(launchCopy.waitlist.errors.duplicate);
        return;
      }
      setError(launchCopy.waitlist.errors.network);
    }
  };

  const handleCopyLink = async () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopyToast(launchCopy.waitlist.success.copyToast);
    } catch {
      setCopyToast(null);
    }
  };

  if (status === "success") {
    return (
      <div className="space-y-4">
        <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-emerald-700">
          <h2 className="text-base font-semibold">{launchCopy.waitlist.success.title}</h2>
          <p className="mt-1 text-sm">{launchCopy.waitlist.success.body}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
          <h3 className="text-sm font-semibold text-slate-900">{launchCopy.waitlist.success.shareTitle}</h3>
          <p className="mt-1 text-sm text-slate-600">{launchCopy.waitlist.success.shareBody}</p>
          <button
            type="button"
            className="mt-3 rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-900 transition hover:border-brand-300 hover:bg-brand-50"
            onClick={() => void handleCopyLink()}
          >
            {launchCopy.waitlist.success.copyButton}
          </button>
          {copyToast && <p className="mt-2 text-xs text-emerald-700">{copyToast}</p>}
        </div>
        <button
          type="button"
          className="w-fit text-sm font-semibold text-slate-600 underline"
          onClick={() => navigate("/launch-gate")}
        >
          {launchCopy.waitlist.success.secondaryCta}
        </button>
      </div>
    );
  }

  if (hasTexasEvidence) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-brand-200 bg-brand-50 px-4 py-4 text-brand-800">
          <h2 className="text-base font-semibold">Texas access is open statewide.</h2>
          <p className="mt-1 text-sm">Continue through the launch gate to register or sign in.</p>
        </div>
        <button
          type="button"
          className="w-full rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700"
          onClick={() => navigate(texasLaunchGatePath)}
        >
          Continue to Texas access
        </button>
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <label className="block space-y-1 text-sm text-slate-600">
        <span className="font-semibold text-slate-700">{launchCopy.waitlist.fields.email.label}</span>
        <input
          type="email"
          placeholder={launchCopy.waitlist.fields.email.placeholder}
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
            {launchCopy.waitlist.fields.email.error}
          </span>
        )}
      </label>

      <label className="block space-y-1 text-sm text-slate-600">
        <span className="font-semibold text-slate-700">{launchCopy.waitlist.fields.zip.label}</span>
        <input
          type="text"
          inputMode="numeric"
          placeholder={launchCopy.waitlist.fields.zip.placeholder}
          className={`w-full rounded-xl border px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200 ${fieldErrors.zip ? "border-rose-400" : "border-slate-200"}`}
          value={zipCode}
          onChange={(event) => {
            setZipCode(event.target.value);
            if (fieldErrors.zip) {
              setFieldErrors((prev) => {
                const next = { ...prev };
                delete next.zip;
                return next;
              });
            }
          }}
        />
        <span className="text-xs text-slate-500">{launchCopy.waitlist.fields.zip.helper}</span>
        {fieldErrors.zip && (
          <span className="text-xs text-rose-600" role="alert">
            {launchCopy.waitlist.fields.zip.error}
          </span>
        )}
      </label>

      <label className="block space-y-1 text-sm text-slate-600">
        <span className="font-semibold text-slate-700">{launchCopy.waitlist.fields.intent.label}</span>
        <select
          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
          value={intent}
          onChange={(event) => {
            setIntent(event.target.value as WaitlistIntent | "");
            if (fieldErrors.intent) {
              setFieldErrors((prev) => {
                const next = { ...prev };
                delete next.intent;
                return next;
              });
            }
          }}
          required
        >
          <option value=""></option>
          {waitlistIntentOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="text-xs text-slate-500">{launchCopy.waitlist.fields.intent.helper}</span>
        {fieldErrors.intent && (
          <span className="text-xs text-rose-600" role="alert">
            {launchCopy.waitlist.fields.intent.error}
          </span>
        )}
      </label>

      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-400"
          checked={consent}
          onChange={(event) => {
            setConsent(event.target.checked);
            if (fieldErrors.emailConsent) {
              setFieldErrors((prev) => {
                const next = { ...prev };
                delete next.emailConsent;
                return next;
              });
            }
          }}
          required
        />
        <span>{launchCopy.waitlist.fields.consent.label}</span>
      </label>
      <p className="text-xs text-slate-500">{launchCopy.waitlist.fields.consent.helper}</p>
      {fieldErrors.emailConsent && (
        <p className="text-xs text-rose-600" role="alert">
          {launchCopy.waitlist.fields.consent.error}
        </p>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-600">{error}</div>
      )}

      <button
        type="submit"
        className="w-full rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
        disabled={status === "submitting"}
      >
        {status === "submitting" ? launchCopy.waitlist.submit.loading : launchCopy.waitlist.submit.idle}
      </button>
    </form>
  );
}
