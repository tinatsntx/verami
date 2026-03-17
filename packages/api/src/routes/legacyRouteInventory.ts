export const LEGACY_ROUTE_FILE_ALLOWLIST = [
  "accountDeletion.ts",
  "adminDeletion.ts",
  "conciergeSms.ts",
  "conciergeTemplates.ts",
  "flags.ts",
  "health.ts",
  "idv.ts",
  "launch.ts",
  "matches.ts",
  "moderation.ts",
  "openingMoves.ts",
  "privacy.ts",
  "profiles.ts",
  "proxy.ts",
  "reports.ts",
  "retiredMemberRoutes.ts",
  "verification.ts",
  "voiceCalls.ts",
  "webhooksTwilioSms.ts"
] as const;

export const LEGACY_BACKEND_GUARDRAIL_MESSAGE =
  "packages/api is legacy-only; add new member product routes to apps/backend instead.";
