import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useAuthSession } from "../../hooks/useAuthSession";
import { fetchIntakeStatus, type IntakeStatus } from "../../api/intakeStatus";
import { clearLocalIntakeDraft, clearLocalIntakeStatus } from "../../api/intakeStorage";
import { createReferralInvite, fetchReferralSummary, type ReferralSummary } from "../../api/referrals";

export function DashboardPage() {
  const navigate = useNavigate();
  const { session, loading, signOut } = useAuthSession();
  const [error, setError] = useState<string | null>(null);
  const [intakeStatus, setIntakeStatus] = useState<IntakeStatus | null>(null);
  const [intakeLoading, setIntakeLoading] = useState(false);
  const [referralSummary, setReferralSummary] = useState<ReferralSummary | null>(null);
  const [referralLoading, setReferralLoading] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);
  const userId = session?.user?.id ?? null;
  const sessionEmail = session?.user?.email ?? null;

  useEffect(() => {
    if (!userId && !sessionEmail) {
      return;
    }
    let active = true;
    const loadStatus = async () => {
      setIntakeLoading(true);
      try {
        const status = await fetchIntakeStatus({
          userId,
          email: sessionEmail,
        });
        if (active) {
          setIntakeStatus(status);
        }
      } catch (err) {
        console.error("Failed to load intake status", err);
      } finally {
        if (active) {
          setIntakeLoading(false);
        }
      }
    };
    void loadStatus();
    return () => {
      active = false;
    };
  }, [sessionEmail, userId]);

  useEffect(() => {
    if (!userId && !sessionEmail) {
      return;
    }
    let active = true;
    const loadReferralSummary = async () => {
      setReferralLoading(true);
      setReferralError(null);
      try {
        const summary = await fetchReferralSummary();
        if (active) {
          setReferralSummary(summary);
        }
      } catch (err) {
        console.error("Failed to load referral summary", err);
        if (active) {
          setReferralError("We could not load referral credits right now.");
        }
      } finally {
        if (active) {
          setReferralLoading(false);
        }
      }
    };
    void loadReferralSummary();
    return () => {
      active = false;
    };
  }, [sessionEmail, userId]);

  const userName = useMemo(() => session?.user?.name ?? session?.user?.email ?? "Member", [session]);
  const userEmail = useMemo(() => sessionEmail ?? "No email on file", [sessionEmail]);
  const avatarUrl = session?.user?.image ?? null;
  const inviteUrl = referralSummary?.inviteUrl ?? null;
  const inviteToken = referralSummary?.inviteToken ?? null;
  const referralConfig = referralSummary?.config ?? null;
  const membershipActiveUntil = referralSummary?.membershipActiveUntil ?? null;
  const membershipStatus = referralSummary?.membershipStatus ?? null;
  const referralCounts = referralSummary?.counts ?? null;
  const referralCapRemaining = referralSummary?.capRemaining ?? 0;
  const qualifiedReferrals = referralCounts?.qualified ?? 0;
  const referralCapTotal = referralCapRemaining + qualifiedReferrals;
  const referralProgress = referralCapTotal > 0 ? Math.min((qualifiedReferrals / referralCapTotal) * 100, 100) : 0;

  const handleGenerateInvite = async () => {
    setInviteBusy(true);
    setReferralError(null);
    try {
      const result = await createReferralInvite();
      setReferralSummary((prev) => {
        if (!prev) {
          return prev;
        }
        return {
          ...prev,
          inviteToken: result.inviteToken,
          inviteUrl: result.inviteUrl,
        };
      });
    } catch (err) {
      console.error("Invite generation failed", err);
      setReferralError("We could not generate an invite link. Try again.");
    } finally {
      setInviteBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 2000);
    } catch (err) {
      console.error("Copy failed", err);
      setReferralError("We could not copy the invite link.");
    }
  };

  const handleSignOut = async () => {
    setError(null);
    try {
      await signOut("/login");
    } catch (err) {
      console.error("Sign out failed", err);
      setError("We could not sign you out. Please retry.");
    }
  };

  const handleContinue = () => {
    const nextPath = intakeStatus?.nextStepPath ?? "/intake/account";
    navigate(nextPath);
  };

  const handleRestart = () => {
    clearLocalIntakeDraft(userId, sessionEmail);
    clearLocalIntakeStatus(userId, sessionEmail);
    navigate("/intake/account");
  };

  const handleCredentials = () => {
    navigate("/settings/credentials");
  };

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <div className="rounded-2xl bg-white px-6 py-4 shadow-md">
          <p className="text-sm text-slate-600">Loading your dashboard...</p>
        </div>
      </main>
    );
  }

  if (!session?.user) {
    return null;
  }

  const progressPercent = intakeStatus?.progressPercent ?? 0;
  const statusLabel = intakeStatus?.statusLabel ?? "Not started";
  const membershipUntilLabel = membershipActiveUntil
    ? new Date(membershipActiveUntil).toLocaleDateString()
    : null;
  const monthsEarned = referralSummary?.monthsEarned ?? 0;
  const foundingMonths = referralConfig?.foundingMonths ?? 0;
  const referralMonths = referralConfig?.referralMonths ?? 0;
  const annualCap = referralConfig?.annualReferralCap ?? 0;

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10">
      <div className="mx-auto w-full max-w-3xl rounded-3xl bg-white p-8 shadow-xl sm:p-12">
        <div className="flex flex-wrap items-center gap-4">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="h-14 w-14 rounded-full object-cover" />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-900 text-lg font-semibold text-white">
              {(userName || "V").trim().charAt(0).toUpperCase()}
            </div>
          )}
          <div className="space-y-2">
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Signed in
            </span>
            <h1 className="text-3xl font-semibold text-slate-900">Welcome, {userName}</h1>
            <p className="text-sm text-slate-500">You are signed in with {userEmail}.</p>
          </div>
        </div>

        <div className="mt-8 rounded-2xl border border-slate-200 bg-slate-50 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Intake status</p>
              <p className="text-lg font-semibold text-slate-900">{statusLabel}</p>
              <p className="text-sm text-slate-500">{progressPercent}% complete</p>
            </div>
            {intakeLoading && <p className="text-xs text-slate-400">Refreshing progress...</p>}
          </div>
          <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white">
            <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>

        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Founding membership</p>
              <p className="text-lg font-semibold text-slate-900">
                {referralSummary?.accepted ? "You’re a founding member" : "Unlock founding credits"}
              </p>
              <p className="text-sm text-slate-500">
                {referralSummary?.accepted
                  ? `You earned ${foundingMonths} free months for completing verification.`
                  : "Finish intake + verification to unlock free months."}
              </p>
            </div>
            <div className="rounded-full bg-indigo-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-indigo-700">
              {membershipStatus === "ACTIVE" ? "Membership active" : "Membership pending"}
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Credits earned</p>
              <p className="text-2xl font-semibold text-slate-900">{monthsEarned} months</p>
              <p className="text-sm text-slate-500">
                {membershipUntilLabel ? `Active until ${membershipUntilLabel}` : "No active credits yet."}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Referral progress</p>
              <p className="text-2xl font-semibold text-slate-900">{qualifiedReferrals} qualified</p>
              <p className="text-sm text-slate-500">
                {referralMonths > 0
                  ? `Each qualified referral earns ${referralMonths} month. Cap: ${annualCap} months/year.`
                  : "Referrals unlock additional months."}
              </p>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white">
                <div className="h-2 rounded-full bg-indigo-500" style={{ width: `${referralProgress}%` }} />
              </div>
              <p className="mt-2 text-xs text-slate-400">
                {referralCapRemaining} months remaining before you hit the annual cap.
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="rounded-xl border border-slate-200 p-4">
              <p className="text-sm font-semibold text-slate-900">Share your invite</p>
              <p className="text-xs text-slate-500">
                Credits apply after your friend completes verification and becomes active.
              </p>
              <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                <input
                  type="text"
                  readOnly
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700"
                  value={inviteUrl ?? ""}
                  placeholder="Generate your invite link"
                />
                <button
                  type="button"
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-slate-300"
                  onClick={() => void handleCopyInvite()}
                  disabled={!inviteUrl}
                >
                  {inviteCopied ? "Copied" : "Copy link"}
                </button>
              </div>
              {!inviteUrl && (
                <button
                  type="button"
                  className="mt-3 w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-black"
                  onClick={() => void handleGenerateInvite()}
                  disabled={inviteBusy}
                >
                  {inviteBusy ? "Generating..." : "Generate invite link"}
                </button>
              )}
              {inviteToken && (
                <p className="mt-2 text-xs text-slate-400">Invite code: {inviteToken}</p>
              )}
              {referralLoading && <p className="mt-2 text-xs text-slate-400">Refreshing referrals...</p>}
              {referralError && <p className="mt-2 text-xs text-rose-600">{referralError}</p>}
            </div>
            <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4">
              {inviteUrl ? (
                <QRCodeSVG value={inviteUrl} size={140} bgColor="#F8FAFC" fgColor="#111827" />
              ) : (
                <p className="text-xs text-slate-400">Generate a link to show a QR code.</p>
              )}
            </div>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <button
            type="button"
            className="rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-black"
            onClick={handleContinue}
          >
            Continue intake
          </button>
          <button
            type="button"
            className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-300"
            onClick={handleRestart}
          >
            Restart intake
          </button>
          <button
            type="button"
            className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-300"
            onClick={handleCredentials}
          >
            Trust & Credentials
          </button>
          <button
            type="button"
            className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm font-semibold text-rose-600 transition hover:border-rose-300"
            onClick={() => void handleSignOut()}
          >
            Sign out
          </button>
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </div>
      </div>
    </main>
  );
}
