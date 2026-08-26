# Verami Website v3 (Marketing, Texas-beta safe)

This folder contains the polished v3 marketing package for `verami.app` and is intentionally isolated from pilot app flows.

## Files

- `index.html` – conversion-first homepage
- `how-it-works.html`
- `safety.html`
- `faq.html`
- `styles.css`
- `styles.20260430.css` / `app.20260430.js` – versioned production assets for long-lived cache headers
- `app.js` – CTA routing to intake
- `robots.txt`, `sitemap.xml`, `_redirects`, `_headers` – crawl, canonical URL, security, and cache controls
- `dallas-dating-app/`, `dating-app-with-verification/`, `dating-app-concierge/` – SEO/GEO topic pages (the Dallas path is retained for search continuity; beta access is statewide in Texas)
- `operator-brief/` – Operator Brief public subscribe/archive route with manual opt-in while the mailing-list provider is finalized
- `DECISION.md` – domain strategy

## Beta-safe guarantee

All primary CTAs route to `https://intake.verami.app` only:

- `/launch-gate`
- `/waitlist`
- `/login?callbackUrl=%2Fdashboard`

No backend or intake route logic is modified in this folder. Current public copy describes the beta as open across Texas; users outside Texas can use the nationwide waitlist.

## v3 differences vs v2

1. **Visual direction:** lighter premium aesthetic (younger/modern feel) while preserving Verami brand accents.
2. **Conversion hierarchy:** stronger hero message + clearer CTA priority and trust strip near top.
3. **Positioning clarity:** sharper market comparison and objection-handling FAQ copy.
4. **Flow polish:** cleaner spacing/typography rhythm and improved mobile readability.

## QA checklist before go-live

- [ ] Homepage loads and all nav links work
- [ ] All CTA buttons resolve to `https://intake.verami.app/...`
- [ ] `/articles/` plus each `/articles/<slug>/` route returns HTTP 200 with working logos/CSS/nav
- [ ] `/robots.txt`, `/sitemap.xml`, and clean URL redirects return expected responses
- [ ] Mobile checks at ~390px, tablet at ~760px, desktop at ~1024px+
- [ ] Verify no mixed-content or missing asset errors
- [ ] Confirm Texas-wide beta app behavior unchanged after deploy

## Rollout checklist (safe)

1. Keep current production landing as backup.
2. Deploy `site-v3` to staging/preview first.
3. Run the QA checklist above.
4. Promote `site-v3/index.html` to production root when approved.
5. Monitor first 48h conversion + error signals.
