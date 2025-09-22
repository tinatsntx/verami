const formatter = typeof Intl !== "undefined" ? new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
}) : null;

export function SubmitSuccessState({ submittedAt }: { submittedAt: string }) {
  const readable = safeFormat(submittedAt);
  return (
    <div
      role="status"
      className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
    >
      <strong className="font-semibold">Intake submitted.</strong> We received your answers{readable ? ` on ${readable}` : "."}
    </div>
  );
}

function safeFormat(timestamp: string) {
  if (!formatter) return null;
  try {
    return formatter.format(new Date(timestamp));
  } catch (error) {
    return null;
  }
}
