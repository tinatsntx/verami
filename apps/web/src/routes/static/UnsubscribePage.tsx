import { useEffect } from "react";
import { Link } from "react-router-dom";

export function UnsubscribePage() {
  useEffect(() => { document.title = "Email subscription help - Verami"; }, []);
  return (
    <main className="verami-canvas min-h-screen px-4 py-8">
      <section className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <img src="/media/verami/verami_logo_mark.svg" alt="Verami" className="mb-6 h-10 w-10" />
        <h1 className="text-3xl font-semibold tracking-tight">Email subscription help</h1>
        <p className="mt-4 text-base leading-relaxed text-slate-600">We can’t confirm your subscription status here. Contact support to confirm an unsubscribe request or change your email preferences.</p>
        <a href="mailto:support@verami.app" className="mt-6 inline-flex min-h-12 items-center justify-center rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white">Contact support</a>
        <div className="mt-5 flex flex-wrap gap-5">
          <Link to="/preferences" className="inline-flex min-h-11 items-center text-sm text-brand-700 underline">Communication preferences</Link>
          <Link to="/privacy" className="inline-flex min-h-11 items-center text-sm text-brand-700 underline">Privacy Policy</Link>
        </div>
      </section>
    </main>
  );
}
