# Verami Biometric Verification Notice

**Effective date:** October 2024

Verami uses biometric verification to reduce impersonation and fraud. When you start verification we collect:

- Images and video captured during active and passive liveness checks.
- Document imagery (front/back of your government ID) and extracted text.
- Technical telemetry (device, IP, challenge timing) that helps detect spoofing.

We use this information to compare your selfie to your ID, confirm the document's integrity, and issue a verification badge. Data is processed by Verami systems and trusted vendors that are bound by confidentiality agreements.

### Retention

- Raw captures are deleted automatically after the verification TTL expires (see `/docs/PRIVACY_CENTER.md` for the current schedule).
- Derived embeddings and fraud scores may be stored longer to protect the platform and fulfill regulatory obligations.

### Your choices

- You can decline verification at any time; the session will be closed and residual data purged per our retention schedule.
- You can request a deletion of biometric data via the Privacy Center APIs (`/privacy/data-deletion`).
- For questions, email [privacy@verami.app](mailto:privacy@verami.app).

By continuing you acknowledge that you have read and agree to this notice as well as the [Privacy Center](../../../../docs/PRIVACY_CENTER.md) policies.
