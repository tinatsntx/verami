import crypto from "crypto";

import { prisma } from "../db/prisma";

const OTP_EXPIRY_MINUTES = 10;
const OTP_LENGTH = 6;
const MAX_ATTEMPTS = 5;

function generateOtpCode(): string {
  return Array.from({ length: OTP_LENGTH }, () => Math.floor(Math.random() * 10)).join("");
}

function hashCode(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex");
}

export async function requestOtpForEmail(email: string) {
  const code = generateOtpCode();
  const codeHash = hashCode(code);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  await prisma.otpToken.create({
    data: {
      email: email.toLowerCase(),
      codeHash,
      expiresAt,
    },
  });

  return { code, expiresAt };
}

export async function verifyOtpForEmail(email: string, code: string) {
  const tokens = await prisma.otpToken.findMany({
    where: {
      email: email.toLowerCase(),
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
    throw new Error("otp_attempts_exceeded");
  }

  const providedHash = hashCode(code);
  const match = providedHash === latest.codeHash;

  await prisma.otpToken.update({
    where: { id: latest.id },
    data: { attempts: { increment: 1 } },
  });

  if (!match) {
    throw new Error("otp_invalid");
  }

  await prisma.otpToken.deleteMany({ where: { email: email.toLowerCase() } });

  const user = await prisma.user.upsert({
    where: { email: email.toLowerCase() },
    update: {
      isVerifiedToday: true,
      verificationRefreshedAt: new Date(),
    },
    create: {
      email: email.toLowerCase(),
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

  return user;
}