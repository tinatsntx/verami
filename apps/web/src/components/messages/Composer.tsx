import { useEffect, useRef } from "react";

type ComposerProps = {
  value: string;
  onChange: (nextValue: string) => void;
  onSend: () => Promise<void> | void;
  disabled?: boolean;
  sending?: boolean;
  placeholder?: string;
  sendLabel?: string;
};

export function Composer({
  value,
  onChange,
  onSend,
  disabled = false,
  sending = false,
  placeholder = "Write a message…",
  sendLabel = "Send",
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "0px";
    const nextHeight = Math.min(node.scrollHeight, 160);
    node.style.height = `${Math.max(44, nextHeight)}px`;
    node.style.overflowY = node.scrollHeight > 160 ? "auto" : "hidden";
  }, [value]);

  const handleSend = async () => {
    const trimmed = value.trim();
    if (!trimmed.length || disabled || sending) {
      return;
    }
    await onSend();
    textareaRef.current?.focus();
  };

  return (
    <div data-testid="messages-composer" className="bg-white p-3">
      <div className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          className="min-h-[44px] w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-slate-900 outline-none placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
          placeholder={placeholder}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void handleSend();
            }
          }}
        />
        <button
          type="button"
          onClick={() => void handleSend()}
          disabled={disabled || sending || !value.trim().length}
          className="rounded-xl bg-[var(--verami-color-primary)] px-4 py-2 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(79,70,229,0.35)] transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {sending ? "Sending…" : sendLabel}
        </button>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">Press Enter to send. Shift+Enter adds a new line.</p>
    </div>
  );
}
