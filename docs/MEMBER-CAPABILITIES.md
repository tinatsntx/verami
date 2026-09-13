
## Increment 2 — communications and existing memberships

The You tab now includes independent push and optional-email controls, unsubscribe-all, SMS STOP/HELP guidance, and read-only membership details. Failed or denied push access does not disable email. Channel forms remain unavailable until their current values load, and PATCH sends only changed email categories. Saves record operation metadata and trigger authorized foreground refresh events.

`GET /v1/me/membership` reuses PayPal reconciliation, with an eight-second provider timeout and explicit cached/unavailable state. Billing provider is separate from Founding/referral access. Photo limits use the same resolver as website profile uploads and concierge context. Only existing PayPal automatic payments have a browser-management link; unknown and Stripe billing direct members to support. Account deletion uses the actual provider. No purchase or upgrade actions are added.

Validation: 11 membership projection tests, 3 PayPal authorization tests, 7 mobile-journey tests, and 11 email-preference database tests passed (one initial email-suite socket interruption passed on isolated rerun). Backend typecheck and affected lint passed. `MemberAccountVerified.xcresult` contains 24 passing native unit/network tests and the passing communications/membership UI scenario. Actual PayPal return/reconciliation remains a staging acceptance item.
