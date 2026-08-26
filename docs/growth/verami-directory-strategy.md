# Verami Directory Strategy

## Strategy summary

Verami should be distributed as a software/app/startup product, not as a storefront. The campaign should create consistent, verifiable entity signals around the product name, website, category, beta geography, trust posture, privacy posture, and founder/company identity.

## Why Verami belongs in software/app/startup directories

Verami is an online dating product with a Texas-wide public beta and nationwide waitlist for future state launches. Product discovery platforms, startup databases, software/app alternative directories, Texas startup ecosystem profiles, and selective dating/safety-tech editorial opportunities fit the product honestly.

## Why not fake physical local listings

Texas targeting should come from organic landing pages, relevant Texas startup profiles, local tech press, and community partnerships - not fake NAP citations, fake map listings, fake service-area claims, or storefront listings.

## Approved directory types

- Startup/company profiles.
- Product discovery and launch platforms.
- Texas startup ecosystem profiles.
- Selective software/app alternative directories.
- Selective dating/relationship editorial opportunities.
- Selective safety-tech/trust-tech editorial opportunities.

## Directory types to avoid

- Generic local citation blasts.
- Fake NAP/map directories.
- Paid backlink farms.
- Scraped mass-submission directories.
- Review farms or directories that require fake reviews.
- Any directory requiring unsupported safety, AI, payment, or app-store claims.

## Positioning rules

Use: "Verami is a verification-first, intentional dating app for adults in a Texas-wide public beta, with a nationwide waitlist for future state launches."

Use: "phone plus selfie verification helps reduce fake-profile friction."

Do not use: background-check language, safety guarantees, scammer-proof/catfish-proof claims, app-store availability, or unverified AI matching claims.

## SEO and AI-search visibility rules

Each directory listing should use consistent entity facts: product name, domain, beta status, Texas launch geography, adult eligibility, category tags, safety disclaimers, and canonical descriptions. Link to the most relevant public page, not always the homepage.

Recommended routing:

- Product discovery: `/` or `/how-it-works`.
- Texas startup/local tech: `/dating-app-dallas/` (the Dallas path remains as an SEO-compatible route; its beta copy is statewide).
- Verification/safety: `/verified-dating-app/`, `/how-verification-works/`, or `/dating-safety/`.
- Concierge positioning: `/dating-app-concierge/`.
- Broad national intent: `/dating-app-for-real-connections/`.

## Human approval gates

Tracker rows should move through `candidate`, `researching`, or `needs_research` -> `needs_assets` if needed -> `needs_human_approval` -> `approved_to_submit` -> `submitted` -> `live` or `rejected`. Rows that are structurally unsafe or low-quality should be marked `do_not_submit`.

No public submission should be made from this repo workflow until the row is `approved_to_submit`.

## Risk controls

- Reject any row with `requires_fake_address`, `paid_link_risk`, or `low_quality_directory`.
- Re-check live listings monthly for stale claims.
- Audit backlinks quarterly.
- Keep privacy, safety, and availability claims in sync with the live site.
