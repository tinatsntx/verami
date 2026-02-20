type WhyThisMatchProps = {
  bullets: string[];
  title?: string;
  className?: string;
};

export function WhyThisMatch({
  bullets,
  title = "Why you two might click",
  className = "",
}: WhyThisMatchProps) {
  if (!bullets.length) {
    return null;
  }

  return (
    <section className={["rounded-2xl border border-slate-200 bg-slate-50 p-4", className].join(" ").trim()}>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <ul className="mt-2 space-y-1 text-sm text-slate-700">
        {bullets.map((bullet) => (
          <li key={bullet} className="flex gap-2">
            <span className="mt-[7px] h-1.5 w-1.5 rounded-full bg-[var(--verami-color-primary)]" aria-hidden />
            <span>{bullet}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
