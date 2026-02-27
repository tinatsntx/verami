import { type ReactNode, useMemo } from "react";

import { DateDivider } from "./DateDivider";
import { MessageBubble } from "./MessageBubble";

export type ConversationMessage = {
  id: string;
  text: string;
  createdAt: string;
  direction: "incoming" | "outgoing";
  senderName?: string | null;
  avatarUrl?: string | null;
  type?: "message" | "system";
};

type MessageListProps = {
  messages: ConversationMessage[];
  intro?: ReactNode;
  emptyState?: ReactNode;
  setContainerRef?: (node: HTMLDivElement | null) => void;
  onScrollStateChange?: (atBottom: boolean) => void;
};

function dayKey(isoValue: string): string {
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    return isoValue;
  }
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
}

function formatDayLabel(isoValue: string): string {
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    return "Recent";
  }
  return parsed.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatMessageTime(isoValue: string): string {
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    return isoValue;
  }
  return parsed.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function MessageList({
  messages,
  intro,
  emptyState,
  setContainerRef,
  onScrollStateChange,
}: MessageListProps) {
  const normalized = useMemo(() => messages.filter((entry) => entry.text.trim().length), [messages]);

  return (
    <div
      ref={setContainerRef}
      data-testid="messages-thread-scroll"
      className="h-full overflow-y-auto bg-slate-50 px-4 py-3"
      onScroll={(event) => {
        if (!onScrollStateChange) {
          return;
        }
        const target = event.currentTarget;
        const distanceFromBottom = target.scrollHeight - target.scrollTop - target.clientHeight;
        onScrollStateChange(distanceFromBottom <= 28);
      }}
    >
      {intro ? <div className="mb-3">{intro}</div> : null}

      {!normalized.length ? (
        emptyState ?? <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">No messages yet.</p>
      ) : (
        normalized.map((message, index) => {
          const previous = normalized[index - 1] ?? null;
          const isSystem = message.type === "system";
          const startsNewDay = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt);
          const groupedWithPrevious =
            !isSystem &&
            previous?.type !== "system" &&
            previous?.direction === message.direction &&
            previous?.senderName === message.senderName &&
            !startsNewDay;

          return (
            <div key={message.id}>
              {startsNewDay ? <DateDivider label={formatDayLabel(message.createdAt)} /> : null}
              {isSystem ? (
                <article className="my-2 rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3 text-sm text-indigo-900">
                  {message.text}
                </article>
              ) : (
                <MessageBubble
                  id={message.id}
                  direction={message.direction}
                  text={message.text}
                  timestamp={formatMessageTime(message.createdAt)}
                  senderName={message.senderName}
                  avatarUrl={message.avatarUrl}
                  showSender={message.direction === "incoming" && !groupedWithPrevious}
                  showAvatar={message.direction === "incoming" && !groupedWithPrevious}
                  compactTopSpacing={groupedWithPrevious}
                />
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
