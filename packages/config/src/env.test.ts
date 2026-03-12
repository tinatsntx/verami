import { describe, it, expect } from "vitest";
import { loadEnv, EnvValidationError, redactEnvValues } from "./env";

describe("loadEnv", () => {
  it("parses valid inputs correctly, filling in default values", () => {
    const env = loadEnv({});
    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(4000);
    expect(env.OPENAI_MODEL).toBe("gpt-5.2");
    expect(env.STAKE_DEFAULT_CENTS).toBe(500);
    expect(env.PILOT_CITY).toBe("Dallas");
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.OTP_RATE_LIMIT_PER_MIN).toBe(5);
  });

  it("coerces numbers properly", () => {
    const env = loadEnv({ PORT: "8080", STAKE_DEFAULT_CENTS: "100" });
    expect(env.PORT).toBe(8080);
    expect(env.STAKE_DEFAULT_CENTS).toBe(100);
  });

  it("throws EnvValidationError when validation fails", () => {
    expect(() => loadEnv({ PORT: "-1" })).toThrow(EnvValidationError);
    expect(() => loadEnv({ DATABASE_URL: "not-a-url" })).toThrow(EnvValidationError);
    expect(() => loadEnv({ LOG_LEVEL: "invalid" })).toThrow(EnvValidationError);
  });

  it("trims string values", () => {
    const env = loadEnv({ DATABASE_URL: "  http://example.com  " });
    expect(env.DATABASE_URL).toBe("http://example.com");
  });
});

describe("redactEnvValues", () => {
  it("leaves normal keys unmodified", () => {
    const input = { PORT: "4000", DATABASE_URL: "http://example.com" };
    const output = redactEnvValues(input);
    expect(output.PORT).toBe("4000");
    expect(output.DATABASE_URL).toBe("http://example.com");
  });

  it("redacts sensitive keys", () => {
    const input = { OPENAI_API_KEY: "12345678" };
    const output = redactEnvValues(input);
    expect(output.OPENAI_API_KEY).toBe("12****78");
  });

  it("redacts short sensitive values (<= 4 chars) as ****", () => {
    const input = { STRIPE_SECRET_KEY: "123" };
    const output = redactEnvValues(input);
    expect(output.STRIPE_SECRET_KEY).toBe("****");
  });

  it("redacts longer sensitive values as XX****YY", () => {
    const input = { STRIPE_WEBHOOK_SECRET: "ABCDEFGH" };
    const output = redactEnvValues(input);
    expect(output.STRIPE_WEBHOOK_SECRET).toBe("AB****GH");
  });
});
