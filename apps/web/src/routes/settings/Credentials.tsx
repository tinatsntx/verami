import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

import { Toast } from "../../components/Toast";
import {
  createCredentialClaim,
  deleteCredentialClaim,
  listCredentialClaims,
  sendCredentialVerification,
  type CredentialClaim,
  type CreateCredentialClaimInput,
  type CredentialClaimMethod,
  type CredentialClaimStatus,
  type CredentialClaimType
} from "../../api/credentials";
import { HttpError } from "../../api/http";
import {
  logRequestId,
  normalizeFieldErrors,
  readErrorEnvelope,
  resolveRequestId
} from "../../api/errorEnvelope";
import { useAuthSession } from "../../hooks/useAuthSession";

type ToastState = {
  message: string;
  variant: "info" | "success" | "error";
};

const STATUS_LABELS: Record<CredentialClaimStatus, string> = {
  verified: "Verified",
  pending: "Pending",
  unverified: "Unverified",
  rejected: "Rejected"
};

const STATUS_STYLES: Record<CredentialClaimStatus, string> = {
  verified: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  unverified: "bg-slate-100 text-slate-600 ring-slate-200",
  rejected: "bg-rose-50 text-rose-700 ring-rose-200"
};

const TYPE_LABELS: Record<CredentialClaimType, string> = {
  education: "Education",
  employer: "Employer",
  license: "License"
};

const METHOD_LABELS: Record<CredentialClaimMethod, string> = {
  domain_email: "Domain email verification",
  self_attested: "Self-claimed"
};

const VERIFY_REASON_MESSAGES: Record<string, string> = {
  invalid_token: "Verification link is invalid. Request a new email.",
  invalid_method: "This claim is not eligible for email verification.",
  rejected: "This claim was rejected.",
  expired: "Verification link expired. Request a new email."
};

const VERIFIED_TOOLTIP =
  "Verified confirms access to the email domain. It does not confirm employment or enrollment.";

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short"
});

function formatDate(value?: string | null) {
  if (!value) return null;
  try {
    return dateFormatter.format(new Date(value));
  } catch {
    return value;
  }
}

function resolveVerifyMessage(reason: string | null): string {
  if (reason && VERIFY_REASON_MESSAGES[reason]) {
    return VERIFY_REASON_MESSAGES[reason];
  }
  return "Verification failed. Request a new email to try again.";
}

