import type { RcfaForm, RcfaAssessmentSession as RcfaSessionModel } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { loadParticipantView, loadScoringKey } from "./config";
import type {
  RcfaFormName,
  RcfaParticipantItem,
  RcfaResponsePayload,
  RcfaValidityReport,
  RcfaProfileSummary,
} from "./types";
import { hashSeed, shuffleWithSeed, ensureSpacing } from "./utils";
import { scoreResponses } from "./scoring";
import { evaluateValidity } from "./validity";

const MIN_INCONSISTENCY_GAP = 10;

type RcfaClientItem = {
  id: string;
  format: string;
  stem: string;
  required: boolean;
  allowNotApplicable: boolean;
  options?: string[];
  optionA?: string;
  optionB?: string;
  labels?: { A?: string; B?: string };
};

type RcfaSessionResponse = {
  sessionId: string;
  form: RcfaFormName;
  status: string;
  item: RcfaClientItem | null;
  totalItems: number;
  answered: number;
  recheckSuggested: boolean;
  completed: boolean;
  profileSummary?: RcfaProfileSummary;
  validity?: RcfaValidityReport;
};

function toClientItem(item: RcfaParticipantItem, optionSets: Record<string, unknown>): RcfaClientItem {
  const options = Array.isArray(item.options)
    ? item.options
    : item.options && typeof item.options === "object" && "ref" in item.options
      ? (optionSets[(item.options as { ref?: string }).ref ?? ""] as string[]) ?? []
      : undefined;
  return {
    id: item.id,
    format: item.format,
    stem: item.stem,
    required: Boolean(item.required ?? true),
    allowNotApplicable: Boolean(item.allow_not_applicable ?? false),
    options,
    optionA: item.option_a,
    optionB: item.option_b,
    labels: { A: item.A_label, B: item.B_label },
  };
}

function buildItemOrder(form: RcfaFormName, seed: number): string[] {
  const participantView = loadParticipantView();
  const scoringKey = loadScoringKey();
  const formItems = new Set(form === "FULL" ? scoringKey.forms.full.items : scoringKey.forms.quick.items);

  const ordered: string[] = [];
  participantView.modules.forEach((module, index) => {
    const items = module.items.filter((item) => formItems.has(item.id)).map((item) => item.id);
    const shuffled = shuffleWithSeed(items, seed + index + 1);
    ordered.push(...shuffled);
  });

  // Append any remaining items not found in modules in a stable order.
  scoringKey.forms[form.toLowerCase() as "quick" | "full"].items.forEach((itemId) => {
    if (!ordered.includes(itemId)) {
      ordered.push(itemId);
    }
  });

  const pairs =
    scoringKey.validity_scales?.inconsistency_index?.pairs?.map((pair: { a: string; b: string }) => ({
      a: pair.a,
      b: pair.b,
    })) ?? [];
  return ensureSpacing(ordered, pairs, MIN_INCONSISTENCY_GAP);
}

function findItem(itemId: string): RcfaParticipantItem | null {
  const participantView = loadParticipantView();
  for (const module of participantView.modules) {
    const item = module.items.find((entry) => entry.id === itemId);
    if (item) return item;
  }
  return null;
}

function buildProfileSummary(
  scoringKey: ReturnType<typeof loadScoringKey>,
  constructScores: Record<string, { score: number; uncertainty: number }>,
  validity: RcfaValidityReport,
): RcfaProfileSummary {
  const constructs = scoringKey.constructs.map((construct) => {
    const record = constructScores[construct.id];
    const score = record?.score ?? 0;
    const uncertainty = record?.uncertainty ?? 0;
    let summary = "Typical range.";
    if (score >= 4 && construct.interpret_high) {
      summary = construct.interpret_high;
    } else if (score <= 2 && construct.interpret_low) {
      summary = construct.interpret_low;
    }
    return {
      id: construct.id,
      name: construct.name,
      score: Number(score.toFixed(2)),
      normStatus: "PRE_CALIBRATION",
      uncertainty,
      summary,
    };
  });

  return {
    constructs,
    interpretability: validity.interpretability,
    dataQualityScore: validity.dataQualityScore,
  };
}

function responseTimes(responses: Array<{ responseTimeMs: number | null }>): number[] {
  return responses.map((response) => response.responseTimeMs ?? 0).filter((value) => value > 0);
}

