import crypto from "crypto";
import { prisma } from "../db/prisma";
import { notifyNewAccountSignup } from "./signupNotification";

const OTP_EXPIRY_MINUTES = 10;
const OTP_LENGTH = 6;
const MAX_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_SEND = 5;
const RATE_LIMIT_VERIFY = 10;

type Bucket = { count: number; reset: number };

const sendBuckets = new Map<string, Bucket>();
const verifyBuckets = new Map<string, Bucket>();
const lockouts = new Map<string, number>();

function generateOtpCode(): string {
  return Array.from({ length: OTP_LENGTH }, () => Math.floor(Math.random() * 10)).join("");
}

function hashCode(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex");
}

function now() {
  return Date.now();
}

function rateLimit(map: Map<string, Bucket>, key: string, limit: number): boolean {
  const ts = now();
  const bucket = map.get(key);
  if (!bucket || bucket.reset < ts) {
    map.set(key, { count: 1, reset: ts + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  if (bucket.count >= limit) {
    return true;
  }
  bucket.count += 1;
  return false;
}

function isLocked(identifier: string): boolean {
  const until = lockouts.get(identifier);
  if (!until) return false;
  if (until < now()) {
    lockouts.delete(identifier);
    return false;
  }
  return true;
}

function lock(identifier: string) {
  lockouts.set(identifier, now() + LOCKOUT_MINUTES * 60_000);
}

export function hashIdentifier(identifier: string): string {
  return crypto.createHash("sha256").update(identifier.toLowerCase()).digest("hex");
}

export async function requestOtpForEmail(email: string, ip: string) {
  const identifier = email.toLowerCase();
  if (isLocked(identifier)) {
    throw new Error("otp_locked");
  }
  const sendKey = `${identifier}:${ip || "unknown"}`;
  const limited = rateLimit(sendBuckets, sendKey, RATE_LIMIT_SEND);
  if (limited) {
    throw new Error("otp_rate_limited");
  }

  const code = generateOtpCode();
  const codeHash = hashCode(code);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  await prisma.otpToken.create({
    data: {
      email: identifier,
      codeHash,
      expiresAt,
      attempts: 0
    },
  });

  return { code, expiresAt };
}

export async function verifyOtpForEmail(email: string, code: string, ip: string) {
  const identifier = email.toLowerCase();
  if (isLocked(identifier)) {
    throw new Error("otp_locked");
  }
  const verifyKey = `${identifier}:${ip || "unknown"}`;
  const limited = rateLimit(verifyBuckets, verifyKey, RATE_LIMIT_VERIFY);
  if (limited) {
    throw new Error("otp_rate_limited");
  }

  const tokens = await prisma.otpToken.findMany({
    where: {
      email: identifier,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
    take: 5,
  });

  if (!tokens.length) {
    throw new Error("otp_not_found");
  }

  const latest = tokens[0];

  if (latest.attempts >= MAX_ATTEMPTS) {
    lock(identifier);
    throw new Error("otp_attempts_exceeded");
  }

  const providedHash = hashCode(code);
  const match = providedHash === latest.codeHash;
  const nextAttempts = latest.attempts + 1;

  await prisma.otpToken.update({
    where: { id: latest.id },
    data: { attempts: { increment: 1 } },
  });

  if (!match) {
    if (nextAttempts >= MAX_ATTEMPTS) {
      lock(identifier);
      throw new Error("otp_attempts_exceeded");
    }
    throw new Error("otp_invalid");
  }

  await prisma.otpToken.deleteMany({ where: { email: identifier } });

  const existingUser = await prisma.user.findUnique({
    where: { email: identifier },
    select: { id: true },
  });
  const user = await prisma.user.upsert({
    where: { email: identifier },
    update: {
      isVerifiedToday: true,
      verificationRefreshedAt: new Date(),
    },
    create: {
      email: identifier,
      profile: {
        create: {
          displayName: email.split("@")[0] ?? "Friend",
          birthdate: new Date("1990-01-01"),
          visibility: "standard",
          bio: null,
          photos: [],
          consentMatchmaking: false,
          consentVerification: false,
        },
      },
    },
    include: { profile: true },
  });
  if (!existingUser) {
    void notifyNewAccountSignup({
      email: identifier,
      userId: user.id,
      source: "otp_verification",
    });
  }

  return user;
}

export function resetOtpGuards() {
  sendBuckets.clear();
  verifyBuckets.clear();
  lockouts.clear();
}