function resolveRetryMessage(retryInMs: unknown): string | null {
  if (typeof retryInMs !== "number" || !Number.isFinite(retryInMs) || retryInMs <= 0) {
    return null;
  }
  const seconds = Math.max(1, Math.ceil(retryInMs / 1000));
  if (seconds < 60) {
    return `Please wait ${seconds} seconds before requesting another email.`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `Please wait ${minutes} minute${minutes === 1 ? "" : "s"} before requesting another email.`;
}

export function CredentialsPage() {
  const { session } = useAuthSession();

  const [claims, setClaims] = useState<CredentialClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [featureUnavailable, setFeatureUnavailable] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [claimType, setClaimType] = useState<CredentialClaimType>("education");
  const [label, setLabel] = useState("");
  const [domain, setDomain] = useState("");
  const [licenseState, setLicenseState] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFieldErrors, setCreateFieldErrors] = useState<Record<string, string>>({});

  const [verificationEmails, setVerificationEmails] = useState<Record<string, string>>({});
  const [claimErrors, setClaimErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const [deleting, setDeleting] = useState<Record<string, boolean>>({});

  const showToast = useCallback((message: string, variant: ToastState["variant"]) => {
    setToast({ message, variant });
  }, []);

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  const loadClaims = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const items = await listCredentialClaims();
        setClaims(items);
        setFeatureUnavailable(false);
      } catch (error) {
        if (error instanceof HttpError && error.response.status === 404) {
          setFeatureUnavailable(true);
          setClaims([]);
          return;
        }
        const envelope = await readErrorEnvelope(error);
        logRequestId("credentials_load", resolveRequestId(error, envelope));
        const message = envelope?.message ?? "Could not load credentials.";
        if (options?.silent) {
          showToast(message, "error");
        } else {
          setLoadError(message);
        }
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [showToast],
  );

  useEffect(() => {
    void loadClaims();
  }, [loadClaims]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const verified = params.get("verified");
    if (!verified) {
      return;
    }
    const reason = params.get("reason");
    if (verified === "1") {
      showToast("Credential verified. Your badge is now active.", "success");
      void loadClaims({ silent: true });
    } else {
      showToast(resolveVerifyMessage(reason), "error");
    }
    params.delete("verified");
    params.delete("reason");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
    window.history.replaceState({}, "", nextUrl);
  }, [loadClaims, showToast]);

  useEffect(() => {
    const sessionEmail = session?.user?.email?.trim().toLowerCase();
    if (!sessionEmail) return;
    setVerificationEmails((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const claim of claims) {
        if (prev[claim.id] || claim.method !== "domain_email" || !claim.domain) {
          continue;
        }
        if (sessionEmail.endsWith(`@${claim.domain}`)) {
          next[claim.id] = sessionEmail;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [claims, session?.user?.email]);

  const isLicense = claimType === "license";
  const placeholderLabel = useMemo(() => {
    if (claimType === "education") return "UT Austin";
    if (claimType === "employer") return "Acme Corp";
    return "Texas RN License";
  }, [claimType]);

  const handleCreate = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setCreateError(null);
      setCreateFieldErrors({});
      if (featureUnavailable) {
        setCreateError("Credentials are not available yet.");
        return;
      }

      const trimmedLabel = label.trim();
      const trimmedDomain = domain.trim();
      const effectiveDomain = isLicense ? "" : trimmedDomain;
      const nextFieldErrors: Record<string, string> = {};
      if (trimmedLabel.length < 2) {
        nextFieldErrors.label = "Enter a label.";
      }
      if (Object.keys(nextFieldErrors).length) {
        setCreateFieldErrors(nextFieldErrors);
        return;
      }

      const method: CredentialClaimMethod = effectiveDomain ? "domain_email" : "self_attested";
      const payload = {
        type: claimType,
        label: trimmedLabel,
        method,
        domain: effectiveDomain || undefined,
        licenseState: isLicense ? licenseState.trim() || undefined : undefined,
        licenseNumber: isLicense ? licenseNumber.trim() || undefined : undefined
      } satisfies CreateCredentialClaimInput;

      setCreating(true);
      try {
        const claim = await createCredentialClaim(payload);
        setClaims((prev) => [claim, ...prev]);
        setLabel("");
        setDomain("");
        setLicenseState("");
        setLicenseNumber("");
        showToast("Credential added.", "success");
      } catch (error) {
        if (error instanceof HttpError && error.response.status === 404) {
          setFeatureUnavailable(true);
          setCreateError("Credentials are not available yet.");
          return;
        }
        const envelope = await readErrorEnvelope(error);
        logRequestId("credential_create", resolveRequestId(error, envelope));
        const fieldErrors = normalizeFieldErrors(envelope?.details?.fields);
        if (Object.keys(fieldErrors).length) {
          setCreateFieldErrors(fieldErrors);
        }
        setCreateError(envelope?.message ?? "Could not add credential.");
      } finally {
        setCreating(false);
      }
    },
    [
      claimType,
      domain,
      featureUnavailable,
      isLicense,
      label,
      licenseNumber,
      licenseState,
      showToast
    ],
  );

  const handleDelete = useCallback(
    async (claim: CredentialClaim) => {
      if (featureUnavailable) return;
      const confirmed = window.confirm(`Remove "${claim.label}"?`);
      if (!confirmed) return;
      setDeleting((prev) => ({ ...prev, [claim.id]: true }));
      try {
        await deleteCredentialClaim(claim.id);
        setClaims((prev) => prev.filter((item) => item.id !== claim.id));
        showToast("Credential removed.", "info");
      } catch (error) {
        if (error instanceof HttpError && error.response.status === 404) {
          setFeatureUnavailable(true);
          showToast("Credentials are not available yet.", "error");
          return;
        }
        const envelope = await readErrorEnvelope(error);
        logRequestId("credential_delete", resolveRequestId(error, envelope));
        showToast(envelope?.message ?? "Could not remove credential.", "error");
      } finally {
        setDeleting((prev) => ({ ...prev, [claim.id]: false }));
      }
    },
    [featureUnavailable, showToast],
  );

  const handleSendVerify = useCallback(
    async (claim: CredentialClaim) => {
      if (featureUnavailable) return;
      const email = (verificationEmails[claim.id] ?? "").trim();
      if (!email) {
        setClaimErrors((prev) => ({ ...prev, [claim.id]: "Enter a work or school email address." }));
        return;
      }
      setClaimErrors((prev) => ({ ...prev, [claim.id]: "" }));
      setSending((prev) => ({ ...prev, [claim.id]: true }));
      try {
        const response = await sendCredentialVerification(claim.id, email);
        if (response.alreadyVerified) {
          showToast("Already verified.", "success");
        } else {
          showToast("Verification email sent.", "success");
        }
        void loadClaims({ silent: true });
      } catch (error) {
        if (error instanceof HttpError && error.response.status === 404) {
          setFeatureUnavailable(true);
          showToast("Credentials are not available yet.", "error");
          return;
        }
        const envelope = await readErrorEnvelope(error);
        logRequestId("credential_verify", resolveRequestId(error, envelope));
        const fieldErrors = normalizeFieldErrors(envelope?.details?.fields);
        const retryMessage = resolveRetryMessage(envelope?.details?.retryInMs);
        const message =
          fieldErrors.email ??
          retryMessage ??
          envelope?.message ??
          "Could not send verification email.";
        setClaimErrors((prev) => ({ ...prev, [claim.id]: message }));
      } finally {
        setSending((prev) => ({ ...prev, [claim.id]: false }));
      }
    },
    [featureUnavailable, loadClaims, showToast, verificationEmails],
  );

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
        <header className="space-y-3">
          <Link
            to="/dashboard"
            className="inline-flex text-xs font-semibold uppercase tracking-widest text-slate-400 hover:text-slate-500"
          >
            Back to dashboard
          </Link>
          <div>
            <h1 className="text-3xl font-semibold text-slate-900">Trust & Credentials</h1>
            <p className="mt-2 text-sm text-slate-600">
              Add optional credentials to build trust. Verified badges confirm access to an email domain, not employment
              or enrollment.
            </p>
          </div>
        </header>

        {featureUnavailable ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Self-serve credentials are unavailable in this environment.</h2>
            <p className="mt-2 text-sm text-slate-600">
              If you need a manual trust review for work, school, or licensing context, contact support and we can review it outside the self-serve flow.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href="mailto:support@verami.app?subject=Enable%20Trust%20Credentials"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"
              >
                Contact support
              </a>
              <Link
                to="/dashboard/settings"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400"
              >
                Back to settings
              </Link>
            </div>
          </section>
        ) : null}

        {!featureUnavailable ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-900">Add a credential</h2>
            <p className="mt-1 text-sm text-slate-600">
              Share education, employer, or license credentials. Add a domain to unlock email verification.
            </p>
            <form className="mt-4 space-y-4" onSubmit={handleCreate}>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm text-slate-600">
                  Credential type
                  <select
                    className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
                    value={claimType}
                    onChange={(event) => setClaimType(event.target.value as CredentialClaimType)}
                  >
                    <option value="education">Education</option>
                    <option value="employer">Employer</option>
                    <option value="license">License</option>
                  </select>
                </label>
                <label className="text-sm text-slate-600">
                  Label
                  <input
                    type="text"
                    className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
                    value={label}
                    onChange={(event) => setLabel(event.target.value)}
                    placeholder={placeholderLabel}
                  />
                  {createFieldErrors.label ? (
                    <span className="mt-1 block text-xs text-rose-600">{createFieldErrors.label}</span>
                  ) : null}
                </label>
              </div>

              {!isLicense ? (
                <label className="text-sm text-slate-600">
                  School or company domain (optional)
                  <input
                    type="text"
                    className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
                    value={domain}
                    onChange={(event) => setDomain(event.target.value)}
                    placeholder="example.edu or employer.com"
                  />
                  {createFieldErrors.domain ? (
                    <span className="mt-1 block text-xs text-rose-600">{createFieldErrors.domain}</span>
                  ) : (
                    <span className="mt-1 block text-xs text-slate-500">
                      Domain verification confirms you control an email at that domain.
                    </span>
                  )}
                </label>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm text-slate-600">
                    License state (optional)
                    <input
                      type="text"
                      className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
                      value={licenseState}
                      onChange={(event) => setLicenseState(event.target.value)}
                      placeholder="TX"
                    />
                  </label>
                  <label className="text-sm text-slate-600">
                    License number (optional)
                    <input
                      type="text"
                      className="mt-1 w-full rounded-md border border-slate-300 p-2 text-sm"
                      value={licenseNumber}
                      onChange={(event) => setLicenseNumber(event.target.value)}
                      placeholder="123456"
                    />
                  </label>
                </div>
              )}

              {createError ? <p className="text-sm text-rose-600">{createError}</p> : null}

              <button
                type="submit"
                className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-70"
                disabled={creating}
              >
                {creating ? "Adding..." : "Add credential"}
              </button>
            </form>
          </section>
        ) : null}

        {!featureUnavailable ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Your credentials</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Verified badges appear only after you confirm the email domain.
                </p>
              </div>
              {loading ? (
                <span className="text-xs text-slate-400">Loading...</span>
              ) : null}
            </div>

            {loadError ? <p className="mt-3 text-sm text-rose-600">{loadError}</p> : null}

            {!loading && claims.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">No credentials yet.</p>
            ) : null}

            <div className="mt-4 space-y-4">
              {claims.map((claim) => {
                const statusLabel = STATUS_LABELS[claim.status] ?? claim.status;
                const statusStyle = STATUS_STYLES[claim.status] ?? STATUS_STYLES.unverified;
                const methodLabel = METHOD_LABELS[claim.method];
                const typeLabel = TYPE_LABELS[claim.type];
                const canVerify =
                  claim.method === "domain_email" &&
                  claim.status !== "verified" &&
                  claim.status !== "rejected";
                const sentAt = formatDate(claim.verificationEmailSentAt);
                const verifiedAt = formatDate(claim.verifiedAt);

                return (
                  <div key={claim.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{typeLabel}</p>
                        <h3 className="text-lg font-semibold text-slate-900">{claim.label}</h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ${statusStyle}`}
                          title={claim.status === "verified" ? VERIFIED_TOOLTIP : undefined}
                        >
                          {statusLabel}
                        </span>
                        {claim.method === "self_attested" ? (
                          <span className="inline-flex items-center rounded-full bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
                            Self-claimed
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-3 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
                      {claim.domain ? (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Domain</p>
                          <p className="mt-1 text-sm text-slate-700">{claim.domain}</p>
                        </div>
                      ) : null}
                      {claim.type === "license" ? (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">License</p>
                          <p className="mt-1 text-sm text-slate-700">
                            {[claim.licenseState, claim.licenseNumber].filter(Boolean).join(" ") || "Self-claimed"}
                          </p>
                        </div>
                      ) : null}
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Method</p>
                        <p className="mt-1 text-sm text-slate-700">{methodLabel}</p>
                      </div>
                      {verifiedAt ? (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Verified</p>
                          <p className="mt-1 text-sm text-slate-700">{verifiedAt}</p>
                        </div>
                      ) : null}
                    </div>

                    {claim.status === "pending" && claim.verificationEmail ? (
                      <p className="mt-3 text-xs text-slate-500">
                        Verification email sent to {claim.verificationEmail}
                        {sentAt ? ` on ${sentAt}.` : "."}
                      </p>
                    ) : null}

                    {canVerify ? (
                      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Verify this claim</p>
                        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                          <input
                            type="email"
                            className="w-full rounded-md border border-slate-300 p-2 text-sm"
                            value={verificationEmails[claim.id] ?? claim.verificationEmail ?? ""}
                            onChange={(event) =>
                              setVerificationEmails((prev) => ({ ...prev, [claim.id]: event.target.value }))
                            }
                            placeholder={`you@${claim.domain ?? "domain.com"}`}
                          />
                          <button
                            type="button"
                            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={() => void handleSendVerify(claim)}
                            disabled={Boolean(sending[claim.id])}
                          >
                            {sending[claim.id]
                              ? "Sending..."
                              : claim.status === "pending"
                              ? "Resend email"
                              : "Send verification"}
                          </button>
                        </div>
                        {claimErrors[claim.id] ? (
                          <p className="mt-2 text-xs text-rose-600">{claimErrors[claim.id]}</p>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="mt-4 flex items-center justify-end">
                      <button
                        type="button"
                        className="text-xs font-semibold uppercase tracking-wide text-rose-600 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => void handleDelete(claim)}
                        disabled={Boolean(deleting[claim.id])}
                      >
                        {deleting[claim.id] ? "Removing..." : "Remove"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>
      {toast ? <Toast message={toast.message} variant={toast.variant} onClose={dismissToast} /> : null}
    </main>
  );
}
