import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  confirmMatchChat,
  fetchMatchChatMessages,
  sendMatchChatMessage,
  type MatchChatMessage,
  type MatchChatState,
} from "../api/matches";
import { JobSolicitationModal } from "./JobSolicitationModal";
import { SafetyToolsCard } from "./SafetyToolsCard";
import { submitReport } from "../api/reports";
import { submitSafetySignalFeedback } from "../api/safety";
import { MatchJourneyCard } from "./member/MatchJourneyCard";
import { MatchNextStepCard } from "./member/MatchNextStepCard";
import { buildChemistryRerankCardSummary } from "../lib/chemistryRerank";
import { buildMatchJourneyModel } from "../lib/matchJourney";

// GET /v1/matches/chat/messages has no route limit of its own; it shares the backend's global
// per-IP budget (1000 requests / 15 minutes) with every other API call, and the results page can
// show many open chats at once. Each card therefore refreshes at most once a minute on its timer,
// and a focus/visibility refresh is skipped if the card made a request within the last 30 seconds.
export const CHAT_REFRESH_INTERVAL_MS = 60_000;
const CHAT_REFRESH_MIN_GAP_MS = 30_000;

export type MatchCardProps = {
  viewerEmail: string;
  viewerVerificationLevel?: number;
  viewerVerificationNextSteps?: string[];
  item: {
    id: string;
    reasons: string[];
    conflicts: string[];
    whyYoureSeeingThis?: string[];
    safeProfileSummary: {
      displayName?: string;
      city?: string;
      photoVerified?: boolean;
      verifiedLane?: boolean;
    };
    chemistryRerank?: {
      eligible: boolean;
      applied: boolean;
      state: "inactive" | "eligible" | "applied";
      reason:
        | "feature_disabled"
        | "control"
        | "not_available"
        | "low_signal"
        | "outside_window"
        | "applied";
      confidenceBucket: "medium" | "high" | null;
      boostBand: "none" | "small" | "medium";
    };
    compatibility?: {
      vector?: Array<{
        id: string;
        label: string;
        type: "FOUNDATIONAL" | "PROCESS" | string;
        status: "STRONG" | "GOOD" | "MIXED" | "WATCH" | "UNKNOWN" | string;
        explanation: string;
      }>;
      foundationalFit?: {
        mismatches?: string[];
        notes?: string[];
      };
    } | null;
    explanations?: {
      personaNarrative?: string;
      personaReasons?: string[];
      personaConflicts?: string[];
    };
    chat?: MatchChatState | null;
  };
};

function formatTimestamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function statusChipClasses(status: string): string {
  const normalized = status.trim().toUpperCase();
  if (normalized === "STRONG") {
    return "bg-emerald-100 text-emerald-800";
  }
  if (normalized === "GOOD") {
    return "bg-cyan-100 text-cyan-800";
  }
  if (normalized === "MIXED") {
    return "bg-amber-100 text-amber-800";
  }
  if (normalized === "WATCH") {
    return "bg-rose-100 text-rose-800";
  }
  return "bg-slate-100 text-slate-700";
}

function compatibilityTypeLabel(type: string): string {
  const normalized = type.trim().toUpperCase();
  if (normalized === "FOUNDATIONAL") {
    return "Foundational fit";
  }
  if (normalized === "PROCESS") {
    return "Process fit";
  }
  return "Compatibility";
}

function compatibilityStatusLabel(status: string): string {
  const normalized = status.trim().toUpperCase();
  if (normalized === "STRONG") {
    return "Strong alignment";
  }
  if (normalized === "GOOD") {
    return "Good alignment";
  }
  if (normalized === "MIXED") {
    return "Mixed signal";
  }
  if (normalized === "WATCH") {
    return "Worth discussing early";
  }
  return "Still forming";
}

