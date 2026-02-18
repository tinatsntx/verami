import { ResultsPage } from "../results/ResultsPage";

export function DashboardMatchesPage() {
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">Matches</h1>
        <p className="text-sm text-slate-600">
          Your match batch updates on your lane cadence. Use refresh when your next drop unlocks.
        </p>
      </section>
      <div className="rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
        <ResultsPage />
      </div>
    </div>
  );
}
