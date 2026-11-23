import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import policy from '../../content/privacyPolicy.json';

export function PrivacyPage() {
  useEffect(() => {
    document.title = policy.title;
  }, []);
  return (
    <main className="verami-canvas min-h-screen px-4 py-8 sm:py-12">
      <article
        className="mx-auto max-w-3xl rounded-3xl border border-slate-200 bg-white p-5 text-base leading-relaxed text-slate-700 sm:p-10"
        aria-labelledby="privacy-title"
      >
        <Link
          to="/launch-gate"
          className="inline-flex min-h-11 items-center gap-2 font-semibold text-brand-900"
        >
          <img src="/media/verami/brand-2026-11/verami-wordmark.svg" alt="Verami" width={128} height={33} className="h-auto w-28 shrink-0" />
        </Link>
        <h1
          id="privacy-title"
          className="mt-5 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl"
        >
          {policy.title}
        </h1>
        <p className="mt-3 text-sm text-slate-500">Last updated: {policy.updated}</p>
        <p className="mt-5">{policy.intro}</p>
        <nav
          aria-label="Privacy sections"
          className="mt-6 flex flex-wrap gap-x-5 rounded-2xl bg-rose-50 p-4"
        >
          {policy.sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="inline-flex min-h-11 items-center text-sm font-medium text-brand-800 underline underline-offset-4"
            >
              {section.title}
            </a>
          ))}
        </nav>
        {policy.sections.map((section) => (
          <section key={section.id} id={section.id} className="scroll-mt-6 pt-8">
            <h2 className="text-xl font-semibold text-slate-900 sm:text-2xl">{section.title}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="mt-4 break-words">
                {paragraph}
              </p>
            ))}
          </section>
        ))}
        <nav
          aria-label="Privacy actions"
          className="mt-8 grid gap-2 rounded-2xl border border-slate-200 p-4"
        >
          {policy.links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="inline-flex min-h-11 items-center break-all font-semibold text-brand-700 underline"
            >
              {link.label}
            </a>
          ))}
        </nav>
      </article>
    </main>
  );
}
