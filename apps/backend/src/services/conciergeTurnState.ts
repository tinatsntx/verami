import crypto from "crypto";
import type { ProfileState } from "@duet/conversational-profiler";

import { readStableRuntimeSecret } from "../config/runtimeSecrets";

type TurnStateEnvelope = {
  userId: string;
  sessionId: string;
  state: ProfileState;
  iat: number;
  exp: number;
};

export type DecodeTurnStateResult =
  | { ok: true; state: ProfileState; sessionId: string }
  | { ok: false; error: "expired" | "invalid" | "user_mismatch" };

function readStateSecret(): string {
  return readStableRuntimeSecret("CONCIERGE_STATE_SECRET");
}

function readTokenTtlSeconds(): number {
  const raw = Number(process.env.CONCIERGE_TURN_TTL_SECONDS ?? 60 * 60 * 2);
  return Number.isFinite(raw) ? raw : 60 * 60 * 2;
}

export function conciergeTurnTtlSeconds(): number {
  return readTokenTtlSeconds();
}

export function encodeConciergeTurnState(input: {
  userId: string;
  sessionId: string;
  state: ProfileState;
  issuedAtSeconds?: number;
}): string {
  const issuedAtSeconds = input.issuedAtSeconds ?? Math.floor(Date.now() / 1000);
  const ttlSeconds = readTokenTtlSeconds();
  const envelope: TurnStateEnvelope = {
    userId: input.userId,
    sessionId: input.sessionId,
    state: input.state,
    iat: issuedAtSeconds,
    exp: issuedAtSeconds + ttlSeconds
  };
  const payloadJson = JSON.stringify(envelope);
  const payload = Buffer.from(payloadJson, "utf8").toString("base64url");
  const signature = crypto.createHmac("sha256", readStateSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function decodeConciergeTurnState(
  token: string,
  expectedUserId: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): DecodeTurnStateResult {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return { ok: false, error: "invalid" };
  }

  const [payload, signature] = parts;
  try {
    const expectedBuffer = crypto.createHmac("sha256", readStateSecret()).update(payload).digest();
    const providedBuffer = Buffer.from(signature, "base64url");
    if (providedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)) {
      return { ok: false, error: "invalid" };
    }
  } catch {
    return { ok: false, error: "invalid" };
  }

  try {
    const envelopeJson = Buffer.from(payload, "base64url").toString("utf8");
    const parsed = JSON.parse(envelopeJson) as Partial<TurnStateEnvelope>;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.userId !== "string" ||
      typeof parsed.sessionId !== "string" ||
      typeof parsed.iat !== "number" ||
      typeof parsed.exp !== "number" ||
      typeof parsed.state !== "object" ||
      parsed.state === null
    ) {
      return { ok: false, error: "invalid" };
    }
    if (parsed.userId !== expectedUserId) {
      return { ok: false, error: "user_mismatch" };
    }
    if (parsed.exp <= nowSeconds) {
      return { ok: false, error: "expired" };
    }
    if (parsed.iat > nowSeconds + 300) {
      return { ok: false, error: "invalid" };
    }
    return { ok: true, state: parsed.state as ProfileState, sessionId: parsed.sessionId };
  } catch {
    return { ok: false, error: "invalid" };
  }
}
