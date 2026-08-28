import { randomUUID } from "node:crypto";
import { Prisma, type RcfaForm } from "../../prismaClient";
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
const MEMORY_SESSION_PREFIX = "mem_rcfa_";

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

type MemoryResponse = {
  itemId: string;
  payload: RcfaResponsePayload;
  responseTimeMs: number | null;
};

type MemorySession = {
  id: string;
  userId: string;
  form: RcfaFormName;
  status: "IN_PROGRESS" | "COMPLETED";
  language: string;
  seed: number;
  totalItems: number;
  responses: MemoryResponse[];
  startedAt: Date;
  completedAt: Date | null;
};

type MemoryResult = {
  userId: string;
  sessionId: string;
  form: RcfaFormName;
  completedAt: Date;
  interpretability: RcfaValidityReport["interpretability"];
  useStatus: "ELIGIBLE" | "CAUTION" | "DO_NOT_USE_FOR_MATCHING";
  dataQualityScore: number;
  constructScores: Record<string, { score: number; count: number; uncertainty: number }>;
  preferenceProfile: Record<string, string | null>;
  validityReport: RcfaValidityReport;
  profileSummary: RcfaProfileSummary;
};

const memorySessionsById = new Map<string, MemorySession>();
const memoryInProgressByUserForm = new Map<string, string>();
const memoryResultsByUser = new Map<string, MemoryResult>();
const memoryResultsBySession = new Map<string, MemoryResult>();

function toClientFormat(format: string): string {
  if (format === "microtask_allocation_10") {
    return "allocation_10";
  }
  return format;
}

function toClientItem(item: RcfaParticipantItem, optionSets: Record<string, unknown>): RcfaClientItem {
  const options = Array.isArray(item.options)
    ? item.options
    : item.options && typeof item.options === "object" && "ref" in item.options
      ? (optionSets[(item.options as { ref?: string }).ref ?? ""] as string[]) ?? []
      : undefined;
  const optionConfig =
    item.options && typeof item.options === "object" && !Array.isArray(item.options) && !("ref" in item.options)
      ? (item.options as Record<string, unknown>)
      : null;
  const optionALabel =
    item.option_a ?? (typeof optionConfig?.A_label === "string" ? (optionConfig.A_label as string) : undefined);
  const optionBLabel =
    item.option_b ?? (typeof optionConfig?.B_label === "string" ? (optionConfig.B_label as string) : undefined);
  const labelA = item.A_label ?? (typeof optionConfig?.A_label === "string" ? (optionConfig.A_label as string) : undefined);
  const labelB = item.B_label ?? (typeof optionConfig?.B_label === "string" ? (optionConfig.B_label as string) : undefined);
  return {
    id: item.id,
    format: toClientFormat(item.format),
    stem: item.stem,
    required: Boolean(item.required ?? true),
    allowNotApplicable: Boolean(item.allow_not_applicable ?? false),
    options,
    optionA: optionALabel,
    optionB: optionBLabel,
    labels: { A: labelA, B: labelB },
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

function isRcfaStorageError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2021") {
      const table = String(error.meta?.table ?? "").toLowerCase();
      return !table || table.includes("rcfa");
    }
    if (error.code === "P2022") {
      const column = String(error.meta?.column ?? "").toLowerCase();
      return !column || column.includes("rcfa");
    }
    return false;
  }
  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    const message = String(error.message ?? "").toLowerCase();
    return message.includes("rcfa") || message.includes("relation") || message.includes("column");
  }
  return false;
}

function inProgressKey(userId: string, form: RcfaFormName): string {
  return `${userId}:${form}`;
}

function makeMemorySessionId(userId: string, form: RcfaFormName): string {
  return `${MEMORY_SESSION_PREFIX}${form.toLowerCase()}_${userId}_${Date.now()}_${randomUUID()}`;
}

function mapUseStatusFromInterpretability(
  interpretability: RcfaValidityReport["interpretability"],
): MemoryResult["useStatus"] {
  if (interpretability === "NOT_INTERPRETABLE") return "DO_NOT_USE_FOR_MATCHING";
  if (interpretability === "CAUTION") return "CAUTION";
  return "ELIGIBLE";
}

function shouldSuggestInAssessmentRecheck(validity: RcfaValidityReport): boolean {
  const flagIds = new Set(validity.flags.map((flag) => flag.id));
  if (flagIds.has("attention_checks") || flagIds.has("inconsistency")) {
    return true;
  }
  return flagIds.has("speeding") && flagIds.has("straight_lining");
}

