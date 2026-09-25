export function HomeScreenHelp() {
  return (
    <details className="rounded-2xl border border-slate-200 bg-white/60 p-4 text-sm text-slate-600">
      <summary className="cursor-pointer py-1 font-medium">Add Verami to your Home Screen</summary>
      <p className="mt-3">On iPhone, open intake.verami.app in Safari. Tap Share, then Add to Home Screen and Add. If you see Open as Web App, leave it on.</p>
      <p className="mt-2">Opening from an email or text? Open the link in Safari first. Your Verami icon will bring you back here, without finding the email again.</p>
    </details>
  );
}
