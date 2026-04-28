import { Router, type Request } from "express";

import { validate } from "../middleware/validate";
import { requestOtpForEmail, verifyOtpForEmail, hashIdentifier } from "../services/otpService";
import {
  requestOtpSchema,
  verifyOtpSchema,
  verificationConsentSchema,
} from "@duet/shared";
import { prisma } from "../db/prisma";
import { verifyTurnstileToken } from "../services/turnstile";
import { AppError } from "../middleware/errors";
import { notifyNewAccountSignup } from "../services/signupNotification";

export const router = Router();

const TURNSTILE_ERROR_MESSAGE = "Complete the security check and try again.";

function readTurnstileToken(req: Request): string | null {
  const headerToken = req.get("x-turnstile-token");
  if (typeof headerToken === "string" && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const bodyToken = (req.body as { turnstileToken?: unknown } | undefined)?.turnstileToken;
  if (typeof bodyToken === "string" && bodyToken.trim().length > 0) {
    return bodyToken.trim();
  }
  return null;
}

async function requireTurnstile(req: Request): Promise<void> {
  const result = await verifyTurnstileToken(readTurnstileToken(req), req.ip ?? undefined);
  if (result.success) {
    return;
  }
  throw new AppError(400, "VALIDATION_ERROR", TURNSTILE_ERROR_MESSAGE, {
    reason: result.reason === "missing_token" ? "turnstile_required" : "turnstile_failed",
    fields: { turnstileToken: [TURNSTILE_ERROR_MESSAGE] },
    retryable: result.reason === "service_unavailable",
  });
}

router.post("/request-otp", validate(requestOtpSchema), async (req, res) => {
  const { email } = req.body;
  const clientIp = req.ip ?? "unknown";
  try {
    await requireTurnstile(req);
    const { code, expiresAt } = await requestOtpForEmail(email, clientIp);

    const payload: { ok: boolean; expiresAt: string; debugCode?: string } = {
      ok: true,
      expiresAt: expiresAt.toISOString(),
    };

    if (process.env.OTP_TEST_MODE === "true") {
      payload.debugCode = code;
    }

    console.info(
      JSON.stringify({
        event: "otp.request",
        requestId: (req as any).requestId,
        identifier: hashIdentifier(email),
        ip: clientIp,
        ok: true
      })
    );

    res.json(payload);
  } catch (error: any) {
    if (typeof error?.message === "string" && error.message.startsWith("otp_")) {
      console.warn(
        JSON.stringify({
          event: "otp.request",
          requestId: (req as any).requestId,
          identifier: hashIdentifier(email),
          ip: clientIp,
          ok: false,
          error: error.message
        })
      );
      return res.status(429).json({ ok: false, error: error.message });
    }
    throw error;
  }
});

router.post("/verify-otp", validate(verifyOtpSchema), async (req, res) => {
  const { email, code } = req.body;
  const clientIp = req.ip ?? "unknown";

  try {
    const user = await verifyOtpForEmail(email, code, clientIp);
    console.info(
      JSON.stringify({
        event: "otp.verify",
        requestId: (req as any).requestId,
        identifier: hashIdentifier(email),
        ip: clientIp,
        ok: true
      })
    );
    res.json({ ok: true, userId: user.id });
  } catch (error: any) {
    if (typeof error?.message === "string" && error.message.startsWith("otp_")) {
      const status = error.message === "otp_invalid" ? 400 : 429;
      console.warn(
        JSON.stringify({
          event: "otp.verify",
          requestId: (req as any).requestId,
          identifier: hashIdentifier(email),
          ip: clientIp,
          ok: false,
          error: error.message
        })
      );
      return res.status(status).json({ ok: false, error: error.message });
    }
    throw error;
  }
});

router.post("/consent", validate(verificationConsentSchema), async (req, res) => {
  const { email, consentMatchmaking, consentVerification } = req.body;
  const normalizedEmail = email.toLowerCase();
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });

  const user = await prisma.user.upsert({
    where: { email: normalizedEmail },
    update: {
      profile: {
        upsert: {
          update: {
            consentMatchmaking,
            consentVerification,
          },
          create: {
            displayName: email.split("@")[0] ?? "Friend",
            birthdate: new Date("1990-01-01"),
            visibility: "standard",
            bio: null,
            photos: [],
            consentMatchmaking,
            consentVerification,
          },
        },
      },
    },
    create: {
      email: normalizedEmail,
      profile: {
        create: {
          displayName: email.split("@")[0] ?? "Friend",
          birthdate: new Date("1990-01-01"),
          visibility: "standard",
          bio: null,
          photos: [],
          consentMatchmaking,
          consentVerification,
        },
      },
    },
    include: { profile: true },
  });
  if (!existingUser) {
    void notifyNewAccountSignup({
      email: normalizedEmail,
      userId: user.id,
      source: "auth_consent",
    });
  }

  res.json({ ok: true, userId: user.id, consent: user.profile });
});
