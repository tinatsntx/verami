# Release-Grade Sign-Off Checklist

Use this when deciding whether the invite-only pilot can safely admit real members.

## 1) One-command local gate

Run from repo root:

```bash
npm run release:signoff
```

That command now runs:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
npm run test:e2e:live
npm run release:smoke:live
npm run release:smoke:live-ui
```

## 2) Trust and launch review

Before go-live, confirm these in-product surfaces are green:

- `/admin` -> `Trust`
- `/admin` -> `Moderation`
- `/admin` -> `Pilot`
- `/admin/ops`

Verify:

- every `TRUST_MODE_*` value is explicit in production
- no internal-only trust feature claims `vendor_backed`
- the launch region is in the intended mode
- admit and active-member caps are intentional
- fallback launch message is safe and current

## 3) Privacy and retention review

Confirm:

- `/admin/ops` shows current retention job status
- purge backlog is below the warning threshold
- export backlog is understood
- deletion backlog is understood
- the retention defaults match [docs/production/retention-matrix.md](docs/production/retention-matrix.md)

## 4) Moderation and support review

Confirm:

- urgent moderation cases are assigned
- open queue volume is inside staffing capacity
- concierge backlog and fallback usage are acceptable
- no known report spike or verification-failure spike is unresolved

## 5) Smoke expectations

`test:e2e` is the CI-safe browser pass. It covers local browser journeys without external-vendor dependence.

`test:e2e:live`, `release:smoke:live`, and `release:smoke:live-ui` are the live checks. They must verify:

- launch gate
- waitlist
- auth session surfaces
- privacy request path
- admin ops read-only health view

Override live endpoints when needed:

```bash
VERAMI_API_URL=https://api.verami.app VERAMI_WEB_URL=https://intake.verami.app npm run release:smoke:live
```

## 6) Sign-off record

Record for every pilot release:

- commit SHA
- deploy ids for backend, worker, cron, and web
- output of `npm run release:signoff`
- trust-mode review outcome
- launch-control review outcome
- moderation queue status
- retention backlog status
- explicit go / no-go decision
