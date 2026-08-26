# Verami domain decision (v3)

## Recommendation

Use **`verami.app` as the main website**.

Do **not** split to a different primary domain right now.

## Rationale

1. **Brand trust:** one canonical URL is easier to remember and share.
2. **SEO concentration:** backlinks/content authority compound on one domain.
3. **Lower complexity:** no split analytics stack, no split messaging drift.
4. **Beta safety already solved:** your beta flow is isolated on `intake.verami.app`.

## Proposed architecture

- `verami.app` → polished marketing site (this v3 package)
- `intake.verami.app` → Texas beta signup/login app flow (unchanged)

## Competitor-led interpretation

- **Bumble/Hinge cues adopted:** cleaner/lighter visual energy, faster read hierarchy, conversion-oriented sections.
- **Match cue retained:** practical trust language and straightforward feature explanation.
- **Verami differentiator emphasized:** intentional fit + verification baseline + concierge momentum.

## Safe rollout

1. Keep current production file as rollback.
2. QA `site-v3` in preview/staging.
3. Promote only after CTA + Texas-beta checks pass.
4. Monitor conversion and error telemetry for 48h.
