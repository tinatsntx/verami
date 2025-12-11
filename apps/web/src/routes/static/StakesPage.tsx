import { useMemo, useState } from "react";
import { authorizeDateStake, cancelDateStake, initiateDateStake, type DateStake } from "../../api/dateStakes";
import { useSession } from "../../hooks/useSession";

const amounts = [500, 1000, 2000];
const graceWindows = [2, 4, 6];

export function StakesPage() {
  const { session } = useSession();
  const [matchId, setMatchId] = useState("match_1");
  const [initiatorId, setInitiatorId] = useState(session?.user.id ?? "");
  const [counterpartId, setCounterpartId] = useState("");
  const [amountCents, setAmountCents] = useState(500);
  const [graceWindowHours, setGraceWindowHours] = useState(2);
  const [stake, setStake] = useState<DateStake | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const amountLabel = useMemo(() => `$${(amountCents / 100).toFixed(0)}`, [amountCents]);

  const startStake = async () => {
    setLoading(true);
    setError(null);
    setStatusMessage(null);
    try {
      const init = await initiateDateStake({
        matchId,
        initiatorId,
        counterpartId,
        amountCents,
        graceWindowHours,
        initiatorOptIn: true,
        counterpartOptIn: true,
      });
      const created = init.stake;
      setStake(created);
      setStatusMessage("Stake created. Authorizing with PayPal...");
      const auth = await authorizeDateStake(created.id, initiatorId);
      setStake(auth.stake);
      setStatusMessage("Authorization active. Holds will void when both show or cancel with grace.");
    } catch (err: any) {
      setError(err?.message || "Unable to start stake");
    } finally {
      setLoading(false);
    }
  };

  const cancelStake = async () => {
    if (!stake) return;
    setLoading(true);
    setError(null);
    try {
      const cancelled = await cancelDateStake(stake.id, initiatorId, true);
      setStake(cancelled.stake);
      setStatusMessage("Cancelled with grace. Holds released.");
    } catch (err: any) {
      setError(err?.message || "Unable to cancel stake");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-10">
      <header className="space-y-2">
        <p className="text-sm uppercase tracking-[0.2em] text-slate-500">Date Stakes</p>
        <h1 className="text-3xl font-semibold text-slate-900">Dates that respect your time.</h1>
        <p className="text-slate-600">A tiny promise that we'll both be there. Show-up energy, built in.</p>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 space-y-1">
          <p>• Set a small, refundable hold. Meet as planned. Get it back automatically.</p>
          <p>• Zero awkwardness — it all happens quietly in the background.</p>
          <p>• Not a fee — just a shared promise.</p>
        </div>
      </header>

      <section className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Match ID</label>
            <input
              value={matchId}
              onChange={(e) => setMatchId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
              placeholder="match id"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Your user ID</label>
            <input
              value={initiatorId}
              onChange={(e) => setInitiatorId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
              placeholder="initiator id"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700">Counterpart user ID</label>
            <input
              value={counterpartId}
              onChange={(e) => setCounterpartId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
              placeholder="counterpart id"
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Amount (per person)</p>
            <div className="flex flex-wrap gap-2">
              {amounts.map((amt) => {
                const active = amt === amountCents;
                return (
                  <button
                    key={amt}
                    onClick={() => setAmountCents(amt)}
                    className={`rounded-full border px-3 py-2 text-sm ${
                      active ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-700"
                    }`}
                  >
                    ${amt / 100}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Grace window</p>
            <div className="flex flex-wrap gap-2">
              {graceWindows.map((hours) => {
                const active = hours === graceWindowHours;
                return (
                  <button
                    key={hours}
                    onClick={() => setGraceWindowHours(hours)}
                    className={`rounded-full border px-3 py-2 text-sm ${
                      active ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-700"
                    }`}
                  >
                    {hours}h
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            onClick={startStake}
            disabled={loading}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-white font-semibold disabled:opacity-60"
          >
            {loading ? "Starting..." : `Start ${amountLabel} hold`}
          </button>
          <button
            onClick={cancelStake}
            disabled={!stake || loading}
            className="rounded-lg border border-slate-200 px-4 py-2 text-slate-700 disabled:opacity-60"
          >
            Cancel with grace
          </button>
        </div>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {statusMessage ? <p className="text-sm text-emerald-700">{statusMessage}</p> : null}
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Status</h2>
        {stake ? (
          <div className="space-y-2 text-sm text-slate-700">
            <p>
              <span className="font-medium text-slate-900">Status:</span> {stake.status}
            </p>
            <p>
              <span className="font-medium text-slate-900">Amount:</span> {amountLabel}
            </p>
            <p>
              <span className="font-medium text-slate-900">Grace window:</span> {stake.graceWindowHours}h
            </p>
            {stake.paypalOrderId ? (
              <p>
                <span className="font-medium text-slate-900">PayPal order:</span> {stake.paypalOrderId}
              </p>
            ) : null}
            {stake.paypalAuthorizationId ? (
              <p>
                <span className="font-medium text-slate-900">Authorization:</span> {stake.paypalAuthorizationId}
              </p>
            ) : null}
            {stake.ruleOutcome ? (
              <p>
                <span className="font-medium text-slate-900">Rule outcome:</span> {stake.ruleOutcome}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-slate-600">No stake created yet.</p>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-slate-100 bg-slate-50 p-5 text-sm text-slate-700">
        <p className="font-semibold text-slate-900">How it works</p>
        <p>• Create a refundable hold (authorized, not captured).</p>
        <p>• If both show, we void the authorization. If you cancel within the grace window, both holds release.</p>
        <p>• If someone no-shows, that authorization remains until it expires.</p>
      </section>
    </div>
  );
}
