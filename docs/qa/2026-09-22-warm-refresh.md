# Verami local visual refresh

Baseline: `d6e785a2cfa7a867509f71221ad5bf4f9bb86742`.
Branch: `codex/warm-spark-preview`. Local review only; no release authorized.
Unrelated `pr-52-landing-summary.md` is preserved.

The pasted request controls this task. The ZIP's plan supplied proposed direction and context, not release or policy authorization. No push, PR creation, merge, deployment, provider action, payment, migration or seed job occurred. AGENTS.md is unchanged. No subagents were used.

The local checkout matched the supplied planning SHA. It is not a verified production deployment SHA. The configured origin still uses `tinatsntx/duet-concierge`; the handoff calls the repository `tinatsntx/verami`. No remote was changed.

## QA inventory (established before visual changes)

| Surface / claim | Interaction and states | Evidence |
| --- | --- | --- |
| Homepage A/B | Same copy, structure, launch/waitlist/login destinations and tracking hooks; how-it-works anchor; FAQ; mobile navigation; footer | Matched 390×844 and 1440×900 screenshots, link checks |
| Login | Provider loading/unavailable/error; callback carried through simulated sign-in; returning-account redirect | Local fixtures plus existing LoginPage tests |
| First intake | Required consent, phone/code validation, loading/failure; successful save and reload; no premature save claim; forward/back | Synthetic account with local in-memory draft; existing wizard tests |
| Focus and journey | Expand progress with input present, keyboard stage links, return to form without remount | Browser interaction and pilot-smoke regression |
| Existing introduction | Clearly fictional, member-safe existing card, no real members or scores; no fake response actions | Standalone dev-only entry screenshot and existing WarmIntroCard tests |
| Untouched media | Picker/HEIC, upload errors, persisted photos | Existing MediaStep.mobile tests; no shared style leakage |
| Accessibility | 320/390/768/1440 widths, text/control contrast, labels, keyboard, focus, reduced motion, zoom/reflow | Axe plus manual inspection, numeric checks, screenshot evidence |
| Resource weight | Same-condition local cold-context requests and decoded body size; no new runtime deps/fonts | Before/after browser resource measurement |

Exploratory failures: simulated sign-in failure; delayed session; unavailable providers; failed draft load; failed save retains input. Review expanded progress at 320px as the dense state.

## Current boundaries

The static landing site and Vite React app have separate serving/build paths. `apps/backend` is the canonical API. All preview APIs are local fixtures, fail closed on unknown endpoints, and never proxy externally. CSP blocks external resources. Browser screenshots prove presentation only, and fixtures do not prove auth, SMS, persistence, admission, or production integration.

The baseline source describes Texas-wide beta access and a nationwide waitlist. The older DFW/complimentary-admission plan is not verified as deployed. Its homepage structured data contained a zero-price offer; the new metadata omits that unverified price. Eligibility, age rules, membership and billing remain unchanged.

## What changed and why

Warm Spark uses cream, plum, restrained apricot/lilac, Georgia display headings and the existing Inter/system body stack. The homepage now leads with an invitation and one primary entry action, followed by the actual journey, a labelled example, specific verification/privacy facts, a short FAQ and closing action. Repeated explanations and unsupported competitor comparisons were removed. The Verami mark and existing wordmarks remain.

An original café illustration adds personality without people, member photos, testimonials, counts or guarantees. Fresh Lilac changes only the hero background, accent and illustration surround. Copy, structure, destinations and tracking attributes match A exactly.

Login keeps provider handlers, callbacks and session decisions; loading/errors are announced and legal links are visually identifiable. The first intake screen keeps all questions, IDs, consent text, verification handlers, ordering and persistence. Only `/intake/account` receives the new theme and guidance; Basics and later steps retain their presentation. No assessment text or scoring changed.

The separate development entry renders the existing `WarmIntroCard` with a clearly fictional packet. There is no real profile, matching percentage or response handler. It is not registered in App.tsx and is absent from production output.

## Working preview

