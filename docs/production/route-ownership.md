# Route Ownership Matrix

## Canonical Service
- `apps/backend` owns all production member-product routes.

## Member Route Families
| Route prefix | Owner | Notes |
| --- | --- | --- |
| `/v1/auth` | `apps/backend` | Login, OTP, session bootstrapping |
| `/v1/launch` | `apps/backend` | Pilot gate, waitlist, invite flow |
| `/v1/intake` | `apps/backend` | Intake draft + submit |
| `/v1/concierge` | `apps/backend` | Concierge messaging and profiler |
| `/v1/matches` | `apps/backend` | Curated matches, explanations, RCFA-aware ranking |
| `/v1/me` | `apps/backend` | Dashboard, profile, chemistry, settings |
| `/v1/rcfa` | `apps/backend` | Assessment start/submit/status/profile/compatibility |
| `/v1/reports` | `apps/backend` | Member safety reporting |
| `/v1/safety` | `apps/backend` | Safety signals |
| `/v1/account` | `apps/backend` | Export + deletion requests |
| `/v1/verification` | `apps/backend` | Verification state and phone flow |
| `/v1/idv` | `apps/backend` | Verification analysis |
| `/api/identity` | `apps/backend` | Selfie, Face Check, chemistry, ID-age capture |
| `/api/paypal` | `apps/backend` | Membership + webhook processing |
| `/api/stakes` | `apps/backend` | Escrow-backed stakes |
| `/api/date-stakes` | `apps/backend` | Date stake lifecycle |
| `/api/admin` | `apps/backend` | Admin and ops tooling |

## Legacy Surface
| Route prefix | Owner | Status |
| --- | --- | --- |
| retired member routes registered in `packages/api` | `packages/api` | Return `410` with canonical-backend guidance |
| compatibility inventory in `packages/api/src/routes/legacyRouteInventory.ts` | `packages/api` | Legacy-only allowlist |

## Deletion Policy
- Do not add new member route families to `packages/api`.
- Remove client fallback calls once the owning frontend surface is verified against `apps/backend`.
- Keep retired route guards in `packages/api` until traffic is confirmed drained.
