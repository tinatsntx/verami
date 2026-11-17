import { describe, expect, it } from "vitest";

import { areStubTrustProvidersAllowed, countableDocumentStatus } from "./stubPolicy";

const production = (override?: string): NodeJS.ProcessEnv =>
  override === undefined
    ? { NODE_ENV: "production" }
    : { NODE_ENV: "production", ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION: override };

describe("areStubTrustProvidersAllowed", () => {
  it("allows stubs outside production", () => {
    expect(areStubTrustProvidersAllowed({ NODE_ENV: "test" })).toBe(true);
    expect(areStubTrustProvidersAllowed({ NODE_ENV: "development" })).toBe(true);
    expect(areStubTrustProvidersAllowed({})).toBe(true);
  });

  it("refuses stubs in production without the override", () => {
    expect(areStubTrustProvidersAllowed(production())).toBe(false);
    expect(areStubTrustProvidersAllowed({ NODE_ENV: " Production " })).toBe(false);
  });

  it.each(["1", "true", "yes", "on", " TRUE "])("allows stubs in production when the override is %j", (value) => {
    expect(areStubTrustProvidersAllowed(production(value))).toBe(true);
  });

  it.each(["", "0", "false", "no", "off", "enabled"])("refuses stubs in production when the override is %j", (value) => {
    expect(areStubTrustProvidersAllowed(production(value))).toBe(false);
  });

  it("reads process.env at call time by default", () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalOverride = process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION;
      expect(areStubTrustProvidersAllowed()).toBe(false);
      process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION = "yes";
      expect(areStubTrustProvidersAllowed()).toBe(true);
    } finally {
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
      if (originalOverride === undefined) delete process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION;
      else process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION = originalOverride;
    }
  });
});

describe("countableDocumentStatus", () => {
  const mockVerified = { provider: "mock", status: "verified" };

  it("drops a mock-issued status in production without the override", () => {
    expect(countableDocumentStatus(mockVerified, production())).toBeNull();
    expect(countableDocumentStatus({ provider: " MOCK ", status: "verified" }, production())).toBeNull();
  });

  it("keeps a mock-issued status in production with the override", () => {
    expect(countableDocumentStatus(mockVerified, production("true"))).toBe("verified");
  });

  it("keeps a mock-issued status outside production", () => {
    expect(countableDocumentStatus(mockVerified, { NODE_ENV: "test" })).toBe("verified");
  });

  it("keeps a non-mock status in production", () => {
    expect(countableDocumentStatus({ provider: "persona", status: "verified" }, production())).toBe("verified");
    expect(countableDocumentStatus({ provider: "persona", status: "pending" }, production())).toBe("pending");
  });

  it("returns null when nothing is stored", () => {
    expect(countableDocumentStatus(null, { NODE_ENV: "test" })).toBeNull();
    expect(countableDocumentStatus(undefined, production())).toBeNull();
    expect(countableDocumentStatus({ provider: "persona", status: null }, production())).toBeNull();
  });
});
