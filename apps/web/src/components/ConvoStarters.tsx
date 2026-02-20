type ConvoStartersProps = {
  starters: string[];
  onSelect: (value: string) => void;
  disabled?: boolean;
  title?: string;
  subtitle?: string;
};

export function ConvoStarters({
  starters,
  onSelect,
  disabled = false,
  title = "Convo Starters",
  subtitle = "One tap to drop a good opener into the box.",
}: ConvoStartersProps) {
  if (!starters.length) {
    return null;
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="text-xs text-slate-600">{subtitle}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {starters.map((starter) => (
          <button
            key={starter}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(starter)}
            className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-left text-xs font-medium text-indigo-800 transition hover:border-indigo-300 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {starter}
          </button>
        ))}
      </div>
    </section>
  );
}
