# OpenClaw Directory Workflow

OpenClaw should be a research, drafting, logging, and controlled-submission assistant for Verami directory distribution.

## Weekly workflow

1. Research directories in allowed categories.
2. Reject low-quality or risky candidates.
3. Score each candidate with the tracker schema.
4. Add rows to `marketing/verami-directory-submissions.csv`.
5. Draft submission copy from `marketing/listing-kit/verami.md`.
6. Mark rows `needs_human_approval`.
7. Stop before public submission.
8. After human approval, mark `approved_to_submit`.
9. Submit manually or through a controlled directory-specific process.
10. Log `date_submitted`, `live_listing_url`, `status`, and `next_review_date`.
11. Produce a weekly report from tracker rows.

## Schedule

- Weekly: directory research.
- Weekly: status review.
- Monthly: listing refresh for product, screenshots, privacy policy, availability, and launch geography.
- Product launch push: update mobile/app directories when App Store or Google Play links are live.
- Quarterly: listing/backlink risk audit for stale claims, risky directories, broken links, and privacy/safety compliance.

## Explicit rule

OpenClaw must never submit Verami publicly from this repo workflow without human approval.