Use Node 20/npm 10. Verified here with Node 20.19.4/npm 10.9.9; bootstrap has already completed in this checkout.

```powershell
Set-Location C:\Users\mstin\code\duet-concierge
# Fresh installation only:
npm run bootstrap
# Local review:
node scripts/preview/warm-refresh.mjs
```

| Surface | URL |
| --- | --- |
| Review menu | http://127.0.0.1:4173/review |
| Before/after gallery | http://127.0.0.1:4173/evidence/review.html |
| Original homepage | http://127.0.0.1:4173/baseline |
| A: Warm Spark | http://127.0.0.1:4173/ |
| B: Fresh Lilac hero | http://127.0.0.1:4173/?direction=lilac |
| Login | http://127.0.0.1:5173/__fixture?state=login |
| First intake | http://127.0.0.1:5173/__fixture?state=account |
| Existing introduction | http://127.0.0.1:5173/visual-preview.html |

Both servers bind to loopback. The harness ignores private `.env` files and inherited VITE settings, serves local fixtures, rejects unknown APIs and blocks external resources with CSP. Only this harness rewrites app links to loopback; homepage source retains the production launch-gate, waitlist and login callback URLs and tracking hooks.

Use fictional input only. Phone `2125550123` and code `123456` exercise the synthetic success state; other codes show an error. No SMS or provider sign-in occurs. Per-browser drafts live in server memory and survive reload while it runs. Restarting the server or selecting a fresh fixture resets that fixture. The review menu also exposes loading, unavailable, sign-in error, failed draft load and failed save. Unsupported integrations return 501.

Stop with Ctrl+C. Stop this owned server before running the separate E2E command, which also uses port 5173; leave unrelated services alone.

## Inspection and changed paths

Only the root AGENTS.md was found. Read the separate landing assets/redirects/headers, Vite and package scripts, `docs/render.md` and `infra/render/render.yaml`; deployment scripts were not executed. Inspected auth/session/draft hooks, guards, route registration, intake schema, current styles, MemberJourneyCard/memberJourney, WaitlistPage and tests. The actual first step is contact verification in AccountStep; device picker and HEIC acceptance are in MediaStep; the existing introduction is WarmIntroCard.

| Source path | Change |
| --- | --- |
| `landing/index.html` | Homepage hierarchy/copy, preserved hooks, neutral metadata |
| `landing/warm-spark.css` | Homepage-only layout and semantic tokens |
| `landing/warm-spark.js` | Stateless hero comparison query |
| `landing/hello-table.svg` | Original illustration |
| `apps/web/src/routes/auth/LoginPage.tsx` | Entry presentation and status/error announcements |
| `apps/web/src/routes/intake/IntakeLayout.tsx` | First-step-only theme and surrounding guidance |
| `apps/web/src/routes/intake/AccountStep.tsx` | Three presentation class hooks only |
| `apps/web/src/styles/warm-spark.css` | Scoped React adapter |
| `apps/web/src/preview/IntroductionPreview.tsx` | Fictional packet using the existing component |
| `apps/web/visual-preview.html` | Development-only entry |
| `apps/web/src/routes/intake/__tests__/MediaStep.mobile.test.tsx` | HEIC handoff and upload-failure preservation tests |
| `scripts/preview/warm-refresh.mjs` | Loopback fixture server and review menu |
| `scripts/preview/check-warm-refresh.mjs` | Repeatable browser checks and captures |
| `scripts/preview/offline-web.mjs` | Existing-suite Vite server with private env files excluded |
| `scripts/preview/regression.config.ts` | Existing E2E suites with external traffic blocked |
| `docs/qa/2026-09-22-warm-refresh.md` | This handoff and review script |
| `docs/qa/2026-09-22-warm-refresh-files.txt` | Exact file manifest, including selected evidence |
| `output/playwright/warm-refresh/` | Gallery, selected screenshots and JSON; scratch logs/profile ignored |

No backend, schemas, lockfile, dependencies, app route registration, auth client, eligibility, billing, matching, assessment, media implementation, admin or native app source changed.

## Screenshot evidence

