import { Router, type RequestHandler } from "express";
import { z } from "zod";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

import { prisma } from "../db/prisma";
import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody, validateParams, validateQuery } from "../middleware/validate";
import { isGodModeRequest } from "../services/godMode";
import {
  buildCredentialRedirectUrl,
  buildCredentialVerifyUrl,
  credentialEmailCooldownMs,
  credentialTokenTtlMinutes,
  extractEmailDomain,
  generateVerificationToken,
  hashToken,
  isPublicEmailDomain,
  normalizeDomain,
  resolveCredentialRedirectBaseUrl,
  resolveCredentialVerifyBaseUrl,
  sendCredentialVerificationEmail
} from "../services/credentialClaims";

const credentialsEnabled = (): boolean => process.env.CREDENTIALS_ENABLED === "1";

const requireCredentialsEnabled: RequestHandler = (req, _res, next) => {
  if (credentialsEnabled()) {
    return next();
  }
  void isGodModeRequest(req)
    .then((godModeEnabled) => {
      if (godModeEnabled) {
        return next();
      }
      return next(new AppError(404, "NOT_FOUND", "Not found"));
    })
    .catch(next);
};

const sendVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const userId = (req as { user?: { id?: string } }).user?.id;
    const ip = typeof req.ip === "string" && req.ip.length ? req.ip : "unknown";
    return userId ?? ipKeyGenerator(ip);
  }
}) as unknown as RequestHandler;

const claimCreateSchema = z
  .object({
    type: z.enum(["education", "employer", "license"]),
    label: z.string().trim().min(2).max(200),
    domain: z.string().trim().max(200).optional().nullable(),
    licenseState: z.string().trim().max(32).optional().nullable(),
    licenseNumber: z.string().trim().max(128).optional().nullable(),
    method: z.enum(["domain_email", "self_attested"]).optional(),
    meta: z.record(z.any()).optional().nullable()
  })
  .strict();

const claimIdParamsSchema = z
  .object({
    id: z.string().uuid()
  })
  .strict();

const sendVerifySchema = z
  .object({
    email: z.string().trim().email()
  })
  .strict();

const verifyQuerySchema = z
  .object({
    token: z.string().trim().min(8)
  })
  .strict();

type CredentialClaimRecord = {
  id: string;
  type: string;
  label: string;
  domain: string | null;
  licenseState: string | null;
  licenseNumber: string | null;
  status: string;
  method: string;
  verificationEmail: string | null;
  verificationEmailSentAt: Date | null;
  verifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const serializeClaim = (claim: CredentialClaimRecord) => ({
  id: claim.id,
  type: claim.type,
  label: claim.label,
  domain: claim.domain,
  licenseState: claim.licenseState,
  licenseNumber: claim.licenseNumber,
  status: claim.status,
  method: claim.method,
  verificationEmail: claim.verificationEmail,
  verificationEmailSentAt: claim.verificationEmailSentAt ? claim.verificationEmailSentAt.toISOString() : null,
  verifiedAt: claim.verifiedAt ? claim.verifiedAt.toISOString() : null,
  createdAt: claim.createdAt.toISOString(),
  updatedAt: claim.updatedAt.toISOString()
});

const publicRouter = Router();

publicRouter.get(
  "/verify",
  requireCredentialsEnabled,
  validateQuery(verifyQuerySchema),
  asyncHandler(async (req, res) => {
    const { token } = req.query as z.infer<typeof verifyQuerySchema>;
    const tokenHash = hashToken(token);
    const redirectBase = resolveCredentialRedirectBaseUrl();

    const claim = await prisma.credentialClaim.findFirst({
      where: { verificationTokenHash: tokenHash }
    });

    if (!claim) {
      return res.redirect(buildCredentialRedirectUrl(redirectBase, false, "invalid_token"));
    }

    if (claim.method !== "domain_email") {
      return res.redirect(buildCredentialRedirectUrl(redirectBase, false, "invalid_method"));
    }

    if (claim.status === "rejected") {
      return res.redirect(buildCredentialRedirectUrl(redirectBase, false, "rejected"));
    }

    if (claim.status === "verified") {
      return res.redirect(buildCredentialRedirectUrl(redirectBase, true));
    }

    if (!claim.verificationTokenExpiresAt || claim.verificationTokenExpiresAt < new Date()) {
      return res.redirect(buildCredentialRedirectUrl(redirectBase, false, "expired"));
    }

    await prisma.credentialClaim.update({
      where: { id: claim.id },
      data: {
        status: "verified",
        verifiedAt: new Date()
      }
    });

    return res.redirect(buildCredentialRedirectUrl(redirectBase, true));
  })
);

const router = Router();
router.use(requireCredentialsEnabled);

router.post(
  "/",
  validateBody(claimCreateSchema),
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }

    const payload = req.body as z.infer<typeof claimCreateSchema>;
    const normalizedDomain = normalizeDomain(payload.domain);
    if (payload.domain && !normalizedDomain) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid domain", {
        reason: "invalid_domain",
        fields: { domain: ["Enter a valid domain."] }
      });
    }

    const method = payload.method ?? (normalizedDomain ? "domain_email" : "self_attested");

    if (method === "domain_email") {
      if (!normalizedDomain) {
        throw new AppError(400, "VALIDATION_ERROR", "Domain required", {
          reason: "domain_required",
          fields: { domain: ["Add a work or school domain."] }
        });
      }
      if (isPublicEmailDomain(normalizedDomain)) {
        throw new AppError(400, "VALIDATION_ERROR", "Domain not eligible for verification", {
          reason: "public_email_domain",
          fields: { domain: ["Use a work or school domain (not a public email provider)."] }
        });
      }
    }

    const claim = await prisma.credentialClaim.create({
      data: {
        userId,
        type: payload.type,
        label: payload.label.trim(),
        domain: normalizedDomain,
        licenseState: payload.licenseState?.trim() || null,
        licenseNumber: payload.licenseNumber?.trim() || null,
        status: "unverified",
        method,
        meta: payload.meta ?? undefined
      }
    });

    res.json({ ok: true, claim: serializeClaim(claim as CredentialClaimRecord) });
  })
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    const claims = await prisma.credentialClaim.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" }
    });
    res.json({ ok: true, items: claims.map((claim) => serializeClaim(claim as CredentialClaimRecord)) });
  })
);

