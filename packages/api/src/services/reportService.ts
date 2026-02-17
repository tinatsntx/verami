import { prisma } from "../lib/prisma";
import { publishEvent } from "../events/eventBus";
import { recordSafetyKpi } from "../analytics/dashboards";
import { processModerationEvent } from "./moderationService";

type ReportServicePrismaClient = Pick<typeof prisma, "callSession" | "report">;

const defaultPrismaClient: ReportServicePrismaClient = prisma;
let prismaClient: ReportServicePrismaClient = defaultPrismaClient;

export function __setReportServicePrismaClientForTests(client?: ReportServicePrismaClient): void {
  prismaClient = client ?? defaultPrismaClient;
}

export async function createReport(args: {
  reporterId: string;
  subjectUserId?: string;
  callId?: string;
  reason: string;
  notes?: string;
}): Promise<{ id: string }> {
  if (!args.reason || args.reason.trim().length < 3) {
    throw new Error("Reason too short");
  }

  if (args.callId) {
    // Ensure reporter participated in the call
    const call = await prismaClient.callSession.findUnique({
      where: { id: args.callId },
      select: {
        id: true,
        initiatorId: true,
        receiverId: true
      }
    });
    if (!call) throw new Error("Call not found");
    if (call.initiatorId !== args.reporterId && call.receiverId !== args.reporterId) {
      throw new Error("Forbidden");
    }
  }

  const record = await prismaClient.report.create({
    data: {
      reporterId: args.reporterId,
      subjectUserId: args.subjectUserId,
      callId: args.callId,
      reason: args.reason.trim(),
      notes: args.notes?.trim()
    },
    select: {
      id: true
    }
  });

  publishEvent("report.filed", {
    reportId: record.id,
    callId: args.callId,
    subjectUserId: args.subjectUserId
  });
  recordSafetyKpi("reports");

  if (args.subjectUserId) {
    await processModerationEvent({
      userId: args.subjectUserId,
      reporterId: args.reporterId,
      type: "report",
      text: args.reason,
      contentRef: args.callId
    });
  }

  return record;
}