[Open the gallery](../../output/playwright/warm-refresh/review.html). Account captures are labelled synthetic; introduction content is labelled fictional. Before/after use the same local fixtures and viewport. Baselines were rendered before the edits, not reconstructed from the brief.

| Screen | Before | After |
| --- | --- | --- |
| Homepage mobile | [390×844](../../output/playwright/warm-refresh/before-home-390.png) | [Warm](../../output/playwright/warm-refresh/after-warm-390.png) / [Lilac](../../output/playwright/warm-refresh/after-lilac-390.png) |
| Homepage desktop | [1440×900](../../output/playwright/warm-refresh/before-home-1440.png) | [Warm](../../output/playwright/warm-refresh/after-warm-1440.png) / [Lilac](../../output/playwright/warm-refresh/after-lilac-1440.png) |
| Login | [Mobile](../../output/playwright/warm-refresh/before-login-390.png) / [Desktop](../../output/playwright/warm-refresh/before-login-1440.png) | [Mobile](../../output/playwright/warm-refresh/after-login-390.png) / [Desktop](../../output/playwright/warm-refresh/after-login-1440.png) |
| First intake | [Mobile](../../output/playwright/warm-refresh/before-intake-390.png) / [Desktop](../../output/playwright/warm-refresh/before-intake-1440.png) | [Mobile](../../output/playwright/warm-refresh/after-intake-390.png) / [Desktop](../../output/playwright/warm-refresh/after-intake-1440.png) |
| Introduction | [Mobile](../../output/playwright/warm-refresh/before-intro-390.png) / [Desktop](../../output/playwright/warm-refresh/before-intro-1440.png) | [Mobile](../../output/playwright/warm-refresh/after-intro-390.png) / [Desktop](../../output/playwright/warm-refresh/after-intro-1440.png) |

Manually inspected heroes, login, intake, introduction, homepage experience/privacy/FAQ/footer, expanded stages and errors. Corrected small legal text, provider-control borders, a long toast at 320px, scoped focus/checkbox color and error-capture timing. No ordinary-content overflow, cropped controls or overlap was found in accepted viewport checks. The gallery also links loading, error and expanded-journey images. Draft error captures show the full page so both the synthetic-data banner and the message below the form are in-frame.

## Verification results

| Status | Command / check | Result |
| --- | --- | --- |
| PASSED | `npm run bootstrap` | Lockfile install and Prisma code generation only; no migrations/database tests |
| PASSED | `npm run lint --workspace apps/web` | Baseline and after |
| PASSED | `npm run typecheck --workspace apps/web` | Baseline and after |
| PASSED | `npm run test --workspace apps/web` | Baseline 302; final **304 tests in 80 files** |
| PASSED | `npm run build --workspace apps/web` | Baseline and final Vite/server builds |
| PASSED | `npm run lint` | Entire repository, zero warnings |
| PASSED | `npm run test:e2e -- --config scripts/preview/regression.config.ts` | **15 existing non-live browser flows**; no assertions weakened |
| PASSED | `node scripts/preview/check-warm-refresh.mjs` | **19 grouped checks**; 20 viewport/axe combinations plus six expanded/error/unavailable states; callbacks, validation, save/reload, focus, back navigation, failures, links, menu/FAQ, reduced motion and style isolation |
| PASSED | Expanded journey at 320px | No overflow/axe violations; visible form/body text ≥16px |
| PASSED | `node --check` for preview/homepage scripts; `git diff --check` | Syntax and whitespace |
| PASSED | Production-build inspection | No preview HTML, fixture packet, account or banner in app output |
| BASELINE FAILED; CORRECTED ON TOUCHED SCREENS | Axe baseline | Homepage contrast and login inline-link identification; final tested states have zero violations |
| BLOCKED | Native browser zoom | Headless shortcuts/profile settings did not activate zoom. 320 CSS-pixel reflow passed; this is not a native 400% zoom test. |
| NOT COVERED | Actual iOS/Android picker, Safari, Firefox, screen readers | Chromium 140 viewport emulation only |
| SKIPPED BY SCOPE | Full-repo tests/build/typecheck beyond affected web; DB/provider/live/release commands | Backend untouched; no safe external infrastructure required or provisioned |
| NOT VERIFIED | Real auth, SMS, durable server persistence, admission, actual HEIC decoding, matching, production | Fixtures prove only the client behavior exercised |