function shouldSuggestCompletedRecheck(validity: RcfaValidityReport): boolean {
  return validity.interpretability !== "INTERPRETABLE" || validity.flags.length > 0;
}

function expectedItemCount(form: RcfaFormName): number {
  const scoringKey = loadScoringKey();
  return scoringKey.forms[form.toLowerCase() as "quick" | "full"].items.length;
}

function parseValidityReport(value: unknown): RcfaValidityReport | null {
  if (!value || typeof value !== "object") return null;
  const parsed = value as Partial<RcfaValidityReport>;
  if (typeof parsed.dataQualityScore !== "number") return null;
  if (
    parsed.interpretability !== "INTERPRETABLE" &&
    parsed.interpretability !== "CAUTION" &&
    parsed.interpretability !== "NOT_INTERPRETABLE"
  ) {
    return null;
  }
  if (!Array.isArray(parsed.flags)) return null;
  return parsed as RcfaValidityReport;
}

function parseProfileSummary(value: unknown): RcfaProfileSummary | null {
  if (!value || typeof value !== "object") return null;
  const parsed = value as Partial<RcfaProfileSummary>;
  if (!Array.isArray(parsed.constructs)) return null;
  return parsed as RcfaProfileSummary;
}

function buildCompletedSessionResponse(params: {
  sessionId: string;
  form: RcfaFormName;
  totalItems: number;
  answered: number;
  validity: RcfaValidityReport | null;
  profileSummary: RcfaProfileSummary | null;
}): RcfaSessionResponse {
  const response: RcfaSessionResponse = {
    sessionId: params.sessionId,
    form: params.form,
    status: "COMPLETED",
    item: null,
    totalItems: params.totalItems,
    answered: params.answered,
    recheckSuggested: params.validity ? shouldSuggestCompletedRecheck(params.validity) : false,
    completed: true,
  };

  if (params.validity) {
    response.validity = params.validity;
  }
  if (params.profileSummary) {
    response.profileSummary = params.profileSummary;
  }

  return response;
}

async function tryUpdateUserRcfaStatus(userId: string, status: "COMPLETED" | "SKIPPED" | "IN_PROGRESS") {
  try {
    await prisma.user.update({
      where: { id: userId },
      data: {
        rcfaStatus: status,
        rcfaUpdatedAt: new Date(),
      },
    });
  } catch (error) {
    if (!isRcfaStorageError(error)) {
      throw error;
    }
  }
}

