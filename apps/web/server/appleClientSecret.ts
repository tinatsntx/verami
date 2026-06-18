import jwt from "jsonwebtoken";

export const APPLE_TOKEN_AUDIENCE = "https://appleid.apple.com";
export const APPLE_CLIENT_SECRET_TTL_SECONDS = 60 * 60 * 24 * 180;

type AppleClientSecretInput = {
  clientId: string;
  teamId: string;
  keyId: string;
  privateKey: string;
  now?: Date;
  expiresInSeconds?: number;
};

export type AppleProviderCredentials = {
  clientId: string;
  clientSecret: string;
};

const trimEnv = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

const readAppleClientId = (env: NodeJS.ProcessEnv): string | undefined => {
  const appleClientId = trimEnv(env.APPLE_CLIENT_ID);
  const appleServiceId = trimEnv(env.APPLE_SERVICE_ID);

  if (appleClientId && appleServiceId && appleClientId !== appleServiceId) {
    throw new Error("APPLE_CLIENT_ID and APPLE_SERVICE_ID must match for Sign in with Apple web auth.");
  }

  return appleClientId ?? appleServiceId;
};

export const normalizeApplePrivateKey = (rawPrivateKey: string): string => {
  let privateKey = rawPrivateKey.trim();

  if (privateKey.startsWith('"') && privateKey.endsWith('"')) {
    try {
      privateKey = JSON.parse(privateKey) as string;
    } catch {
      privateKey = privateKey.slice(1, -1);
    }
  }

  privateKey = privateKey.replace(/\\n/g, "\n").trim();

  if (!privateKey.includes("-----BEGIN PRIVATE KEY-----") && /^[A-Za-z0-9+/=\s]+$/.test(privateKey)) {
    const decoded = Buffer.from(privateKey.replace(/\s/g, ""), "base64").toString("utf8").trim();
    if (decoded.includes("-----BEGIN PRIVATE KEY-----")) {
      privateKey = decoded;
    }
  }

  if (
    !privateKey.includes("-----BEGIN PRIVATE KEY-----") ||
    !privateKey.includes("-----END PRIVATE KEY-----")
  ) {
    throw new Error("APPLE_PRIVATE_KEY must be a valid .p8 private key.");
  }

  return privateKey;
};

export const createAppleClientSecret = ({
  clientId,
  teamId,
  keyId,
  privateKey,
  now = new Date(),
  expiresInSeconds = APPLE_CLIENT_SECRET_TTL_SECONDS,
}: AppleClientSecretInput): string => {
  const issuedAt = Math.floor(now.getTime() / 1000);

  return jwt.sign({ iat: issuedAt }, normalizeApplePrivateKey(privateKey), {
    algorithm: "ES256",
    audience: APPLE_TOKEN_AUDIENCE,
    expiresIn: expiresInSeconds,
    issuer: teamId,
    keyid: keyId,
    subject: clientId,
    header: {
      alg: "ES256",
      kid: keyId,
    },
    mutatePayload: false,
  });
};

export const resolveAppleProviderCredentials = (
  env: NodeJS.ProcessEnv = process.env,
): AppleProviderCredentials | null => {
  const clientId = readAppleClientId(env);
  const explicitClientSecret = trimEnv(env.APPLE_CLIENT_SECRET);
  const teamId = trimEnv(env.APPLE_TEAM_ID);
  const keyId = trimEnv(env.APPLE_KEY_ID);
  const privateKey = trimEnv(env.APPLE_PRIVATE_KEY);
  const providedKeyFieldCount = [teamId, keyId, privateKey].filter(Boolean).length;

  if (!clientId && !explicitClientSecret && providedKeyFieldCount === 0) {
    return null;
  }

  if (!clientId) {
    throw new Error("Missing APPLE_CLIENT_ID or APPLE_SERVICE_ID for Sign in with Apple.");
  }

  if (providedKeyFieldCount > 0 && providedKeyFieldCount < 3) {
    throw new Error("APPLE_TEAM_ID, APPLE_KEY_ID, and APPLE_PRIVATE_KEY are all required for Apple client secret generation.");
  }

  if (teamId && keyId && privateKey) {
    return {
      clientId,
      clientSecret: createAppleClientSecret({
        clientId,
        teamId,
        keyId,
        privateKey,
      }),
    };
  }

  if (explicitClientSecret) {
    return { clientId, clientSecret: explicitClientSecret };
  }

  throw new Error(
    "Sign in with Apple requires APPLE_TEAM_ID, APPLE_KEY_ID, and APPLE_PRIVATE_KEY, or a pre-generated APPLE_CLIENT_SECRET.",
  );
};
