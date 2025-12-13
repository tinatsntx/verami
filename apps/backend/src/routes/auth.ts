import { Router } from "express";

import { validate } from "../middleware/validate";
import { requestOtpForEmail, verifyOtpForEmail, hashIdentifier } from "../services/otpService";
import {
  requestOtpSchema,
  verifyOtpSchema,
  verificationConsentSchema,
} from "@duet/shared";
import { prisma } from "../db/prisma";

export const router = Router();

router.post("/request-otp", validate(requestOtpSchema), async (req, res) => {
  const { email } = req.body;
  const clientIp = req.ip ?? "unknown";
  try {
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

  const user = await prisma.user.upsert({
    where: { email: email.toLowerCase() },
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
      email: email.toLowerCase(),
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

  res.json({ ok: true, userId: user.id, consent: user.profile });
});
