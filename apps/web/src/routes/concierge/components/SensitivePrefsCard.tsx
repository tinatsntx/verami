import { useEffect, useState } from "react";

type Props = {
  consented: boolean;
  onConsent(value: boolean): void;
};

export function SensitivePrefsCard({ consented, onConsent }: Props) {
  const [checked, setChecked] = useState(consented);
  const [saved, setSaved] = useState(consented);

  useEffect(() => {
    setChecked(consented);
    setSaved(consented);
  }, [consented]);

  const handleSave = () => {
    onConsent(true);
    setSaved(true);
  };

  const handleRevoke = () => {
    setChecked(false);
    setSaved(false);
    onConsent(false);
  };

  return (
    <section className="rounded-2xl border border-indigo-100 bg-white/80 p-4 shadow-sm">
      <h3 className="text-base font-semibold text-slate-900">Optional sensitive preferences</h3>
      <p className="mt-1 text-sm text-slate-600">
        These signals help personalize intros (e.g., first-meet style, tempo). They are never shown to
        other members and never used to reduce anyone&apos;s exposure.
      </p>
      <label className="mt-3 inline-flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          checked={checked}
          onChange={(event) => {
            setChecked(event.target.checked);
            if (!event.target.checked) {
              handleRevoke();
            }
          }}
        />
        I agree to share sensitive preferences (height, body profile, heritage) for matching.
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={!checked || saved}
            onClick={handleSave}
          >
            Save consent
          </button>
          {saved ? (
            <button
              type="button"
              className="text-sm font-medium text-slate-600 underline-offset-4 hover:underline"
              onClick={handleRevoke}
            >
              Revoke
            </button>
          ) : null}
        <span className="text-xs uppercase tracking-widest text-slate-500">
          Status: {saved ? "enabled" : "off"}
        </span>
      </div>
    </section>
  );
}
