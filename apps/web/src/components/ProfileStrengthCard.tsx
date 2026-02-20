type ChecklistItem = {
  key: string;
  label: string;
  complete: boolean;
  detail: string;
};

type ProfileStrengthCardProps = {
  photoCount: number;
  promptCount: number;
  headlineSet: boolean;
  lookingForSet: boolean;
  verificationComplete: boolean;
};

export function ProfileStrengthCard({
  photoCount,
  promptCount,
  headlineSet,
  lookingForSet,
  verificationComplete,
}: ProfileStrengthCardProps) {
  const checklist: ChecklistItem[] = [
    {
      key: "photos",
      label: "4+ photos",
      complete: photoCount >= 4,
      detail: `${photoCount}/4 added`,
    },
    {
      key: "prompts",
      label: "Add 2 conversation prompts",
      complete: promptCount >= 2,
      detail: `${promptCount}/2 answered`,
    },
    {
      key: "headline",
      label: "Headline set",
      complete: headlineSet,
      detail: headlineSet ? "Done" : "Add one clear line",
    },
    {
      key: "looking_for",
      label: "Looking-for set",
      complete: lookingForSet,
      detail: lookingForSet ? "Done" : "Set your intent",
    },
    {
      key: "verification",
      label: "Verification complete",
      complete: verificationComplete,
      detail: verificationComplete ? "Done" : "Finish phone + selfie",
    },
  ];

  const completed = checklist.filter((item) => item.complete).length;
  const percent = Math.round((completed / checklist.length) * 100);

  return (
    <article className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
      <h2 className="text-lg font-semibold text-slate-900">Profile strength</h2>
      <p className="text-sm text-slate-700">
        Profiles with 4+ photos + 2 prompts get more meaningful first messages.
      </p>
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-[var(--verami-color-primary)] transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="mt-2 text-xs font-medium text-slate-600">
        {completed}/{checklist.length} complete
      </p>
      <ul className="mt-3 space-y-2">
        {checklist.map((item) => (
          <li
            key={item.key}
            className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
          >
            <div className="flex items-start gap-2">
              <span
                className={[
                  "mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold",
                  item.complete
                    ? "border-emerald-500 bg-emerald-500 text-white"
                    : "border-slate-300 bg-white text-slate-500",
                ].join(" ")}
                aria-hidden
              >
                {item.complete ? "✓" : ""}
              </span>
              <span className="text-sm font-medium text-slate-800">{item.label}</span>
            </div>
            <span className="text-xs text-slate-500">{item.detail}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}
