import crypto from "node:crypto";
import JSZip from "jszip";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { createLogger } from "../lib/logger";

const logger = createLogger("data-export");

export type DataExportSummary = {
  jobId: string;
  status: string;
  expiresAt?: Date;
  downloadToken?: string | null;
};

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export async function requestUserDataExport(userId: string): Promise<DataExportSummary> {
  const recent = await prisma.dataExportJob.findFirst({
    where: {
      userId,
      requestedAt: { gte: new Date(Date.now() - ONE_DAY_MS) }
    },
    orderBy: { requestedAt: "desc" }
  });
  if (recent && recent.status === "ready" && recent.expiresAt > new Date()) {
    return summarizeJob(recent);
  }
  if (recent && recent.status === "pending") {
    return summarizeJob(recent);
  }

  const payload = await buildExportPayload(userId);
  const expiresAt = new Date(Date.now() + env.DATA_EXPORT_TTL_HOURS * 3600 * 1000);
  const downloadToken = crypto.randomUUID();

  const job = await prisma.dataExportJob.create({
    data: {
      userId,
      status: "ready",
      payload,
      expiresAt,
      downloadToken,
      completedAt: new Date()
    }
  });

  return summarizeJob(job);
}

export async function getLatestDataExport(userId: string): Promise<DataExportSummary | null> {
  const job = await prisma.dataExportJob.findFirst({
    where: { userId },
    orderBy: { requestedAt: "desc" }
  });
  if (!job) return null;
  if (job.status === "ready" && job.expiresAt < new Date()) {
    await prisma.dataExportJob.update({
      where: { id: job.id },
      data: { status: "expired" }
    });
    return { ...summarizeJob(job), status: "expired" };
  }
  return summarizeJob(job);
}

export async function getExportDownload(userId: string, token: string) {
  const job = await prisma.dataExportJob.findFirst({
    where: { userId, downloadToken: token }
  });
  if (!job || job.status !== "ready" || !job.payload) {
    return null;
  }
  if (job.expiresAt < new Date()) {
    await prisma.dataExportJob.update({
      where: { id: job.id },
      data: { status: "expired" }
    });
    return null;
  }
  return {
    filename: `verami-account-export-${job.userId}.zip`,
    buffer: Buffer.from(job.payload)
  };
}

function summarizeJob(job: { id: string; status: string; expiresAt: Date; downloadToken: string | null }) {
  return {
    jobId: job.id,
    status: job.status,
    expiresAt: job.expiresAt,
    downloadToken: job.downloadToken
  };
}

async function buildExportPayload(userId: string) {
  const zip = new JSZip();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      contactPrefs: true,
      conciergeMessages: true,
      dataDeletionRequests: true
    }
  });
  const matches = await prisma.match.findMany({
    where: {
      OR: [{ userAId: userId }, { userBId: userId }]
    },
    take: 100
  });
  const messages = await prisma.conciergeMessageLog.findMany({ where: { userId } });
  const inbound = await prisma.inboundMessage.findMany({ where: { fromE164: user?.phoneNumber } });

  zip.file("account.json", JSON.stringify({ user, matches }, null, 2));
  zip.file("messages.json", JSON.stringify({ concierge: messages, inbound }, null, 2));
  if (user?.conciergeMessages?.length) {
    zip.file("metrics.json", JSON.stringify({ concierge: user.conciergeMessages.length }, null, 2));
  }

  try {
    return await zip.generateAsync({ type: "nodebuffer" });
  } catch (error) {
    logger.error({ err: error }, "failed to generate export zip");
    throw error;
  }
}
