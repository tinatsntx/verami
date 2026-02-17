export function hasCompletedRcfa(latest: unknown): boolean {
  if (!latest || typeof latest !== "object") {
    return false;
  }

  const record = latest as Record<string, unknown>;
  return (
    typeof record.completedAt === "string" ||
    typeof record.useStatus === "string" ||
    typeof record.interpretability === "string"
  );
}