function startRcfaSessionInMemory(
  userId: string,
  form: RcfaFormName,
  language = "en",
): RcfaSessionResponse {
  const participantView = loadParticipantView();
  const key = inProgressKey(userId, form);
  let session = memoryInProgressByUserForm.get(key)
    ? memorySessionsById.get(memoryInProgressByUserForm.get(key) as string) ?? null
    : null;

  if (!session || session.status !== "IN_PROGRESS") {
    const existingResult = memoryResultsByUser.get(userId);
    if (
      existingResult &&
      existingResult.form === form &&
      existingResult.interpretability === "INTERPRETABLE"
    ) {
      const completedSession = memorySessionsById.get(existingResult.sessionId) ?? null;
      return buildCompletedSessionResponse({
        sessionId: existingResult.sessionId,
        form,
        totalItems: completedSession?.totalItems ?? expectedItemCount(form),
        answered: completedSession?.responses.length ?? completedSession?.totalItems ?? expectedItemCount(form),
        validity: existingResult.validityReport,
        profileSummary: existingResult.profileSummary,
      });
    }

    const seed = hashSeed(`${userId}:${form}:${Date.now()}`);
    const order = buildItemOrder(form, seed);
    session = {
      id: makeMemorySessionId(userId, form),
      userId,
      form,
      status: "IN_PROGRESS",
      language,
      seed,
      totalItems: order.length,
      responses: [],
      startedAt: new Date(),
      completedAt: null,
    };
    memorySessionsById.set(session.id, session);
    memoryInProgressByUserForm.set(key, session.id);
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

async function submitRcfaResponseInMemory(
  userId: string,
  sessionId: string,
  itemId: string,
  payload: RcfaResponsePayload,
  responseTimeMs?: number,
): Promise<RcfaSessionResponse> {
  const participantView = loadParticipantView();
  const scoringKey = loadScoringKey();
  const session = memorySessionsById.get(sessionId);
  if (!session || session.userId !== userId) {
    throw new Error("RCFA session not found");
  }
  if (session.status === "COMPLETED") {
    const result = memoryResultsBySession.get(sessionId) ?? null;
    return {
      sessionId: session.id,
      form: session.form,
      status: "COMPLETED",
      item: null,
      totalItems: session.totalItems,
      answered: session.responses.length,
      recheckSuggested: result ? shouldSuggestCompletedRecheck(result.validityReport) : false,
      completed: true,
      profileSummary: result?.profileSummary,
      validity: result?.validityReport,
    };
  }

  const order = buildItemOrder(session.form, session.seed);
  if (!order.includes(itemId)) {
    throw new Error("Item is not part of this session");
  }

  const existing = session.responses.find((response) => response.itemId === itemId);
  if (existing) {
    existing.payload = payload;
    existing.responseTimeMs = responseTimeMs ?? existing.responseTimeMs;
  } else {
    session.responses.push({
      itemId,
      payload,
      responseTimeMs: responseTimeMs ?? null,
    });
  }

  const partialTimes = responseTimes(session.responses);
  const partialMedianResponseTimeMs = calcMedian(partialTimes);
  const partialValidity = evaluateValidity(
    scoringKey,
    session.responses.map((response) => ({
      itemId: response.itemId,
      payload: response.payload,
      responseTimeMs: response.responseTimeMs,
    })),
    partialMedianResponseTimeMs,
  );

  const answeredIds = new Set(session.responses.map((response) => response.itemId));
  const nextId = order.find((id) => !answeredIds.has(id)) ?? null;

  if (!nextId) {
    const responseList = session.responses.map((response) => ({
      itemId: response.itemId,
      payload: response.payload,
      responseTimeMs: response.responseTimeMs,
    }));
    const times = responseTimes(session.responses);
    const medianResponseTimeMs = calcMedian(times);
    const scoring = scoreResponses(scoringKey, responseList);
    const validity = evaluateValidity(scoringKey, responseList, medianResponseTimeMs);
    const profileSummary = buildProfileSummary(scoringKey, scoring.constructScores, validity);
    const useStatus = mapUseStatusFromInterpretability(validity.interpretability);

    session.status = "COMPLETED";
    session.completedAt = new Date();
    memoryInProgressByUserForm.delete(inProgressKey(session.userId, session.form));

    const result: MemoryResult = {
      userId: session.userId,
      sessionId: session.id,
      form: session.form,
      completedAt: session.completedAt,
      interpretability: validity.interpretability,
      useStatus,
      dataQualityScore: validity.dataQualityScore,
      constructScores: scoring.constructScores,
      preferenceProfile: scoring.preferenceProfile,
      validityReport: validity,
      profileSummary,
    };
    memoryResultsBySession.set(session.id, result);
    memoryResultsByUser.set(session.userId, result);
    await tryUpdateUserRcfaStatus(session.userId, "COMPLETED");

    return {
      sessionId: session.id,
      form: session.form,
      status: "COMPLETED",
      item: null,
      totalItems: session.totalItems,
      answered: session.responses.length,
      recheckSuggested: shouldSuggestCompletedRecheck(validity),
      completed: true,
      profileSummary,
      validity,
    };
  }

  const nextItem = findItem(nextId);
  return {
    sessionId: session.id,
    form: session.form,
    status: session.status,
    item: nextItem ? toClientItem(nextItem, participantView.option_sets ?? {}) : null,
    totalItems: session.totalItems,
    answered: session.responses.length,
    recheckSuggested: shouldSuggestInAssessmentRecheck(partialValidity),
    completed: false,
  };
}

function getRcfaStatusFromMemory(userId: string) {
  const latest = memoryResultsByUser.get(userId) ?? null;
  const inProgress =
    memoryInProgressByUserForm.get(inProgressKey(userId, "QUICK")) ??
    memoryInProgressByUserForm.get(inProgressKey(userId, "FULL")) ??
    null;
  const session = inProgress ? memorySessionsById.get(inProgress) ?? null : null;
  return {
    latest,
    session,
  };
}

export async function startRcfaSession(
  userId: string,
  form: RcfaFormName,
  language = "en",
): Promise<RcfaSessionResponse> {
  const participantView = loadParticipantView();

  try {
    let session = await prisma.rcfaAssessmentSession.findFirst({
      where: { userId, status: "IN_PROGRESS", form: form as RcfaForm },
      include: { responses: true },
    });

    if (!session) {
      const latestResult = await prisma.rcfaAssessmentResult.findFirst({
        where: { userId, form: form as RcfaForm },
        orderBy: { completedAt: "desc" },
        include: {
          session: {
            include: { responses: true },
          },
        },
      });
      if (latestResult) {
        const completedSession = latestResult.session;
        const validity = parseValidityReport(latestResult.validityReport);
        if (latestResult.interpretability === "INTERPRETABLE") {
          const profileSummary = parseProfileSummary(latestResult.profileSummary);
          return buildCompletedSessionResponse({
            sessionId: latestResult.sessionId,
            form,
            totalItems: completedSession?.totalItems ?? expectedItemCount(form),
            answered:
              completedSession?.responseCount ??
              completedSession?.responses.length ??
              completedSession?.totalItems ??
              expectedItemCount(form),
            validity,
            profileSummary,
          });
        }
      }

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
    await tryUpdateUserRcfaStatus(userId, "IN_PROGRESS");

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
  } catch (error) {
    if (!isRcfaStorageError(error)) {
      throw error;
    }
    console.warn("[rcfa] persistent session storage unavailable; using in-memory fallback");
    return startRcfaSessionInMemory(userId, form, language);
  }
}

export async function submitRcfaResponse(
  userId: string,
  sessionId: string,
  itemId: string,
  payload: RcfaResponsePayload,
  responseTimeMs?: number,
): Promise<RcfaSessionResponse> {
  if (sessionId.startsWith(MEMORY_SESSION_PREFIX)) {
    return submitRcfaResponseInMemory(userId, sessionId, itemId, payload, responseTimeMs);
  }

  const participantView = loadParticipantView();
  const scoringKey = loadScoringKey();

  try {
    const session = await prisma.rcfaAssessmentSession.findFirst({
      where: { id: sessionId, userId },
      include: { responses: true, result: true },
    });
    if (!session) {
      throw new Error("RCFA session not found");
    }

    const order = buildItemOrder(session.form as RcfaFormName, session.seed);
    if (!order.includes(itemId)) {
      throw new Error("Item is not part of this session");
    }

    const existingResponse = session.responses.find((response) => response.itemId === itemId);
    if (existingResponse) {
      await prisma.rcfaAssessmentResponse.update({
        where: { id: existingResponse.id },
        data: {
          responsePayload: payload as object,
          responseTimeMs: responseTimeMs ?? existingResponse.responseTimeMs,
        },
      });
    } else {
      await prisma.rcfaAssessmentResponse.create({
        data: {
          sessionId: session.id,
          itemId,
          responsePayload: payload as object,
          responseTimeMs: responseTimeMs ?? null,
        },
      });
    }

    const updated = await prisma.rcfaAssessmentSession.findFirst({
      where: { id: sessionId, userId },
      include: { responses: true, result: true },
    });
    if (!updated) {
      throw new Error("RCFA session not found after update");
    }

    const partialResponseList = updated.responses.map((response) => ({
      itemId: response.itemId,
      payload: response.responsePayload as RcfaResponsePayload,
      responseTimeMs: response.responseTimeMs,
    }));
    const partialTimes = responseTimes(updated.responses);
    const partialMedianResponseTimeMs = calcMedian(partialTimes);
    const partialValidity = evaluateValidity(scoringKey, partialResponseList, partialMedianResponseTimeMs);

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
      const scoring = scoreResponses(scoringKey, responseList);
      const validity = evaluateValidity(scoringKey, responseList, medianResponseTimeMs);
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

      await tryUpdateUserRcfaStatus(updated.userId, "COMPLETED");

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
        recheckSuggested: shouldSuggestCompletedRecheck(validity),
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
      recheckSuggested: shouldSuggestInAssessmentRecheck(partialValidity),
      completed: false,
    };
  } catch (error) {
    if (!isRcfaStorageError(error)) {
      throw error;
    }
    console.warn("[rcfa] persistent response storage unavailable; using in-memory fallback");
    return submitRcfaResponseInMemory(userId, sessionId, itemId, payload, responseTimeMs);
  }
}

export async function getRcfaStatus(userId: string) {
  try {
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
  } catch (error) {
    if (!isRcfaStorageError(error)) {
      throw error;
    }
    return getRcfaStatusFromMemory(userId);
  }
}

export async function skipRcfa(userId: string) {
  try {
    await tryUpdateUserRcfaStatus(userId, "SKIPPED");
    const toDrop = Array.from(memorySessionsById.values()).filter(
      (session) => session.userId === userId && session.status === "IN_PROGRESS",
    );
    toDrop.forEach((session) => {
      memorySessionsById.delete(session.id);
      memoryInProgressByUserForm.delete(inProgressKey(session.userId, session.form));
    });
  } catch (error) {
    if (!isRcfaStorageError(error)) {
      throw error;
    }
  }
}
