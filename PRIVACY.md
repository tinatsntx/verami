# Privacy Notes

## Data Minimisation
- Intake wizard captures only the fields surfaced to users in the UI and the deterministic matching engine. Fields that
  are not collected are never displayed (“no phantom data” requirement).
- Document verification stores only provider status, reference, and redacted asset pointer. Full images or PII are not
  persisted.

## Consent Management
- `POST /v1/auth/consent` writes explicit matchmaking + verification consent flags to the Profile record. Document
  checks are blocked with a 403 until `consentVerification` is true.
- The intake review step requires opt-in for both matchmaking and optional verification before submission. The web UI
  disables submission until both toggles are enabled.

## User Controls (Upcoming)
- `/v1/me/export` and `/v1/me/delete` endpoints are planned (not yet implemented). Current codebase keeps draft storage in
  process memory to avoid lingering data until those self-service routes exist.
- The web wizard exposes a “Save draft” control that syncs with the backend. Users can clear drafts by clearing their
  browser state before submission until deletion endpoint ships.

## Third-party Services
- OpenAI is used strictly for conversational intake and snapshot summarisation; deterministic matching uses first-party
  data to avoid hallucinations.
- Stripe integration remains isolated to the stakes routes (no changes in this iteration).