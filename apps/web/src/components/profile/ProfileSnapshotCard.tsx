type ProfileSnapshotCardProps = {
  relationshipIntent: string | null | undefined;
  ageRange: {
    min: number | null;
    max: number | null;
  } | null;
  distanceKm: number | null | undefined;
  valuesText: string;
  interestsText: string;
  dealbreakersText: string;
};

export function ProfileSnapshotCard({
  relationshipIntent,
  ageRange,
  distanceKm,
  valuesText,
  interestsText,
  dealbreakersText,
}: ProfileSnapshotCardProps) {
  return (
    <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
      <h2 className="text-lg font-semibold text-slate-900">Snapshot summary</h2>
      <div className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
        <p>Intent: {relationshipIntent ?? "Not set"}</p>
        <p>
          Age range: {ageRange ? `${ageRange.min ?? "?"}–${ageRange.max ?? "?"}` : "Not set"}
        </p>
        <p>Distance: {distanceKm != null ? `${distanceKm} km` : "Not set"}</p>
        <p>Values: {valuesText}</p>
        <p>Interests: {interestsText}</p>
        <p>Dealbreakers: {dealbreakersText}</p>
      </div>
    </article>
  );
}
