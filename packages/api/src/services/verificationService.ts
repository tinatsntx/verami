import { randomInt } from "node:crypto";
import { Prisma, VerificationStatus } from "@prisma/client";
import { MockIdvProvider, CaptureBundle } from "@verami/idv";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { featureFlags } from "../featureFlags/sdk";
import {
  idvApproveCounter,
  idvDeclineCounter,
  idvRetryCounter,
  idvFalseAcceptCounter
} from "../analytics/metrics";
import { publishEvent } from "../events/eventBus";
import { recordIdvFunnel } from "../analytics/dashboards";

const provider = new MockIdvProvider();
type ProviderResult = Awaited<ReturnType<typeof provider.analyze>>;
type ProviderScores = ProviderResult["scores"];

const CAPTURE_TYPES = ["document_front", "document_back", "selfie_video"];
const CHALLENGE_SCRIPTS = [
  ["turn head left", "say the color of the sky"],
  ["smile", "blink twice", "say 'Verami'"],
  ["hold still", "turn head right", "raise eyebrows"]
];

function createUploadUrls(sessionId: string) {
  return CAPTURE_TYPES.map((type) => ({
    type,
    url: `https://uploads.verami.local/${sessionId}/${type}`
  }));
}

function pickChallenge() {
  return CHALLENGE_SCRIPTS[randomInt(CHALLENGE_SCRIPTS.length)];
}

function humanReviewRequired(regionCode?: string) {
  if (!regionCode) return false;
  return env.IDV_HUMAN_REVIEW_LOCALES.includes(regionCode.toUpperCase());
}

async function ensureConsent(userId: string, textVersion: string) {
  const existing = await prisma.consent.findFirst({
    where: { userId, type: "biometric_idv", textVersion }
  });
  if (existing) return existing.id;
  const consent = await prisma.consent.create({
    data: {
      userId,
      type: "biometric_idv",
      textVersion
    }
  });
  return consent.id;
}

async function countRecentAttempts(userId: string) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return prisma.verificationSession.count({
    where: {
      userId,
      createdAt: { gte: since }
    }
  });
}

export async function createVerificationSession(args: {
  userId: string;
  regionCode: string;
  consentVersion: string;
}) {
  if (!(await featureFlags.isEnabled("ai_only_idv_v1"))) {
    throw new Error("AI-only IDV disabled");
  }

  const regionCode = args.regionCode.trim().toUpperCase();
  const allowedRegions = env.AI_ONLY_IDV_ALLOWED_REGIONS;
  const aiAllowed = allowedRegions.includes(regionCode);
  const needsHumanReview = humanReviewRequired(regionCode) || !aiAllowed;

  const attempts = await countRecentAttempts(args.userId);
  if (attempts >= env.IDV_MAX_RETRIES) {
    throw new Error("Retry limit reached. Please try again later.");
  }
  if (attempts > 0) {
    idvRetryCounter.add(1);
    publishEvent("idv.retry", { userId: args.userId, attempt: attempts + 1 });
  }

  const consentId = await ensureConsent(args.userId, args.consentVersion);

  const ttlExpiresAt = new Date(Date.now() + env.IDV_CAPTURE_TTL_HOURS * 60 * 60 * 1000);
  const session = await prisma.verificationSession.create({
    data: {
      userId: args.userId,
      regionCode,
      attempt: attempts + 1,
      ttlExpiresAt,
      consentId
    }
  });

  const uploadUrls = createUploadUrls(session.id);
  const challengeScript = pickChallenge();

  await prisma.verificationSession.update({
    where: { id: session.id },
    data: {
      rawCaptures: {
        uploadUrls,
        challengeScript
      } as Prisma.InputJsonValue
    }
  });

  publishEvent("verification_attempted", {
    sessionId: session.id,
    userId: args.userId,
    regionCode
  });
  recordIdvFunnel("attempted");

  return {
    sessionId: session.id,
    uploadUrls,
    challengeScript,
    attempt: session.attempt,
    requiresHumanReview: needsHumanReview
  };
}

type CompletionPayload = {
  document: {
    mrz: string;
    frontQuality: number;
    backQuality: number;
    screenshotConfidence: number;
    printScanConfidence: number;
    docEmbedding: number[];
    nfcVerified?: boolean;
  };
  selfie: {
    embedding: number[];
    passiveLiveness: number;
    activeLiveness: number;
  };
  challengeResponses: string[];
};

