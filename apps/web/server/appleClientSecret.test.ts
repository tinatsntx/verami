// @vitest-environment node

import { generateKeyPairSync } from "node:crypto";

import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";

import {
  APPLE_CLIENT_SECRET_TTL_SECONDS,
  APPLE_TOKEN_AUDIENCE,
  createAppleClientSecret,
  normalizeApplePrivateKey,
  resolveAppleProviderCredentials,
} from "./appleClientSecret";

const createTestKeyPair = () =>
  generateKeyPairSync("ec", {
    namedCurve: "P-256",
    privateKeyEncoding: {
      format: "pem",
      type: "pkcs8",
    },
    publicKeyEncoding: {
      format: "pem",
      type: "spki",
    },
  });

describe("Apple client secret generation", () => {
  it("normalizes escaped and base64-encoded Apple private keys", () => {
    const { privateKey } = createTestKeyPair();
    const escaped = privateKey.replace(/\n/g, "\\n");
    const encoded = Buffer.from(privateKey, "utf8").toString("base64");

    expect(normalizeApplePrivateKey(escaped)).toBe(privateKey.trim());
    expect(normalizeApplePrivateKey(encoded)).toBe(privateKey.trim());
  });

  it("returns null when Apple is completely unconfigured", () => {
    expect(resolveAppleProviderCredentials({} as NodeJS.ProcessEnv)).toBeNull();
  });

  it("uses a pre-generated client secret when key material is not present", () => {
    expect(
      resolveAppleProviderCredentials({
        APPLE_CLIENT_ID: "app.verami.web",
        APPLE_CLIENT_SECRET: "pre-generated-secret",
      } as NodeJS.ProcessEnv),
    ).toEqual({
      clientId: "app.verami.web",
      clientSecret: "pre-generated-secret",
    });
  });

  it("fails closed on partial Apple key material without leaking private values", () => {
    const { privateKey } = createTestKeyPair();

    expect(() =>
      resolveAppleProviderCredentials({
        APPLE_CLIENT_ID: "app.verami.web",
        APPLE_TEAM_ID: "TEAMID1234",
        APPLE_PRIVATE_KEY: privateKey,
      } as NodeJS.ProcessEnv),
    ).toThrow("APPLE_TEAM_ID, APPLE_KEY_ID, and APPLE_PRIVATE_KEY are all required");
  });

  it("generates a signed ES256 client secret with Apple-required claims", () => {
    const { privateKey, publicKey } = createTestKeyPair();
    const now = new Date("2026-01-15T12:00:00.000Z");
    const issuedAt = Math.floor(now.getTime() / 1000);
    const token = createAppleClientSecret({
      clientId: "app.verami.web",
      teamId: "TEAMID1234",
      keyId: "KEYID12345",
      privateKey,
      now,
    });

    const decodedHeader = jwt.decode(token, { complete: true })?.header;
    const verified = jwt.verify(token, publicKey, {
      algorithms: ["ES256"],
      audience: APPLE_TOKEN_AUDIENCE,
      clockTimestamp: issuedAt,
      issuer: "TEAMID1234",
      subject: "app.verami.web",
    }) as jwt.JwtPayload;

    expect(decodedHeader).toMatchObject({ alg: "ES256", kid: "KEYID12345" });
    expect(verified).toMatchObject({
      aud: APPLE_TOKEN_AUDIENCE,
      iss: "TEAMID1234",
      sub: "app.verami.web",
      iat: issuedAt,
      exp: issuedAt + APPLE_CLIENT_SECRET_TTL_SECONDS,
    });
  });
});