router.delete(
  "/:id",
  validateParams(claimIdParamsSchema),
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    const { id } = req.params as z.infer<typeof claimIdParamsSchema>;
    const result = await prisma.credentialClaim.deleteMany({ where: { id, userId } });
    if (!result.count) {
      throw new AppError(404, "NOT_FOUND", "Claim not found", { reason: "claim_not_found" });
    }
    res.json({ ok: true });
  })
);

router.post(
  "/:id/send-verify",
  sendVerifyLimiter,
  validateParams(claimIdParamsSchema),
  validateBody(sendVerifySchema),
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }

    const { id } = req.params as z.infer<typeof claimIdParamsSchema>;
    const { email } = req.body as z.infer<typeof sendVerifySchema>;
    const normalizedEmail = email.trim().toLowerCase();

    const claim = await prisma.credentialClaim.findUnique({ where: { id } });
    if (!claim || claim.userId !== userId) {
      throw new AppError(404, "NOT_FOUND", "Claim not found", { reason: "claim_not_found" });
    }

    if (claim.method !== "domain_email") {
      throw new AppError(400, "VALIDATION_ERROR", "Claim is not eligible for domain verification", {
        reason: "invalid_method"
      });
    }

    if (claim.status === "rejected") {
      throw new AppError(409, "CONFLICT", "Claim was rejected", { reason: "claim_rejected" });
    }

    if (claim.status === "verified") {
      return res.json({ ok: true, alreadyVerified: true });
    }

    const emailDomain = extractEmailDomain(normalizedEmail);
    if (!emailDomain) {
      throw new AppError(400, "VALIDATION_ERROR", "Invalid email", {
        reason: "invalid_email",
        fields: { email: ["Enter a valid work or school email address."] }
      });
    }

    if (isPublicEmailDomain(emailDomain)) {
      throw new AppError(400, "VALIDATION_ERROR", "Public email domains are not allowed", {
        reason: "public_email_domain",
        fields: { email: ["Use a work or school email address instead of a public provider."] }
      });
    }

    const claimDomain = claim.domain ?? emailDomain;
    if (claim.domain && claimDomain !== emailDomain) {
      throw new AppError(400, "VALIDATION_ERROR", "Email domain does not match claim", {
        reason: "domain_mismatch",
        fields: { email: [`Use an email address at ${claim.domain}.`] }
      });
    }

    const cooldownMs = credentialEmailCooldownMs();
    if (claim.verificationEmailSentAt) {
      const elapsed = Date.now() - claim.verificationEmailSentAt.getTime();
      if (elapsed < cooldownMs) {
        throw new AppError(429, "RATE_LIMITED", "Verification email recently sent", {
          reason: "cooldown_active",
          retryInMs: cooldownMs - elapsed
        });
      }
    }

    const now = new Date();
    const tokenPayload = generateVerificationToken(now);
    const verifyBaseUrl = resolveCredentialVerifyBaseUrl(req);
    const verifyUrl = buildCredentialVerifyUrl(verifyBaseUrl, tokenPayload.token);
    const ttlMinutes = credentialTokenTtlMinutes();

    await prisma.credentialClaim.update({
      where: { id: claim.id },
      data: {
        domain: claimDomain,
        verificationEmail: normalizedEmail,
        verificationTokenHash: tokenPayload.tokenHash,
        verificationTokenExpiresAt: tokenPayload.expiresAt,
        verificationEmailSentAt: now,
        status: "pending"
      }
    });

    try {
      await sendCredentialVerificationEmail({
        to: normalizedEmail,
        label: claim.label,
        domain: claimDomain,
        verifyUrl,
        ttlMinutes
      });
    } catch (error) {
      await prisma.credentialClaim.update({
        where: { id: claim.id },
        data: {
          verificationTokenHash: null,
          verificationTokenExpiresAt: null,
          verificationEmailSentAt: null,
          status: "unverified"
        }
      });
      throw new AppError(503, "UPSTREAM_UNAVAILABLE", "Verification email unavailable", {
        reason: (error as any)?.code ?? "send_failed",
        retryable: true
      });
    }

    res.json({
      ok: true,
      status: "pending",
      verificationEmailSentAt: now.toISOString()
    });
  })
);

export { router, publicRouter };
