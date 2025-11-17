# Security Review Checklist – Sprint 9

| Item | Status | Notes |
| --- | --- | --- |
| Threat model updated | ✅ | Reviewed API + Twilio ingress, updated in Architecture doc. |
| Dependency audit | ✅ | `npm audit` run; no high/critical issues outstanding. |
| Secrets management | ✅ | `.env` rotated; reminders added to README. |
| PII redaction | ✅ | `redactRequestMiddleware` masks email/phone before logging. |
| Access logs scoped | ✅ | `createLogger` only emits redacted request bodies. |
| Rate limits enforced | ✅ | Auth/messaging/verification/call routers now share per-user caps. |
| Data retention verification | ✅ | `verificationTtlJob` + documented observation steps. |
| Kill switches exercised | ✅ | `KILL_SWITCH_<FLAG>` env overrides validated in staging. |
| Privacy center endpoints | ✅ | `/privacy/consents/export` + `/privacy/data-deletion` shipping. |

Security review sign-off: _T. Stone, 2024-10-12_