Stop the review server before existing E2E runs. The regression config starts Vite at 5173 and retains existing route mocks. A closed loopback proxy rejects unmocked external traffic. For visual checks, restart the review server and run the browser script in another terminal.

The added upload tests prove HEIC picker bytes reach the existing handler and a server-loaded photo survives an upload failure. They do not prove decoding or a real camera integration.

An initial unseeded local signed-in start stalled at the existing availability guard. The harness uses the same account-bound admission fixture pattern as existing tests. This is a review-setup limitation, not a diagnosis of a production fault; no guard was changed or live admission claimed.

### Accessibility and performance limits

Axe used WCAG 2 A/AA, 2.1 AA and 2.2 AA tags. Keyboard provider navigation and 3px focus were exercised. Primary control heights are at least 44px; homepage/provider buttons at least 56px. Inputs use the stronger control token, while decorative card separators use the lighter token.

| Pair | Calculated contrast |
| --- | --- |
| Main text / cream | 14.46:1 |
| Secondary / cream | 6.54:1 |
| Secondary / lilac | 5.28:1 |
| White / plum button | 8.92:1 |
| Control border / white | 4.20:1 |
| Focus / cream | 10.15:1 |
| Plum / lilac | 6.85:1 |

Existing web CSS explicitly uses `color-scheme: light`; no supported dark theme was found for these surfaces. The refresh preserves this under an OS dark preference. Reduced motion removes transitions/spinner animation. Native zoom, devices and assistive technology still need review before release; these scans are not whole-product certification.

Five interleaved cold-context local HTTP runs at 390×844, without network/CPU throttling: decoded response bodies fell from **37,010 to 35,758 bytes** (about 3.4% smaller), requests rose from 4 to 6, and median LCP was 100ms before / 124ms after. The 24ms difference and two small illustration/variant requests were reviewed. Assets are dimensioned and local; there are no new remote fonts or libraries. These are noisy local diagnostics, not mobile-network performance or an improvement claim. Exact conditions are in `performance.json`.

Web build CSS gzip rose from 15.85 to 17.34 KB; JS gzip from 386.94 to 387.07 KB: approximately **1.62 KB compressed** added. The existing large JS-chunk warning remains. Bootstrap reported 152 existing dependency audit findings; dependencies were intentionally unchanged.

## Assets and tokens

- `hello-table.svg`: original vector authored for this task, depicting a café still life. No people, likenesses or actual-member implication. No third-party photo licence needed.
- Existing mark, wordmarks and app icon: reused from the supplied repository at the baseline SHA; mark files unchanged.
- `ConnectionArtwork.tsx`: existing decorative illustration reused on login, without member data.
- Fonts: Georgia system display fallback with the existing Inter/system stack; no purchased or remotely loaded font.
- Introduction: isolated synthetic text packet and a labelled static excerpt. No real member data.

`landing/warm-spark.css` is the token reference; the named values are duplicated in the small React adapter. No new framework, package, theme engine or runtime dependency. Compare token blocks and rendered contrast if either changes. Approved editorial photography can be considered after direction selection; it is not a prerequisite for this preview.

## Remaining issues and honest limits

