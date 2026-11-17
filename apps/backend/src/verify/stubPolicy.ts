// Stub and mock trust providers (mock document verification, the /v1/verify mock
// flow) are refused in production unless ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION
// is explicitly enabled. Everything is read at call time so the decision follows
// the live environment.

export const STUB_OVERRIDE_ENV_KEY = "ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION";
export const MOCK_DOCUMENT_PROVIDER = "mock";

const TRUTHY_ENV_VALUES = new Set(["1", "true", "yes", "on"]);

export function areStubTrustProvidersAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  const isProduction = (env.NODE_ENV || "").trim().toLowerCase() === "production";
  if (!isProduction) {
    return true;
  }
  const override = (env[STUB_OVERRIDE_ENV_KEY] || "").trim().toLowerCase();
  return TRUTHY_ENV_VALUES.has(override);
}

type StoredDocumentVerification = {
  provider?: string | null;
  status?: string | null;
};

// The stored document status that may count toward a member's verification level,
// or null when there is none or it came from the mock provider while stubs are refused.
export function countableDocumentStatus(
  stored: StoredDocumentVerification | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const status = stored?.status ?? null;
  if (status === null) {
    return null;
  }
  const provider = (stored?.provider || "").trim().toLowerCase();
  if (provider === MOCK_DOCUMENT_PROVIDER && !areStubTrustProvidersAllowed(env)) {
    return null;
  }
  return status;
}
