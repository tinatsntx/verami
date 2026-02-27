type DateDividerProps = {
  label: string;
};

export function DateDivider({ label }: DateDividerProps) {
  return (
    <div className="my-3 flex items-center justify-center">
      <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </span>
    </div>
  );
}