function evaluateDecision(scores: ProviderScores) {
  const docOk = scores.document >= env.IDV_DOC_THRESHOLD;
  const faceOk = scores.face >= env.IDV_FACE_THRESHOLD;
  const livenessOk = scores.liveness >= env.IDV_LIVENESS_THRESHOLD;
  return { docOk, faceOk, livenessOk, approved: docOk && faceOk && livenessOk && scores.mrzChecksumValid };
}

export async function completeVerificationSession(args: {
  sessionId: string;
  userId: string;
  payload: CompletionPayload;
}) {
  const session = await prisma.verificationSession.findUnique({
    where: { id: args.sessionId },
    include: { user: true }
  });
  if (!session) throw new Error("Session not found");
  if (session.userId !== args.userId) throw new Error("Forbidden");
  if (session.status !== VerificationStatus.pending) {
    throw new Error("Session already decided");
  }

  const captureBundle: CaptureBundle = {
    document: args.payload.document,
    selfie: args.payload.selfie,
    challengeResponses: args.payload.challengeResponses
  };

  const result = await provider.analyze(captureBundle);
  const decision = evaluateDecision(result.scores);
  const reasons = new Set(result.reasons);
  const regionRequiresHuman = session.regionCode ? humanReviewRequired(session.regionCode) : false;
  const regionAllowed = session.regionCode ? env.AI_ONLY_IDV_ALLOWED_REGIONS.includes(session.regionCode) : true;
  const autoDecisionAllowed = regionAllowed && !regionRequiresHuman;

  if (!decision.docOk) reasons.add("document_score_low");
  if (!decision.faceOk) reasons.add("face_mismatch");
  if (!decision.livenessOk) reasons.add("liveness_low");
  if (!result.scores.mrzChecksumValid) reasons.add("mrz_checksum");
  if (!autoDecisionAllowed) reasons.add("human_review_required");

  const status =
    autoDecisionAllowed && decision.approved ? VerificationStatus.approved : VerificationStatus.declined;
  if (status === VerificationStatus.approved) {
    idvApproveCounter.add(1);
    publishEvent("idv.approved", { sessionId: session.id, userId: session.userId, scores: result.scores });
    publishEvent("verification_approved", { sessionId: session.id, userId: session.userId });
    recordIdvFunnel("approved");
  } else {
    idvDeclineCounter.add(1);
    publishEvent("idv.declined", { sessionId: session.id, userId: session.userId, reasons: Array.from(reasons) });
    publishEvent("verification_declined", { sessionId: session.id, userId: session.userId, reasons: Array.from(reasons) });
    recordIdvFunnel("declined");
  }
  if (result.suspect && decision.approved) {
    idvFalseAcceptCounter.add(1);
  }

  await prisma.verificationSession.update({
    where: { id: session.id },
    data: {
      status,
      scores: result.scores as Prisma.InputJsonValue,
      reasons: Array.from(reasons) as Prisma.InputJsonValue,
      rawCaptures: captureBundle as Prisma.InputJsonValue,
      ttlExpiresAt: new Date(Date.now() + env.IDV_CAPTURE_TTL_HOURS * 60 * 60 * 1000)
    }
  });

  if (status === VerificationStatus.approved) {
    await prisma.user.update({
      where: { id: session.userId },
      data: { verifiedAt: new Date() }
    });
  }

  return {
    status,
    scores: result.scores,
    reasons: Array.from(reasons),
    humanReviewRequired: !autoDecisionAllowed || regionRequiresHuman
  };
}

export async function getVerificationSession(id: string) {
  return prisma.verificationSession.findUnique({
    where: { id },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          displayName: true,
          verifiedAt: true
        }
      }
    }
  });
}

export async function pruneExpiredVerificationCaptures() {
  const now = new Date();
  const result = await prisma.verificationSession.updateMany({
    where: {
      ttlExpiresAt: { lte: now },
      rawCaptures: { not: Prisma.DbNull }
    },
    data: {
      rawCaptures: Prisma.DbNull
    }
  });
  return result.count;
}