function calcMedian(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export async function startRcfaSession(
  userId: string,
  form: RcfaFormName,
  language = "en",
): Promise<RcfaSessionResponse> {
  const participantView = loadParticipantView();
  const scoringKey = loadScoringKey();

  let session = await prisma.rcfaAssessmentSession.findFirst({
    where: { userId, status: "IN_PROGRESS", form: form as RcfaForm },
    include: { responses: true },
  });

  if (!session) {
    const seed = hashSeed(`${userId}:${form}:${Date.now()}`);
    const order = buildItemOrder(form, seed);
    session = await prisma.rcfaAssessmentSession.create({
      data: {
        userId,
        form: form as RcfaForm,
        status: "IN_PROGRESS",
        language,
        seed,
        totalItems: order.length,
      },
      include: { responses: true },
    });
  }

  const order = buildItemOrder(form, session.seed);
  const answeredIds = new Set(session.responses.map((response) => response.itemId));
  const nextId = order.find((itemId) => !answeredIds.has(itemId)) ?? null;
  const item = nextId ? findItem(nextId) : null;

  return {
    sessionId: session.id,
    form,
    status: session.status,
    item: item ? toClientItem(item, participantView.option_sets ?? {}) : null,
    totalItems: session.totalItems,
    answered: session.responses.length,
    recheckSuggested: false,
    completed: !item,
  };
}

export async function submitRcfaResponse(
  sessionId: string,
  itemId: string,
  payload: RcfaResponsePayload,
  responseTimeMs?: number,
): Promise<RcfaSessionResponse> {
  const participantView = loadParticipantView();
  const scoringKey = loadScoringKey();
  const session = await prisma.rcfaAssessmentSession.findUnique({
    where: { id: sessionId },
    include: { responses: true, result: true },
  });
  if (!session) {
    throw new Error("RCFA session not found");
  }

  const order = buildItemOrder(session.form as RcfaFormName, session.seed);
  if (!order.includes(itemId)) {
    throw new Error("Item is not part of this session");
  }

  if (!session.responses.find((response) => response.itemId === itemId)) {
    await prisma.rcfaAssessmentResponse.create({
      data: {
        sessionId: session.id,
        itemId,
        responsePayload: payload as object,
        responseTimeMs: responseTimeMs ?? null,
      },
    });
  }

  const updated = await prisma.rcfaAssessmentSession.findUnique({
    where: { id: sessionId },
    include: { responses: true, result: true },
  });
  if (!updated) {
    throw new Error("RCFA session not found after update");
  }

  const answeredIds = new Set(updated.responses.map((response) => response.itemId));
  const nextId = order.find((id) => !answeredIds.has(id)) ?? null;

  if (!nextId) {
    const responseList = updated.responses.map((response) => ({
      itemId: response.itemId,
      payload: response.responsePayload as RcfaResponsePayload,
      responseTimeMs: response.responseTimeMs,
    }));
    const times = responseTimes(updated.responses);
    const medianResponseTimeMs = calcMedian(times);
    const totalResponseTimeMs = updated.responses.reduce((sum, response) => sum + (response.responseTimeMs ?? 0), 0);
    const scoring = scoreResponses(scoringKey, participantView, responseList);
    const validity = evaluateValidity(scoringKey, participantView, responseList, medianResponseTimeMs, totalResponseTimeMs);
    const profileSummary = buildProfileSummary(scoringKey, scoring.constructScores, validity);
    const useStatus =
      validity.interpretability === "NOT_INTERPRETABLE"
        ? "DO_NOT_USE_FOR_MATCHING"
        : validity.interpretability === "CAUTION"
          ? "CAUTION"
          : "ELIGIBLE";

    await prisma.rcfaAssessmentSession.update({
      where: { id: sessionId },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
        responseCount: updated.responses.length,
        totalResponseTimeMs,
        medianResponseTimeMs,
      },
    });

    await prisma.rcfaAssessmentResult.upsert({
      where: { sessionId },
      update: {
        interpretability: validity.interpretability,
        useStatus,
        dataQualityScore: validity.dataQualityScore,
        normStatus: "PRE_CALIBRATION",
        constructScores: scoring.constructScores as object,
        preferenceProfile: scoring.preferenceProfile as object,
        validityReport: validity as object,
        profileSummary: profileSummary as object,
      },
      create: {
        userId: updated.userId,
        sessionId,
        form: updated.form,
        interpretability: validity.interpretability,
        useStatus,
        dataQualityScore: validity.dataQualityScore,
        normStatus: "PRE_CALIBRATION",
        constructScores: scoring.constructScores as object,
        preferenceProfile: scoring.preferenceProfile as object,
        validityReport: validity as object,
        profileSummary: profileSummary as object,
      },
    });

    await prisma.user.update({
      where: { id: updated.userId },
      data: {
        rcfaStatus: validity.interpretability === "NOT_INTERPRETABLE" ? "NEEDS_RECHECK" : "COMPLETED",
        rcfaUpdatedAt: new Date(),
      },
    });

    await prisma.rcfaCompatibilityCache.deleteMany({
      where: { OR: [{ userAId: updated.userId }, { userBId: updated.userId }] },
    });

    return {
      sessionId: updated.id,
      form: updated.form as RcfaFormName,
      status: "COMPLETED",
      item: null,
      totalItems: updated.totalItems,
      answered: updated.responses.length,
      recheckSuggested: validity.flags.some((flag) => flag.id === "attention_checks" || flag.id === "inconsistency"),
      completed: true,
      profileSummary,
      validity,
    };
  }

  const nextItem = findItem(nextId);
  return {
    sessionId: updated.id,
    form: updated.form as RcfaFormName,
    status: updated.status,
    item: nextItem ? toClientItem(nextItem, participantView.option_sets ?? {}) : null,
    totalItems: updated.totalItems,
    answered: updated.responses.length,
    recheckSuggested: false,
    completed: false,
  };
}

export async function getRcfaStatus(userId: string) {
  const latest = await prisma.rcfaAssessmentResult.findFirst({
    where: { userId },
    orderBy: { completedAt: "desc" },
  });
  const session = await prisma.rcfaAssessmentSession.findFirst({
    where: { userId, status: "IN_PROGRESS" },
    orderBy: { startedAt: "desc" },
  });
  return {
    latest,
    session,
  };
}

export async function skipRcfa(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { rcfaStatus: "SKIPPED", rcfaUpdatedAt: new Date() },
  });
}
