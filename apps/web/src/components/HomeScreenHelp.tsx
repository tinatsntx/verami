export function HomeScreenHelp() {
  return (
    <details className="rounded-2xl border border-slate-200 bg-white/60 p-4 text-sm text-slate-600">
      <summary className="min-h-11 cursor-pointer py-1 font-medium">Add Verami to your Home Screen</summary>
      <div className="mt-3 flex items-center gap-3">
        <img src="/media/verami/brand-2026-11/verami-icon-flat.svg" alt="Verami icon" className="h-14 w-14 shrink-0 rounded-xl border border-brand-100 bg-white p-2" />
        <p>One tap to come back. No more searching your email.</p>
      </div>
      <p className="mt-4">On iPhone, open <strong className="break-all">intake.verami.app</strong> in Safari, then:</p>
      <ol className="mt-3 space-y-3">
        <li className="flex items-center gap-3 rounded-xl bg-white p-3">
          <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2" className="h-10 w-10 shrink-0 text-brand-700"><path d="M11 9l5-5 5 5M16 4v17M10 15H6v13h20V15h-4" /></svg>
          <span><strong>1. Tap Share</strong><br />Look for the square with the arrow. It may be inside the ••• menu.</span>
        </li>
        <li className="flex items-center gap-3 rounded-xl bg-white p-3">
          <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2" className="h-10 w-10 shrink-0 text-brand-700"><rect x="5" y="5" width="22" height="22" rx="4" /><path d="M16 10v12M10 16h12" /></svg>
          <span><strong>2. Add to Home Screen</strong><br />Scroll down the Share menu to find it.</span>
        </li>
        <li className="flex items-center gap-3 rounded-xl bg-white p-3">
          <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">✓</span>
          <span><strong>3. Tap Add</strong><br />Keep Open as Web App on if shown.</span>
        </li>
      </ol>
      <p className="mt-3">Your Verami icon will appear on your Home Screen.</p>
      <a href="https://support.apple.com/guide/iphone/iphea86e5236/ios" target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center underline">See Apple’s illustrated guide</a>
    </details>
  );
}
