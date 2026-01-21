# Render Architecture

This document captures a sanitized snapshot of the Render setup and the current domain mapping for Verami.

## Render Blueprint Snapshot (Sanitized)

```yaml
version: "1"
projects:
- name: Verami - Production
  environments:
  - name: Production
    services:
    - type: web
      name: duet-concierge
      runtime: node
      region: oregon
      repo: https://github.com/tinatsntx/duet-concierge
      plan: starter
      branch: main
      buildCommand: npm ci --include=dev && npm run build
      startCommand: npm run start
      healthCheckPath: /health
      envVars:
      - key: REFERRAL_CREDITS_ENABLED
        sync: false
      - key: CONCIERGE_TURN_TTL_SECONDS
        sync: false
      - key: ADMIN_EMAILS
        sync: false
      - key: ADMIN_USER
        sync: false
      - key: ADMIN_PASS
        sync: false
      - key: AUTO_VERIFY_SELFIES
        sync: false
      - key: FRONTEND_ORIGIN
        sync: false
      - key: JWT_SECRET
        sync: false
      - key: JWT_ACCESS_SECRET
        sync: false
      - key: NEXTAUTH_SECRET
        sync: false
      - key: NEXTAUTH_URL
        sync: false
      - key: GOOGLE_CLIENT_SECRET
        sync: false
      - key: GOOGLE_CLIENT_ID
        sync: false
      - key: ALLOWED_ORIGINS
        sync: false
      - key: VERIFY_BASE_URL
        sync: false
      - key: SENDGRID_FROM
        sync: false
      - key: SENDGRID_API_KEY
        sync: false
      - key: SELFIE_S3_SECRET_ACCESS_KEY
        sync: false
      - key: SELFIE_S3_ACCESS_KEY_ID
        sync: false
      - key: SELFIE_S3_REGION
        sync: false
      - key: SELFIE_S3_BUCKET
        sync: false
      - key: SELFIE_STORAGE_PROVIDER
        sync: false
      - key: SELFIE_CAPTURE_BASE_URL
        sync: false
      - key: SELFIE_STORAGE_ROOT
        sync: false
      - key: PAYPAL_WEBHOOK_ID
        sync: false
      - key: PAYPAL_CLIENT_SECRET
        sync: false
      - key: PAYPAL_CLIENT_ID
        sync: false
      - key: PAYPAL_ENV
        sync: false
      - key: PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP
        sync: false
      - key: PAYPAL_MERCHANT_ACCOUNT_ID
        sync: false
      - key: OPENAI_API_KEY
        sync: false
      - key: NODE_ENV
        sync: false
      - key: MIN_STEALTH_QUESTIONS
        sync: false
      - key: MATCHER_FAIRNESS_ENABLED
        sync: false
      - key: MAIL_REPLY_TO
        sync: false
      - key: MAIL_FROM
        sync: false
      - key: MAIL_FROM_EMAIL
        sync: false
      - key: MAIL_FROM_NAME
        sync: false
      - key: PHONE_VERIFICATION_PROVIDER
        sync: false
      - key: PHONE_VERIFICATION_MOCK_CODE
        sync: false
      - key: PHONE_DEFAULT_COUNTRY
        sync: false
      - key: PUBLIC_BASE_URL
        sync: false
      - key: QUIET_HOURS_LOCAL
        sync: false
      - key: RISK_ENABLE
        sync: false
      - key: SCENARIO_WEIGHT_MULTIPLIER
        sync: false
      - key: SENSITIVE_PREFS_ENABLED
        sync: false
      - key: SENSITIVE_PREFS_DEV_ALLOW_IMPLICIT
        sync: false
      - key: SENSITIVE_PREFS_RANKING_MODE
        sync: false
      - key: SENSITIVE_PREFS_STRICT_OPTIN
        sync: false
      - key: SMS_MAX_PER_DAY
        sync: false
      - key: STRIPE_SECRET_KEY
        sync: false
      - key: STRIPE_VERAMI_MONTHLY_PRICE_ID
        sync: false
      - key: TARGET_CONFIDENCE
        sync: false
      - key: TWILIO_ACCOUNT_SID
        sync: false
      - key: TWILIO_AUTH_TOKEN
        sync: false
      - key: TWILIO_MESSAGING_SERVICE_ID
        sync: false
      - key: TWILIO_VERIFY_SERVICE_SID
        sync: false
    - type: web
      name: verami-intake-web
      runtime: node
      region: oregon
      repo: https://github.com/tinatsntx/duet-concierge
      plan: starter
      branch: main
      buildCommand: npm ci --include=dev && npm --prefix apps/web run build
      startCommand: npm --prefix apps/web run start
      healthCheckPath: /health
      envVars:
      - key: ADMIN_PASS
        sync: false
      - key: ADMIN_USER
        sync: false
      - key: AI_MATCHMAKER
        sync: false
      - key: ALLOWED_ORIGINS
        sync: false
      - key: BRAND
        sync: false
      - key: CHAIN
        sync: false
      - key: GOOGLE_CLIENT_ID
        sync: false
      - key: GOOGLE_CLIENT_SECRET
        sync: false
      - key: JWT_ACCESS_SECRET
        sync: false
      - key: JWT_REFRESH_SECRET
        sync: false
      - key: JWT_SECRET
        sync: false
      - key: MAIL_FROM
        sync: false
      - key: MAIL_FROM_EMAIL
        sync: false
      - key: MAIL_FROM_NAME
        sync: false
      - key: MAIL_REPLY_TO
        sync: false
      - key: MATCHER_FAIRNESS_ENABLED
        sync: false
      - key: PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP
        sync: false
      - key: PAYPAL_WEBHOOK_ID
        sync: false
      - key: PHONE_DEFAULT_COUNTRY
        sync: false
      - key: PHONE_VERIFICATION_MOCK_CODE
        sync: false
      - key: SENDGRID_FROM
        sync: false
      - key: SENSITIVE_PREFS_DEV_ALLOWED
        sync: false
      - key: SENSITIVE_PREFS_ENABLED
        sync: false
      - key: SENSITIVE_PREFS_RANKING_MODE
        sync: false
      - key: SMTP_URL
        sync: false
      - key: STRIPE_SECRET_KEY
        sync: false
      - key: STRIPE_VERAMI_MONTHLY_PRICE_ID
        sync: false
      - key: TARGET_CONFIDENCE
        sync: false
      - key: TWILIO_ACCOUNT_SID
        sync: false
      - key: TWILIO_AUTH_TOKEN
        sync: false
      - key: TWILIO_MESSAGING_SERVICE_ID
        sync: false
      - key: TWILIO_VERIFY_SERVICE_SID
        sync: false
      - key: VERIFY_BASE_URL
        sync: false
      # ...other keys were present in the original blueprint and have been redacted.
    - type: web
      name: codex-backend
      runtime: docker
      region: oregon
      repo: https://github.com/tinatsntx/duet-concierge
      plan: standard
      branch: main
      dockerfilePath: apps/codex-backend/Dockerfile
      dockerContext: apps/codex-backend/.
      dockerCommand: node dist/server.js
      healthCheckPath: /health
      envVars:
      - key: ADMIN_EMAILS
        sync: false
      - key: ADMIN_PASS
        sync: false
      - key: ADMIN_USER
        sync: false
      - key: AI_MATCHMAKER
        sync: false
      - key: AUTO_VERIFY_SELFIES
        sync: false
      - key: CLIENT_DIR
        sync: false
      - key: CONCIERGE_DEBUG
        sync: false
      - key: CONCIERGE_PERSONA_ENHANCEMENT
        sync: false
      - key: FRONTEND_URL
        sync: false
      - key: GOOGLE_CLIENT_ID
        sync: false
      - key: GOOGLE_CLIENT_SECRET
        sync: false
      - key: JWT_ACCESS_SECRET
        sync: false
      - key: JWT_REFRESH_SECRET
        sync: false
      - key: NODE_ENV
        sync: false
      - key: OPENAI_API_KEY
        sync: false
      - key: PAYPAL_CLIENT_ID
        sync: false
      - key: PAYPAL_CLIENT_SECRET
        sync: false
      - key: PAYPAL_ENV
        sync: false
      - key: PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP
        sync: false
      - key: PAYPAL_WEBHOOK_ID
        sync: false
      - key: PHONE_DEFAULT_COUNTRY
        sync: false
      - key: SENDGRID_FROM
        sync: false
      - key: SENDGRID_API_KEY
        sync: false
      - key: SENSITIVE_PREFS_ENABLED
        sync: false
      - key: SENSITIVE_PREFS_DEV_ALLOWED
        sync: false
      - key: TWILIO_ACCOUNT_SID
        sync: false
      - key: TWILIO_AUTH_TOKEN
        sync: false
      - key: TWILIO_MESSAGING_SERVICE_ID
        sync: false
      - key: TWILIO_VERIFY_SERVICE_SID
        sync: false
      # ...other keys were present and have been redacted.
    - type: static
      name: verami-landing
      repo: https://github.com/tinatsntx/duet-concierge
      plan: static
      branch: main
      rootDir: landing
      buildCommand: npm ci --include=dev && npm run build
      staticPublishPath: landing/build
    - type: database
      name: duet-concierge-db
      databaseName: duet-concierge-db
      engine: postgresql
      plan: free
      region: oregon
      postgresMajorVersion: "16"
      diskSizeGB: 5
```

## Render Projects

- Verami - Production: duet-concierge, verami-intake-web, codex-backend, verami-landing, duet-concierge-db
- Verami - Archive: services not listed in the provided snapshot

## Service Inventory (Production)

| Service name | Type | Public domain(s) | Render subdomain | Region | Notes |
| --- | --- | --- | --- | --- | --- |
| duet-concierge | Web Service Node | api.verami.app | n/a | oregon | Do not rename service; may break internal hostnames. |
| verami-intake-web | Web Service Node | intake.verami.app | n/a | oregon | Do not rename service; may break internal hostnames. |
| codex-backend | Web Service Docker | n/a | n/a | oregon | Do not rename service; may break internal hostnames. |
| verami-landing | Static Site | verami.app, www.verami.app | n/a | n/a | Do not rename service; may break internal hostnames. |
| duet-concierge-db | Postgres | n/a | n/a | oregon | Do not rename service; may break internal hostnames. |

## Domain Map

- verami.app + www.verami.app -> verami-landing
- intake.verami.app -> verami-intake-web
- api.verami.app -> duet-concierge

## Blueprint Usage Notes

- This blueprint is documentation-first.
- Not safe to apply directly to production without adding secrets manually.
- Service names are part of internal hostnames; renaming can break private networking.
