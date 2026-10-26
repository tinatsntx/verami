import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import type { MemberJourneyModel, MemberJourneyStepStatus } from '../../lib/memberJourney';

type MemberJourneyCardProps = {
  model: MemberJourneyModel;
  className?: string;
  compact?: boolean;
};

function statusLabel(status: MemberJourneyStepStatus): string {
  if (status === 'complete') {
    return 'Ready';
  }
  if (status === 'attention') {
    return 'Action needed';
  }
  return 'Coming up';
}

function statusClasses(status: MemberJourneyStepStatus): string {
  if (status === 'complete') {
    return 'bg-emerald-100 text-emerald-700';
  }
  if (status === 'attention') {
    return 'bg-amber-100 text-amber-800';
  }
  return 'bg-slate-100 text-slate-600';
}

function JourneyLink({
  href,
  children,
  className,
  current = false,
}: {
  href: string;
  children: ReactNode;
  className: string;
  current?: boolean;
}) {
  const linkClassName = `${className} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600`;
  // Native fragment links scroll to and focus the form without changing routes.
  return href.startsWith('#') ? (
    <a href={href} className={linkClassName} aria-current={current ? 'step' : undefined}>
      {children}
    </a>
  ) : (
    <Link to={href} className={linkClassName} aria-current={current ? 'step' : undefined}>
      {children}
    </Link>
  );
}

export function MemberJourneyCard({
  model,
  className = '',
  compact = false,
}: MemberJourneyCardProps) {
  return (
    <article
      className={['rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm', className]
        .join(' ')
        .trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-900">{model.title}</h2>
          <p className="max-w-3xl text-sm text-slate-600">{model.summary}</p>
        </div>
        {model.nextAction?.href ? (
          <JourneyLink
            href={model.nextAction.href}
            className="inline-flex min-h-11 items-center rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-700 hover:border-brand-400"
          >
            {model.nextAction.label}
          </JourneyLink>
        ) : null}
      </div>

      {model.nextAction?.detail ? (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Next step
          </p>
          <p className="mt-1 text-sm text-slate-700">{model.nextAction.detail}</p>
        </div>
      ) : null}

      <details className="mt-4">
        <summary className="cursor-pointer py-2 text-sm font-medium text-slate-500">
          View all {model.steps.length} stages
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {model.steps.map((step) => (
            <JourneyLink
              key={step.id}
              href={step.href}
              current={step.isCurrent}
              className={[
                'block rounded-2xl border p-3 transition hover:border-brand-400',
                step.isCurrent
                  ? 'border-[var(--verami-color-primary)] bg-[rgba(79,70,229,0.06)]'
                  : 'border-slate-200 bg-slate-50',
              ].join(' ')}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                  {step.shortLabel}
                </p>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {step.isCurrent ? (
                    <span className="rounded-full bg-[var(--verami-color-primary)] px-2 py-0.5 text-[11px] font-semibold text-white">
                      Current
                    </span>
                  ) : null}
                  <span
                    className={[
                      'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                      statusClasses(step.status),
                    ].join(' ')}
                  >
                    {statusLabel(step.status)}
                  </span>
                </div>
              </div>
              <p className="mt-2 text-sm font-semibold text-slate-900">{step.label}</p>
              {!compact ? <p className="mt-1 text-xs text-slate-600">{step.summary}</p> : null}
              <p className="mt-2 text-xs font-semibold text-brand-700">
                {step.isCurrent ? 'Continue here' : 'Open stage'} →
              </p>
            </JourneyLink>
          ))}
        </div>
      </details>
    </article>
  );
}
