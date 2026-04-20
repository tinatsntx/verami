import type { DashboardChemistryRerankSummary } from '../api/dashboard';

export function buildChemistryRerankWhyThisMatchBullet(
  summary: DashboardChemistryRerankSummary | null | undefined,
): string | null {
  if (!summary) {
    return null;
  }

  if (summary.applied) {
    return 'Optional chemistry settings lightly fine-tuned this curated match.';
  }
  if (summary.state === 'eligible' && summary.reason === 'control') {
    return 'Optional chemistry settings were available, but this slate kept its baseline order.';
  }
  if (summary.state === 'eligible' && summary.reason === 'outside_window') {
    return 'Optional chemistry settings were available, but this match stayed in its baseline range.';
  }

  return null;
}

export function buildChemistryRerankCardSummary(
  summary: DashboardChemistryRerankSummary | null | undefined,
): { title: string; detail: string } | null {
  if (!summary) {
    return null;
  }

  if (summary.applied) {
    return {
      title: 'Chemistry assist active',
      detail: 'Optional chemistry settings slightly adjusted this curated order without replacing your main match signals.',
    };
  }
  if (summary.state === 'eligible' && summary.reason === 'control') {
    return {
      title: 'Chemistry assist held baseline',
      detail: 'Optional chemistry settings were available, but this slate stayed in the control path.',
    };
  }
  if (summary.state === 'eligible' && summary.reason === 'outside_window') {
    return {
      title: 'Chemistry assist stayed bounded',
      detail: 'Optional chemistry settings were available, but this match remained outside the small rerank window.',
    };
  }
  if (summary.reason === 'low_signal') {
    return {
      title: 'Chemistry signal stayed light',
      detail: 'Optional chemistry settings did not have enough confidence to influence this order.',
    };
  }

  return null;
}