export function MatchCard({
  item,
  viewerEmail,
  viewerVerificationLevel,
  viewerVerificationNextSteps,
}: MatchCardProps) {
  const [open, setOpen] = useState(false);
  const [chat, setChat] = useState<MatchChatState | null>(item.chat ?? null);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [messages, setMessages] = useState<MatchChatMessage[]>([]);
  const [messagesLoaded, setMessagesLoaded] = useState(false);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesLoadFailed, setMessagesLoadFailed] = useState(false);
  const [messagesLoadAttempt, setMessagesLoadAttempt] = useState(0);
  const [messageInput, setMessageInput] = useState("");
  const [sendBusy, setSendBusy] = useState(false);
  const [guardrailOpen, setGuardrailOpen] = useState(false);
  const [guardrailSignalId, setGuardrailSignalId] = useState<string | null>(null);
  const [guardrailMessage, setGuardrailMessage] = useState<string | null>(null);
  const [guardrailBusy, setGuardrailBusy] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("JOB_SOLICITATION");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const previousMatchIdRef = useRef<string | null>(item.chat?.matchId ?? null);
  const lastMessagesRequestAtRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  // Messages this member sent that a refresh response may not include yet (it was answered before
  // the send landed). Kept until the server returns them, so a refresh never drops them.
  const sentMessagesRef = useRef<MatchChatMessage[]>([]);

  useEffect(() => {
    const nextChat = item.chat ?? null;
    const nextMatchId = nextChat?.matchId ?? null;
    const previousMatchId = previousMatchIdRef.current;

    setChat(nextChat);

    if (nextMatchId !== previousMatchId) {
      setMessages([]);
      setMessagesLoaded(false);
      setMessagesLoading(false);
      setMessagesLoadFailed(false);
      sentMessagesRef.current = [];
      previousMatchIdRef.current = nextMatchId;
    }
  }, [item.id, item.chat]);

  useEffect(() => {
    if (!chat?.matchId || !chat.canChat) {
      return;
    }
    if (messagesLoaded) {
      return;
    }
    // `messagesLoading` is deliberately not a dependency: toggling it would re-run this effect,
    // cancel the in-flight request, and leave the chat stuck on "Loading messages...".
    // A failed load leaves `messagesLoaded` false without changing any dependency, so it does not
    // trigger an automatic refetch loop; only "Try again" (`messagesLoadAttempt`) loads again.
    let cancelled = false;
    setMessagesLoading(true);
    setMessagesLoadFailed(false);
    setChatError(null);
    lastMessagesRequestAtRef.current = Date.now();
    fetchMatchChatMessages(viewerEmail, chat.matchId)
      .then((response) => {
        if (cancelled) return;
        const list = response.messages;
        const last = list.length ? list[list.length - 1] : null;
        setChat({
          ...response.chat,
          lastMessage: last
            ? { body: last.body, senderId: last.senderId, createdAt: last.createdAt }
            : null,
        });
        setMessages(list);
        setMessagesLoaded(true);
        setMessagesLoading(false);
      })
      .catch((error) => {
        console.error("chat messages load failed", error);
        if (cancelled) return;
        setChatError("Could not load chat messages. Try again.");
        setMessagesLoadFailed(true);
        setMessagesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [chat?.matchId, chat?.canChat, viewerEmail, messagesLoaded, messagesLoadAttempt]);

  useEffect(() => {
    const matchId = chat?.matchId;
    if (!matchId || !chat.canChat || !messagesLoaded) {
      return;
    }
    // Background refresh: never shows the loading placeholder or an error, and keeps one request
    // in flight per card at most.
    let cancelled = false;
    const refresh = () => {
      if (document.visibilityState === "hidden" || refreshInFlightRef.current) return;
      if (Date.now() - lastMessagesRequestAtRef.current < CHAT_REFRESH_MIN_GAP_MS) return;
      refreshInFlightRef.current = true;
      lastMessagesRequestAtRef.current = Date.now();
      fetchMatchChatMessages(viewerEmail, matchId)
        .then((response) => {
          if (cancelled) return;
          const serverIds = new Set(response.messages.map((message) => message.id));
          sentMessagesRef.current = sentMessagesRef.current.filter((message) => !serverIds.has(message.id));
          const list = [...response.messages, ...sentMessagesRef.current];
          const last = list.length ? list[list.length - 1] : null;
          setChat({
            ...response.chat,
            lastMessage: last
              ? { body: last.body, senderId: last.senderId, createdAt: last.createdAt }
              : null,
          });
          // Keep the same array when nothing new arrived so the scroll-to-end effect does not fire.
          setMessages((prev) =>
            prev.length === list.length && prev.every((message, index) => message.id === list[index].id)
              ? prev
              : list,
          );
        })
        .catch((error) => {
          console.error("chat messages refresh failed", error);
        })
        .finally(() => {
          refreshInFlightRef.current = false;
        });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };
    const intervalId = window.setInterval(refresh, CHAT_REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", refresh);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", refresh);
    };
  }, [chat?.matchId, chat?.canChat, viewerEmail, messagesLoaded]);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  const updateConsent = useCallback(
    async (confirm: boolean) => {
      if (chatBusy) return;
      setChatBusy(true);
      setChatError(null);
      try {
        const newChat = await confirmMatchChat(viewerEmail, item.id, { confirm });
        setChat({
          ...newChat,
          lastMessage: chat?.lastMessage ?? null,
        });
        if (!newChat.canChat) {
          setMessages([]);
          setMessagesLoaded(false);
        } else {
          setMessagesLoaded(false);
        }
      } catch (error) {
        console.error("chat consent failed", error);
        setChatError(confirm ? "Could not confirm chat right now." : "Could not update chat preference.");
      } finally {
        setChatBusy(false);
      }
    },
    [chat?.lastMessage, chatBusy, item.id, viewerEmail],
  );

  const handleSend = useCallback(async () => {
    if (!chat?.matchId || !chat.canChat) {
      return;
    }
    const trimmed = messageInput.trim();
    if (!trimmed || sendBusy) {
      return;
    }
    setSendBusy(true);
    setChatError(null);
    try {
      const response = await sendMatchChatMessage(viewerEmail, chat.matchId, trimmed);
      if (!response.ok) {
        if (
          response.code === "MESSAGE_NEEDS_EDIT_SOLICITATION" ||
          response.code === "MESSAGE_BLOCKED_OUTBOUND_LINKS" ||
          response.code === "MESSAGE_NEEDS_EDIT_JOB_SOLICITATION"
        ) {
          setGuardrailSignalId(response.signalId ?? null);
          setGuardrailMessage(response.userMessage ?? null);
          setGuardrailOpen(true);
          return;
        }
        if (
          response.code === "MESSAGING_COOLDOWN_SOLICITATION" ||
          response.code === "MESSAGING_COOLDOWN_JOB_SOLICITATION"
        ) {
          const retry =
            typeof response.retryAfterSeconds === "number" && response.retryAfterSeconds > 0
              ? ` Try again in about ${Math.ceil(response.retryAfterSeconds / 60)} minutes.`
              : "";
          setChatError(`Messaging is temporarily restricted due to repeated job solicitation attempts.${retry}`);
          return;
        }
        setChatError("Could not send message. Try again.");
        return;
      }
      sentMessagesRef.current = [...sentMessagesRef.current, response.message];
      setMessages((prev) => [...prev, response.message]);
      setMessageInput("");
      setChat((prev) =>
        prev
          ? {
              ...prev,
              lastMessage: {
                body: response.message.body,
                senderId: response.message.senderId,
                createdAt: response.message.createdAt,
              },
            }
          : prev,
      );
    } catch (error) {
      console.error("chat message send failed", error);
      setChatError("Could not send message. Try again.");
    } finally {
      setSendBusy(false);
    }
  }, [chat?.matchId, chat?.canChat, messageInput, sendBusy, viewerEmail]);

  const chatStatus = useMemo(() => {
    if (!chat) {
      return "Let us know when you are ready to connect.";
    }
    if (chat.canChat) {
      return "You are both ready — say hello!";
    }
    if (chat.youConfirmed && !chat.themConfirmed) {
      return "You are ready. Waiting for them to confirm.";
    }
    if (!chat.youConfirmed && chat.themConfirmed) {
      return "They are ready. Confirm to unlock chat.";
    }
    return "Confirm to request a chat.";
  }, [chat]);

  const name = item.safeProfileSummary.displayName ?? "Potential match";
  const city = item.safeProfileSummary.city;
  const inVerifiedLane = item.safeProfileSummary.verifiedLane === true;
  const viewerVerificationKnown = typeof viewerVerificationLevel === "number";
  const viewerPhotoVerified = viewerVerificationKnown && viewerVerificationLevel >= 2;
  const matchPhotoVerified = item.safeProfileSummary.photoVerified === true;
  const nextSteps = new Set(viewerVerificationNextSteps ?? []);
  const requiresPhoneVerification = nextSteps.has("verify_phone");
  const requiresPhotoVerification = nextSteps.has("verify_selfie");
  const requiresIdentityVerification =
    requiresPhoneVerification || requiresPhotoVerification || (viewerVerificationKnown && viewerVerificationLevel < 2);

  const trustBanner = requiresIdentityVerification
    ? requiresPhoneVerification && requiresPhotoVerification
      ? {
          tone: "warning",
          message: "Complete phone + photo verification to unlock chat.",
          actionLabel: "Verify now",
          actionHref: "/intake/account",
        }
      : requiresPhoneVerification
        ? {
            tone: "warning",
            message: "Complete phone verification to unlock chat.",
            actionLabel: "Verify now",
            actionHref: "/intake/account",
          }
        : {
            tone: "warning",
            message: "Complete photo verification to unlock chat.",
            actionLabel: "Verify now",
            actionHref: "/intake/media",
          }
    : viewerPhotoVerified && matchPhotoVerified
      ? {
          tone: "success",
          message: "Both users are photo-verified.",
        }
      : null;
  const trustBannerClassName =
    trustBanner?.tone === "warning"
      ? "border-amber-200 bg-amber-50 text-amber-700"
      : "border-emerald-200 bg-emerald-50 text-emerald-700";
  const lastOtherMessage = useMemo(
    () => [...messages].reverse().find((message) => !message.isYou) ?? null,
    [messages],
  );

  const canConfirm = !chat || !chat.youConfirmed;
  const canCancel = chat?.youConfirmed && !chat.canChat;
  const chatActionsDisabled = chatBusy || requiresIdentityVerification;
  const messageInputDisabled = sendBusy || requiresIdentityVerification;
  const whyYoureSeeingThis = (item.whyYoureSeeingThis ?? []).filter((value) => value.trim().length > 0);
  const compatibilityVector = item.compatibility?.vector ?? [];
  const foundationalMismatches = item.compatibility?.foundationalFit?.mismatches ?? [];
  const chemistrySummary = buildChemistryRerankCardSummary(item.chemistryRerank ?? null);
  const compatibilityPreview = compatibilityVector
    .filter((dimension) => dimension.status.trim().toUpperCase() !== "UNKNOWN")
    .slice(0, 4);
  const compatibilityStrengths = compatibilityPreview
    .filter((dimension) => {
      const status = dimension.status.trim().toUpperCase();
      return status === "STRONG" || status === "GOOD";
    })
    .map((dimension) => dimension.label);
  const compatibilityWatchouts = compatibilityPreview
    .filter((dimension) => {
      const status = dimension.status.trim().toUpperCase();
      return status === "MIXED" || status === "WATCH";
    })
    .map((dimension) => dimension.label);

  const handleReportProfile = useCallback(async () => {
    if (reportBusy) return;
    setReportBusy(true);
    setReportNotice(null);
    try {
      const response = await submitReport({
        targetType: "profile",
        targetId: item.id,
        reason: reportReason,
      });
      setReportNotice(
        response.reference ? `Report received. Reference: ${response.reference}.` : "Report received.",
      );
    } catch (error) {
      console.error("report profile failed", error);
      setReportNotice("Could not submit report.");
    } finally {
      setReportBusy(false);
    }
  }, [item.id, reportBusy, reportReason]);

  const handleReportLastMessage = useCallback(async () => {
    if (reportBusy || !lastOtherMessage) return;
    setReportBusy(true);
    setReportNotice(null);
    try {
      const response = await submitReport({
        targetType: "message",
        targetId: lastOtherMessage.id,
        reason: reportReason,
      });
      setReportNotice(
        response.reference ? `Report received. Reference: ${response.reference}.` : "Report received.",
      );
    } catch (error) {
      console.error("report message failed", error);
      setReportNotice("Could not submit report.");
    } finally {
      setReportBusy(false);
    }
  }, [lastOtherMessage, reportBusy, reportReason]);

  const matchJourney = useMemo(
    () =>
      buildMatchJourneyModel({
        partnerName: name,
        matchId: chat?.matchId ?? null,
        verification:
          viewerVerificationKnown || viewerVerificationNextSteps?.length
            ? {
                phoneVerified: !requiresPhoneVerification,
                selfieStatus: requiresPhotoVerification ? "pending" : "approved",
              }
            : null,
        chat:
          chat != null
            ? {
                youConfirmed: chat.youConfirmed,
                themConfirmed: chat.themConfirmed,
                canChat: chat.canChat,
                windowClosed: chat.windowClosed,
              }
            : null,
        thread: {
          status: chat?.canChat ? "chat_open" : "chat_pending",
          introWindowClosed: chat?.windowClosed ?? false,
          unread: false,
          hasMessages: Boolean(messages.length || chat?.lastMessage),
          planningEligible: Boolean(chat?.canChat && chat?.lastMessage && !chat.windowClosed),
          lastActivityAt: chat?.lastMessage?.createdAt ?? chat?.chatOpenedAt ?? null,
        },
        messages: messagesLoaded ? messages : null,
        paths: {
          matches: "/results",
        },
      }),
    [
      chat,
      messages,
      messagesLoaded,
      name,
      requiresPhoneVerification,
      requiresPhotoVerification,
      viewerVerificationKnown,
      viewerVerificationNextSteps,
    ],
  );

  return (
    <article
      className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:shadow-md focus-within:border-brand-500 focus-within:shadow-lg"
      tabIndex={-1}
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold text-slate-900">{name}</h3>
            {inVerifiedLane ? (
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
                Verified lane
              </span>
            ) : null}
            {matchPhotoVerified ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                Photo Verified
              </span>
            ) : null}
          </div>
          {city && <p className="text-sm text-slate-600">Based in {city}</p>}
        </div>
        <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700">Curated match</span>
      </header>

      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex items-center gap-2 self-start rounded-md border border-slate-300 px-3 py-1 text-sm font-medium text-slate-700 transition hover:border-brand-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        aria-expanded={open}
        aria-controls={"match-" + item.id + "-details"}
      >
        Why this match
        <span aria-hidden>{open ? "Hide" : "Show"}</span>
      </button>

      <MatchJourneyCard model={matchJourney} compact />
      {matchJourney.planningState !== "new_intro" ? (
        <MatchNextStepCard model={matchJourney} className="bg-slate-50" showPrimaryAction={false} />
      ) : null}

      {open ? (
        <div id={"match-" + item.id + "-details"} className="space-y-3" aria-live="polite">
          <section>
            <h4 className="text-sm font-semibold text-slate-800">Why you&apos;re seeing this</h4>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {whyYoureSeeingThis.length ? whyYoureSeeingThis.map((reason) => <li key={reason}>{reason}</li>) : <li>Aligned preferences and profile signals.</li>}
            </ul>
          </section>
          {chemistrySummary ? (
            <section>
              <h4 className="text-sm font-semibold text-slate-800">{chemistrySummary.title}</h4>
              <p className="mt-1 text-sm text-slate-700">{chemistrySummary.detail}</p>
            </section>
          ) : null}
          {compatibilityVector.length ? (
            <section>
              <h4 className="text-sm font-semibold text-slate-800">Compatibility snapshot</h4>
              <p className="mt-1 text-sm text-slate-700">
                {compatibilityStrengths.length
                  ? `Strongest early fit: ${compatibilityStrengths.join(", ")}.`
                  : "This match is still forming, so treat the fit as directional rather than settled."}
              </p>
              {compatibilityWatchouts.length ? (
                <p className="mt-1 text-sm text-slate-700">
                  Worth discussing early: {compatibilityWatchouts.join(", ")}.
                </p>
              ) : null}
              {compatibilityPreview.length ? (
                <div className="mt-3 space-y-2">
                  {compatibilityPreview.map((dimension) => (
                    <div key={dimension.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{dimension.label}</p>
                          <p className="text-xs text-slate-500">
                            {compatibilityTypeLabel(dimension.type)} · {compatibilityStatusLabel(dimension.status)}
                          </p>
                        </div>
                        <span
                          className={["rounded-full px-2 py-0.5 text-xs font-semibold", statusChipClasses(dimension.status)].join(" ")}
                        >
                          {compatibilityStatusLabel(dimension.status)}
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-slate-600">{dimension.explanation}</p>
                    </div>
                  ))}
                </div>
              ) : null}
              {foundationalMismatches.length ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-rose-700">
                  {foundationalMismatches.slice(0, 2).map((mismatch) => (
                    <li key={mismatch}>Explicit preference mismatch: {mismatch}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
          <section>
            <h4 className="text-sm font-semibold text-slate-800">Reasons</h4>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {item.reasons.length ? item.reasons.map((reason) => <li key={reason}>{reason}</li>) : <li>No stored reasons yet.</li>}
            </ul>
          </section>
          <section>
            <h4 className="text-sm font-semibold text-slate-800">Conflicts</h4>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {item.conflicts.length ? item.conflicts.map((conflict) => <li key={conflict}>{conflict}</li>) : <li>No conflicts flagged.</li>}
            </ul>
          </section>
        </div>
      ) : null}

      <SafetyToolsCard
        description="Report the profile before chat opens, report the latest incoming message if needed, or ask support for a manual block."
        reportReason={reportReason}
        reportBusy={reportBusy}
        reportNotice={reportNotice}
        canReportLastMessage={Boolean(lastOtherMessage)}
        onReportReasonChange={setReportReason}
        onReportProfile={() => void handleReportProfile()}
        onReportLastMessage={() => void handleReportLastMessage()}
      />

      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold text-slate-800">Chat readiness</h4>
              {matchPhotoVerified ? (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Photo Verified
                </span>
              ) : null}
            </div>
            <p className="text-sm text-slate-600">{chatStatus}</p>
          </div>
          {chat?.lastMessage ? (
            <span className="text-xs text-slate-500">
              Last message {formatTimestamp(chat.lastMessage.createdAt)}
            </span>
          ) : null}
        </div>

        {trustBanner ? (
          <div className={`rounded-md border px-3 py-2 text-xs font-medium ${trustBannerClassName}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{trustBanner.message}</span>
              {trustBanner.actionHref ? (
                <a
                  className="font-semibold underline underline-offset-2"
                  href={trustBanner.actionHref}
                >
                  {trustBanner.actionLabel}
                </a>
              ) : null}
            </div>
          </div>
        ) : null}

        {chatError ? (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {chatError}
            {messagesLoadFailed ? (
              <button
                type="button"
                className="ml-2 font-semibold underline underline-offset-2"
                onClick={() => setMessagesLoadAttempt((attempt) => attempt + 1)}
              >
                Try again
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {canConfirm ? (
            <button
              type="button"
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
              onClick={() => updateConsent(true)}
              disabled={chatActionsDisabled}
            >
              {chatBusy ? "Saving..." : "Confirm chat"}
            </button>
          ) : null}

          {canCancel ? (
            <button
              type="button"
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
              onClick={() => updateConsent(false)}
              disabled={chatActionsDisabled}
            >
              {chatBusy ? "Updating..." : "Cancel request"}
            </button>
          ) : null}
        </div>

        {chat && chat.canChat ? (
          <div className="space-y-3">
            <div className="max-h-64 overflow-y-auto rounded-md border border-slate-200 bg-white p-3">
              {messagesLoading ? (
                <p className="text-sm text-slate-500">Loading messages...</p>
              ) : messages.length ? (
                messages.map((message) => {
                  const alignmentClass = message.isYou ? "justify-end" : "justify-start";
                  const bubbleClass = message.isYou
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-800";
                  return (
                    <div
                      key={message.id}
                      className={["mb-2 flex", alignmentClass].join(" ")}
                    >
                      <div
                        className={[
                          "max-w-[80%]",
                          "rounded-lg",
                          "px-3",
                          "py-2",
                          "text-sm",
                          "shadow-sm",
                          bubbleClass,
                        ].join(" ")}
                      >
                        <p>{message.body}</p>
                        <span className="mt-1 block text-[11px] opacity-70">
                          {formatTimestamp(message.createdAt)}
                        </span>
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="text-sm text-slate-500">No messages yet. Say hello to get things started.</p>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:opacity-60"
                placeholder="Send a quick hello"
                value={messageInput}
                onChange={(event) => setMessageInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void handleSend();
                  }
                }}
                disabled={messageInputDisabled}
              />
              <button
                type="button"
                className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
                onClick={() => void handleSend()}
                disabled={messageInputDisabled || !messageInput.trim()}
              >
                {sendBusy ? "Sending..." : "Send"}
              </button>
            </div>
            <p className="text-xs text-slate-500">Work talk is fine - job solicitation isn't.</p>
          </div>
        ) : null}

        {!chat ? (
          <button
            type="button"
            className="w-full rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
            onClick={() => updateConsent(true)}
            disabled={chatActionsDisabled}
          >
            {chatBusy ? "Saving..." : "Signal I am ready to chat"}
          </button>
        ) : null}
      </div>
      <JobSolicitationModal
        open={guardrailOpen}
        message={guardrailMessage ?? undefined}
        onCancel={() => {
          setGuardrailOpen(false);
          setGuardrailSignalId(null);
          setGuardrailMessage(null);
        }}
        onEdit={() => {
          setGuardrailOpen(false);
          setGuardrailSignalId(null);
          setGuardrailMessage(null);
        }}
        onDispute={
          guardrailSignalId
            ? async () => {
                if (guardrailBusy) return;
                setGuardrailBusy(true);
                try {
                  await submitSafetySignalFeedback(guardrailSignalId);
                  setGuardrailOpen(false);
                  setGuardrailSignalId(null);
                  setGuardrailMessage(null);
                } catch (error) {
                  console.error("signal feedback failed", error);
                } finally {
                  setGuardrailBusy(false);
                }
              }
            : undefined
        }
        disputeBusy={guardrailBusy}
      />
    </article>
  );
}