1. Texas-wide source, historical DFW context and complimentary-founding-member planning are not reconciled with verified production policy. New homepage copy uses neutral availability language; app and other static pages retain their existing policy copy.
2. The old share image explicitly said DFW. New homepage metadata uses the existing logo instead. An unverified zero-price structured offer was removed. No gender-based policy, free-access promise, pricing or entitlement was introduced.
3. Real providers, persistence, verification, admission and availability remain untested here. The unseeded local gate observation above warrants separate investigation in a safe integration environment.
4. The existing save mechanism provides no dedicated success acknowledgment on this screen. The refresh makes no new “saved” claim. Any later acknowledgment must follow a successful server response.
5. Tracking attributes remain. The inspected landing script mainly routes CTAs and sets the year; no conversion baseline, reliable signup denominator, audience gender mix or introduction outcome metric was verified. No analytics vendor, fingerprinting, session replay, sensitive event payload or gender inference was added.
6. Native zoom, actual mobile devices and assistive technology remain unverified. No user feedback or conversion lift is claimed.
7. Automatic approval review blocked cleanup of the temporary synthetic zoom-test profile, giving only a policy-block reason. Its browser is closed; the profile remains ignored, outside commits and the gallery.

## Neutral review script for Emily and 5–8 women in the intended audience

Recruit adults from the actual intended audience, without inventing a new eligibility range. Optionally ask Emily to show three examples and describe which qualities she means by “cute.” No outreach or user research has been performed by this task.

Allow about 15 minutes each. Rotate original/A/B order across people, use neutral labels, explain that accounts are fictional and they can stop, and use fictional input only.

1. Briefly show each first impression. Ask: “What do you think this is?” “Who does it seem intended for?” “What would you expect to happen next?” Record answers before explaining.
2. Ask: “What, if anything, gives you pause?” “What information would you need before continuing?” Do not suggest a preferred answer, color, audience or trust judgment.
3. Ask them to check availability, begin joining, locate the returning-member action, and find verification/privacy information. Observe first clicks, detours and understanding of the next step.
4. On the labelled account fixture, ask them to attempt the first step with fictional details, pause, save, reload and find their place. Explain the synthetic code when needed. Record assistance rather than silently rescuing them.
5. Show the fictional introduction. Ask: “What does this tell you?” “What does it not tell you?” “What would you do next?” Do not imply a real person or match guarantee.
6. Only after tasks, ask which version they prefer, if any, and why. Accept “none” or mixed preferences; ask what they would keep or change.

Record participant code, version order, interpretation, task completed/assisted/not completed, hesitation, quotation and follow-up. Keep observed behavior separate from aesthetic preference. Do not collect unnecessary personal information. No results are pre-filled.

Select or revise a direction by clarity, trust, accessibility and task completion as well as appearance. Resolve critical blockers or repeated misleading interpretations before expansion. This small qualitative sample cannot prove a conversion lift or explain audience imbalance.

## Draft PR description — no PR created

**Title:** Preview a warmer Verami homepage and entry experience

The current homepage repeats its explanation across dense cards and buries the mobile primary action. This bounded refresh introduces Warm Spark, a hero-only Fresh Lilac comparison, scoped login/first-intake styling, and a labelled preview of the existing introduction component. Eligibility routes, callbacks, consent, questions, persistence and backend decisions remain intact.

A loopback fixture server allows review without real communications or API access. The development introduction entry is excluded from production output. Metadata removes an unresolved zero-price offer and replaces a stale DFW share image with the existing logo.

Validation: 304 web tests, 15 existing offline browser flows, web lint/typecheck/build, root lint, matched screenshots, axe/reflow at 320/390/768/1440, callbacks/save/resume/focus/error paths. Real integrations, native zoom and actual mobile/assistive-technology coverage remain unverified. This preview requires policy reconciliation and audience review before a separate release decision.

## Rollback and later phase

For local rollback, stop the preview and switch to `main` after confirming all task edits are committed. The isolated branch and ignored review files remain available. Synthetic drafts disappear when the server stops; no database rollback is needed. If presentation commits are later applied elsewhere, revert only those identified commits in reverse order through the normal review process; do not reset or rewrite history.

After owner/audience review, select, revise or reject the direction and reconcile availability/membership copy with approved policy. A separately authorized phase can cover remaining intake, verification, waitlist, member home and introductions while preserving upload and navigation regressions. Messaging, checkout, admin and native apps remain outside this assignment. Complete safe integration, device, zoom and accessibility checks before a separate release decision. This handoff authorizes no expansion or release.
