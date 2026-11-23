type MessageBubbleProps = {
  id: string;
  direction: "incoming" | "outgoing";
  text: string;
  timestamp: string;
  senderName?: string | null;
  showSender?: boolean;
  avatarUrl?: string | null;
  showAvatar?: boolean;
  compactTopSpacing?: boolean;
};

export function MessageBubble({
  id,
  direction,
  text,
  timestamp,
  senderName,
  showSender = false,
  avatarUrl,
  showAvatar = false,
  compactTopSpacing = false,
}: MessageBubbleProps) {
  const outgoing = direction === "outgoing";

  return (
    <div
      className={[
        "flex items-end gap-2",
        outgoing ? "justify-end" : "justify-start",
        compactTopSpacing ? "mt-1" : "mt-2",
      ].join(" ")}
    >
      {!outgoing ? (
        showAvatar ? (
          <img
            src={avatarUrl ?? "/media/verami/brand-2026-11/verami-icon-flat.svg"}
            alt={senderName ?? "Match"}
            className="h-7 w-7 rounded-full border border-slate-200 object-cover"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="h-7 w-7 shrink-0" aria-hidden />
        )
      ) : null}

      <article
        data-testid={outgoing ? "message-bubble-outgoing" : "message-bubble-incoming"}
        data-message-id={id}
        className={[
          "w-fit max-w-[75%] rounded-2xl px-3 py-2 shadow-sm",
          "text-[15px] leading-relaxed break-words",
          outgoing
            ? "bg-[var(--verami-color-primary)] text-white"
            : "border border-slate-200 bg-white text-slate-900",
        ].join(" ")}
      >
        {showSender && senderName ? (
          <p className={["mb-1 text-xs font-semibold", outgoing ? "text-white/85" : "text-slate-500"].join(" ")}>
            {senderName}
          </p>
        ) : null}
        <p>{text}</p>
        <p
          className={[
            "mt-1 text-right text-[11px]",
            outgoing ? "text-white/80" : "text-slate-500",
          ].join(" ")}
        >
          {timestamp}
        </p>
      </article>
    </div>
  );
}
