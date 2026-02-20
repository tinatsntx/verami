import { ResultsPage } from "../results/ResultsPage";

export function DashboardMatchesPage() {
  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-white/70 bg-gradient-to-br from-[rgba(79,70,229,0.1)] via-white to-[rgba(255,107,87,0.12)] p-6 shadow-[0_20px_50px_rgba(15,23,42,0.09)]">
        <h1 className="text-2xl font-semibold text-slate-900">Matches</h1>
        <p className="text-sm text-slate-600">
          Your match batch updates on your lane cadence. Use refresh when your next drop unlocks.
        </p>
      </section>
      <div className="rounded-3xl border border-white/70 bg-white/90 p-2 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
        <ResultsPage />
      </div>
    </div>
  );
}
