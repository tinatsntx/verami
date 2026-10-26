import { recordConciergeActionCards } from "../services/agentPersonas";
import { mobileEventVisible } from "../services/mobileEvents";
import { encodeHistoryCursor, decodeHistoryCursor, beforeCursor } from "../services/historyCursor";
import { Router, type RequestHandler } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import type { Prisma } from "../prismaClient";
import { conciergeChat, extractSnapshotFromTranscript, type Msg } from "../ai/openai";
import { randomUUID } from "node:crypto";
import { prisma } from "../db/prisma";
import { validate } from "../middleware/validate";
import { AppError, asyncHandler } from "../middleware/errors";
import {
  assertAuthenticatedAccountEmail,
  requireAuthenticatedAccount,
  type AuthenticatedAccount,
} from "../services/authenticatedAccount";
import {
  conciergeIntakeStartSchema,
  conciergeIntakeReplySchema,
  conciergeIntakeCompleteSchema,
  conciergeIntakeLookupSchema,
  type ConciergeIntakeStartInput,
  type ConciergeIntakeReplyInput,
  type ConciergeIntakeCompleteInput,
  type ConciergeIntakeDirective,
  intakeWizardDraftSchema,
} from "@duet/shared";
import {
  dashboardConciergeModeSchema,
  generateDashboardConciergeReply,
} from "../services/dashboardConcierge";
import { buildConciergeOperatorContext } from "../services/conciergeOperatorContext";
export const router = Router();

router.use(
  asyncHandler(async (req, res, next) => {
    const account = await requireAuthenticatedAccount(req);
    const suppliedEmail = req.method === "GET" ? req.query.email : req.body?.email;
    if (suppliedEmail !== undefined) {
      assertAuthenticatedAccountEmail(account, suppliedEmail);
    }
    res.locals.authenticatedAccount = account;
    next();
  }),
);

const memberScopedKey = (req: { user?: { id?: string }; ip?: string | undefined }) =>
  req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip ?? "unknown");

const conciergeMessageLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => memberScopedKey(req as { user?: { id?: string }; ip?: string | undefined }),
}) as unknown as RequestHandler;

const conciergeIntakeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => memberScopedKey(req as { user?: { id?: string }; ip?: string | undefined }),
}) as unknown as RequestHandler;

type Session = {
  userId: string;
  messages: Msg[];
  name?: string;
  intakeSummary?: string;
  email?: string;
  lastAssistant?: string;
  highlights: string[];
};
const SESSIONS = new Map<string, Session>();
const conciergeDrafts = new Map<string, { draft: any; updatedAt: string }>();

const conciergeDraftSaveSchema = z
  .object({
    email: z.string().trim().email().max(254),
    draft: intakeWizardDraftSchema,
  })
  .strict();

const generateSessionId = () => randomUUID();

const normalizeEmail = (value?: string) => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length ? trimmed : undefined;
};

const asObject = (value: unknown): Record<string, any> | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, any>;
};

const asString = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const normalizeStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const unique = new Map<string, string>();
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (unique.has(key)) continue;
    unique.set(key, trimmed);
    if (unique.size >= 10) {
      break;
    }
  }
  return Array.from(unique.values());
};

const MAX_HIGHLIGHTS = 8;

const sanitizeInline = (value: string, max = 200) => {
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (!collapsed.length) {
    return "";
  }
  return collapsed.length > max ? `${collapsed.slice(0, max - 1).trimEnd()}...` : collapsed;
};

const pushHighlight = (session: Session, highlight?: string | null) => {
  if (!highlight) return;
  const sanitized = sanitizeInline(highlight);
  if (!sanitized) return;
  session.highlights.push(sanitized);
  if (session.highlights.length > MAX_HIGHLIGHTS) {
    session.highlights.splice(0, session.highlights.length - MAX_HIGHLIGHTS);
  }
};

const buildDirectiveMessage = (
  directive: ConciergeIntakeDirective,
  options: { lastAssistant?: string; context?: string },
) => {
  const lastPrompt = sanitizeInline(options.lastAssistant ?? "", 160);
  const context = sanitizeInline(options.context ?? "", 180);
  const promptLine = lastPrompt ? `You just asked: "${lastPrompt}".` : "";
  const contextLine = context ? `Here is extra context: ${context}.` : "";

  if (directive === "skip") {
    return [
      contextLine,
      promptLine,
      "I'd like to skip that topic. Please move to the next most useful question we haven't covered yet.",
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (directive === "refine") {
    return [
      contextLine,
      promptLine,
      "Could you rephrase that in a different way or ask a clarifying follow-up that fits what I've already shared?",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return [
    contextLine,
    promptLine,
    "Could you suggest one or two specific date ideas that fit what I've shared so far, then keep guiding the intake?",
  ]
    .filter(Boolean)
    .join("\n");
};

const noteUserReply = (session: Session, text: string) => {
  const cleaned = sanitizeInline(text, 180);
  if (!cleaned) return;
  const question = sanitizeInline(session.lastAssistant ?? "", 140);
  pushHighlight(session, question ? `${question} → ${cleaned}` : cleaned);
};

const noteDirective = (session: Session, directive: ConciergeIntakeDirective, context?: string) => {
  const details = sanitizeInline(context ?? "", 140);
  const base =
    directive === "skip"
      ? "User skipped the last prompt"
      : directive === "refine"
      ? "User asked for a different framing"
      : "User requested a tailored date idea";
  pushHighlight(session, details ? `${base} (${details})` : base);
};

const buildContextMemo = (session: Session): string | undefined => {
  const chunks: string[] = [];
  if (session.name) {
    chunks.push(`Preferred name: ${session.name}`);
  }
  if (session.intakeSummary) {
    chunks.push(
      `Intake summary from earlier (treat as confirmed unless the user revises it):\n${session.intakeSummary.trim()}`,
    );
  }
  if (session.highlights.length) {
    chunks.push(`Recent answers:\n- ${session.highlights.join("\n- ")}`);
  }
  return chunks.length ? chunks.join("\n\n") : undefined;
};

const identityArraySchema = z
  .array(z.string().trim().min(1))
  .min(1)
  .max(10);

const conciergeSnapshotUpdateSchema = z
  .object({
    email: z.string().trim().min(1).email(),
    identity: z
      .object({
        pronouns: z.string().trim().max(64).optional().nullable(),
        genderIdentities: identityArraySchema,
        sexualOrientations: identityArraySchema,
        relationshipStyles: identityArraySchema,
      })
      .strict(),
  })
  .strict();

const conciergeThreadQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    before: z.string().max(300).optional(),
  })
  .strict();

const conciergeThreadMessageSchema = z
  .object({
    text: z.string().trim().min(1).max(3000),
    clientRequestId: z.string().uuid().optional(),
    mode: dashboardConciergeModeSchema.optional().default("coach"),
    context: z.record(z.unknown()).optional(),
    selectedActionKey: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

function isMissingConversationTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: Record<string, unknown> };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const table = typeof candidate.meta?.table === "string" ? candidate.meta.table.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  if (code === "P2021" && (table.includes("conversation_threads") || table.includes("conversation_messages"))) {
    return true;
  }
  return (
    message.includes("conversation_threads") ||
    message.includes("conversation_messages")
  ) && (message.includes("does not exist") || message.includes("not found"));
}

async function ensureConciergeThread(userId: string) {
  try {
    return await prisma.conversationThread.upsert({
      where: {
        userId_kind: {
          userId,
          kind: "concierge",
        },
      },
      create: {
        userId,
        kind: "concierge",
      },
      update: {},
    });
  } catch (error) {
    if (isMissingConversationTableError(error)) {
      throw new AppError(503, "CONCIERGE_UNAVAILABLE", "Concierge chat is temporarily unavailable.", {
        reason: "conversation_tables_unavailable",
        retryable: true,
      });
    }
    throw error;
  }
}

router.get("/ping", (_req, res) => res.json({ ok: true, where: "concierge" }));

router.get("/thread", validate(conciergeThreadQuerySchema, "query"), async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }

  try {
    const { limit, before } = req.query as z.infer<typeof conciergeThreadQuerySchema>;
    const thread = await ensureConciergeThread(userId);
    const maxItems = limit ?? 60;
    const messages = await prisma.conversationMessage.findMany({
      where: { threadId: thread.id, ...beforeCursor(decodeHistoryCursor(before)) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: maxItems + 1,
      select: {
        id: true,
        role: true,
        text: true,
        createdAt: true,
      },
    });

    res.json({
      ok: true,
      thread: {
        id: thread.id,
        nextCursor: messages.length > maxItems ? encodeHistoryCursor(messages[maxItems - 1]) : null,
        messages: messages.slice(0, maxItems).reverse().map((message) => ({
          id: message.id,
          role: message.role,
          text: message.text,
          createdAt: message.createdAt.toISOString(),
        })),
      },
    });
  } catch (err: any) {
    console.error("concierge thread error:", err?.message || err);
    if (err instanceof AppError) {
      res.status(err.statusCode).json({ ok: false, error: err.code, message: err.message, details: err.details });
      return;
    }
    res.status(500).json({ ok: false, error: "server error" });
  }
});

// A claim older than this with no reply belongs to a request that died before it could answer; a retry may take it over.
const CONCIERGE_CLAIM_STALE_MS = 2 * 60_000;
const isUniqueViolation = (error: unknown) => (error as { code?: unknown } | null)?.code === "P2002";

type ConciergeReplyRow = { id: string; role: string; text: string; createdAt: Date; metadata: Prisma.JsonValue | null };
type ConciergeRequestRow = { id: string; createdAt: Date };
function conciergeReplyBody(reply: ConciergeReplyRow, request: ConciergeRequestRow | null) {
  const metadata = asObject(reply.metadata);
  return {
    ok: true,
    assistantText: reply.text,
    suggestions: Array.isArray(metadata?.suggestions) ? metadata.suggestions : [],
    actionCards: metadata?.actionCards ?? [],
    source: metadata?.source ?? null,
    fallbackReason: metadata?.fallbackReason ?? null,
    threadMessage: { id: reply.id, role: reply.role, text: reply.text, createdAt: reply.createdAt.toISOString() },
    // The stored member message, so the app can merge it by id instead of showing it twice.
    requestMessage: request ? { id: request.id, createdAt: request.createdAt.toISOString() } : null,
  };
}
const requestInProgress = () =>
  new AppError(409, "REQUEST_IN_PROGRESS", "Vera is still answering this message.", { retryable: true });

// The model call runs outside any transaction: two short transactions store the request and then the reply,
// and the response is sent only after the reply has committed.
router.post("/message", conciergeMessageLimiter, validate(conciergeThreadMessageSchema), asyncHandler(async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ ok: false, error: "unauthorized" });
    return;
  }

  let claimedMessageId: string | null = null;
  try {
    const payload = req.body as z.infer<typeof conciergeThreadMessageSchema>;
    const text = payload.text.trim();
    const mode = payload.mode ?? "coach";
    const context = payload.context ?? null;
    const clientRequestId = payload.clientRequestId ?? null;
    const thread = await ensureConciergeThread(userId);
    const matchId = typeof context?.matchId === 'string' ? context.matchId : undefined;
    if (matchId && (!(z.string().uuid().safeParse(matchId).success) || !(await mobileEventVisible(userId, matchId)))) throw new AppError(404, 'CONNECTION_UNAVAILABLE');
    const replyKey = (role: "user" | "assistant") => ({ threadId_role_clientRequestId: { threadId: thread.id, role, clientRequestId: clientRequestId! } });

    let claim: { replay: ConciergeReplyRow; request: ConciergeRequestRow } | { request: ConciergeRequestRow; recent: { role: string; text: string }[]; takenOver: boolean };
    try {
      claim = await prisma.$transaction(async tx => {
        if (clientRequestId) {
          const prior = await tx.conversationMessage.findUnique({ where: replyKey("user") });
          if (prior) {
            const metadata = asObject(prior.metadata);
            if (prior.text !== text || metadata?.mode !== mode || (metadata?.requestMatchId ?? null) !== (matchId ?? null)) throw new AppError(409, 'REQUEST_ID_REUSED');
            const reply = await tx.conversationMessage.findUnique({ where: replyKey("assistant") });
            if (reply) return { replay: reply, request: prior };
            if (Date.now() - prior.createdAt.getTime() < CONCIERGE_CLAIM_STALE_MS) throw requestInProgress();
            return { request: prior, recent: await recentConciergeHistory(tx, thread.id), takenOver: true };
          }
        }
        const created = await tx.conversationMessage.create({
          data: {
            threadId: thread.id,
            role: "user",
            text,
            clientRequestId,
            metadata: {
              mode,
              selectedActionKey: payload.selectedActionKey ?? null,
              requestMatchId: matchId ?? null,
            } as Prisma.InputJsonValue,
          },
          select: { id: true, createdAt: true },
        });
        return { request: created, recent: await recentConciergeHistory(tx, thread.id), takenOver: false };
      });
    } catch (error) {
      // A simultaneous retry with the same clientRequestId claimed the request first.
      if (isUniqueViolation(error)) throw requestInProgress();
      throw error;
    }
    if ("replay" in claim) {
      res.json(conciergeReplyBody(claim.replay, claim.request));
      return;
    }
    if (!claim.takenOver) claimedMessageId = claim.request.id;

    let operatorContext: Record<string, unknown> | undefined;
    try {
      operatorContext = (
        await buildConciergeOperatorContext({
          userId,
          selectedActionKey: payload.selectedActionKey ?? null,
        })
      ).context;
    } catch (error) {
      console.warn("concierge operator context unavailable", error);
    }

    let connectionContext: Record<string, unknown> | undefined;
    if (matchId) {
      const match = await prisma.match.findFirst({ where: { id: matchId, OR: [{ a: userId }, { b: userId }] }, include: {
        userA: { select: { profile: { select: { displayName: true, bio: true } } } },
        userB: { select: { profile: { select: { displayName: true, bio: true } } } },
        messages: { orderBy: { createdAt: 'desc' }, take: 6, select: { senderId: true, body: true } },
      } });
      if (match) connectionContext = { matchId, yourProfile: match.a === userId ? match.userA?.profile : match.userB?.profile, memberProfile: match.a === userId ? match.userB?.profile : match.userA?.profile, recentConversation: match.messages.reverse().map(message => ({ speaker: message.senderId === userId ? 'you' : 'connection', text: message.body.slice(0, 240) })) };
    }
    const assistant = await generateDashboardConciergeReply({
      mode,
      text,
      context:
        operatorContext || context || connectionContext
          ? {
              ...(connectionContext ? { connection: connectionContext } : {}),
              ...(context ? { clientContext: context } : {}),
              ...(operatorContext ?? {}),
            }
          : undefined,
      history: claim.recent.reverse().map((entry) => ({
        role: entry.role === "assistant" ? "assistant" : "user",
        text: entry.text,
      })),
    });

    let reply: ConciergeReplyRow;
    try {
      reply = await prisma.$transaction(async tx => {
        const actionCards = await recordConciergeActionCards({ memberId: userId, mode, texts: assistant.suggestions ?? [], matchId }, tx);
        return tx.conversationMessage.create({
          data: {
            threadId: thread.id,
            role: "assistant",
            text: assistant.assistantText,
            clientRequestId,
            metadata: {
              mode,
              clientRequestId,
              requestText: text,
              requestMatchId: matchId ?? null,
              actionCards,
              suggestions: assistant.suggestions ?? [],
              source: assistant.source,
              fallbackReason: assistant.fallbackReason ?? null,
              latencyMs: assistant.latencyMs,
              selectedActionKey: payload.selectedActionKey ?? null,
            } as Prisma.InputJsonValue,
          },
          select: { id: true, role: true, text: true, createdAt: true, metadata: true },
        });
      });
    } catch (error) {
      // Two takeovers of a stale claim raced; the first stored reply is the answer for both.
      if (!clientRequestId || !isUniqueViolation(error)) throw error;
      reply = await prisma.conversationMessage.findUniqueOrThrow({ where: replyKey("assistant") });
    }
    claimedMessageId = null;
    res.json(conciergeReplyBody(reply, claim.request));
  } catch (err: any) {
    // Release a fresh claim so a retry can ask again instead of waiting out the stale window.
    if (claimedMessageId) await prisma.conversationMessage.deleteMany({ where: { id: claimedMessageId } }).catch(() => undefined);
    console.error("concierge message error:", err?.message || err);
    if (res.headersSent) return;
    if (err instanceof AppError) {
      res.status(err.statusCode).json({ ok: false, error: err.code, message: err.message, details: err.details });
      return;
    }
    res.status(500).json({ ok: false, error: "server error" });
  }
}));

function recentConciergeHistory(tx: Prisma.TransactionClient, threadId: string) {
  return tx.conversationMessage.findMany({
    where: { threadId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 14,
    select: { role: true, text: true },
  });
}

router.get("/intake/draft", validate(conciergeIntakeLookupSchema, "query"), (req, res) => {
  const { email } = req.query as { email: string };
  const normalized = email.trim().toLowerCase();
  const record = conciergeDrafts.get(normalized);

  res.json({
    ok: true,
    draft: record?.draft ?? null,
    updatedAt: record?.updatedAt ?? null,
  });
});

router.post("/intake/draft", validate(conciergeDraftSaveSchema), (req, res) => {
  const { email, draft } = req.body as { email: string; draft: unknown };
  const normalized = email.trim().toLowerCase();
  const storedDraft = JSON.parse(JSON.stringify(draft));
  const updatedAt = new Date().toISOString();

  conciergeDrafts.set(normalized, { draft: storedDraft, updatedAt });

  res.json({ ok: true, updatedAt });
});

router.post("/intake/start", conciergeIntakeLimiter, validate(conciergeIntakeStartSchema), async (req, res) => {
  try {
    const account = res.locals.authenticatedAccount as AuthenticatedAccount;
    const {
      name: providedName,
      intakeSummary,
      calibrationSummary,
      calibrationHighlights
    } = req.body as ConciergeIntakeStartInput;
    const name = providedName && providedName.trim().length ? providedName.trim() : "there";
    const email = account.email;

    let existingSnapshot: any = null;
    let existingUpdatedAt: Date | null = null;
    let persistedSummary: string | null = null;

    if (email) {
      try {
        const record = await prisma.conciergeSnapshot.findUnique({ where: { email } });
        if (record) {
          existingSnapshot = record.snapshot ?? null;
          existingUpdatedAt = record.updatedAt ?? null;
          persistedSummary = record.intakeSummary ?? null;

          const legacy = asObject(record.data);
          if (!existingSnapshot && legacy?.snapshot) {
            existingSnapshot = legacy.snapshot;
          }
          if (!persistedSummary) {
            const legacySummary = asString(legacy?.intakeSummary) ?? asString(legacy?.summary);
            if (legacySummary) {
              persistedSummary = legacySummary;
            }
          }
        }
      } catch (lookupError: any) {
        console.warn("concierge snapshot lookup failed:", lookupError?.message || lookupError);
      }
    }

    const suppliedSummary = typeof intakeSummary === "string" ? intakeSummary.trim() : "";
    const calibrationSnippet = typeof calibrationSummary === "string" ? calibrationSummary.trim() : "";
    const summaryParts: string[] = [];
    if (suppliedSummary.length) {
      summaryParts.push(suppliedSummary);
    } else if (persistedSummary) {
      summaryParts.push(persistedSummary);
    }
    if (calibrationSnippet.length) {
      summaryParts.push(calibrationSnippet);
    }
    const summary = summaryParts.join("\n\n");

    const sessionId = generateSessionId();

    const kickoff = summary
      ? `Hi, I'm ${name}. Please greet me by name. I've already shared the confirmed details below—treat them as answered unless you truly need clarification. Focus on the biggest missing gaps.\n\n${summary}`
      : `My name is ${name}. Help me start shaping my snapshot.`;

    const session: Session = {
      userId: account.id,
      messages: [{ role: "user", content: kickoff }],
      name,
      intakeSummary: summary || undefined,
      email,
      highlights: [],
    };

    if (summary) {
      pushHighlight(session, `Intake summary shared: ${sanitizeInline(summary, 200)}`);
    }
    if (Array.isArray(calibrationHighlights) && calibrationHighlights.length) {
      calibrationHighlights
        .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
        .filter((entry) => entry.length)
        .slice(0, 12)
        .forEach((entry) => pushHighlight(session, `Calibration: ${sanitizeInline(entry, 180)}`));
    }

    const reply = await conciergeChat("Intake", session.messages, {
      memo: buildContextMemo(session),
    });
    session.messages.push({ role: "assistant", content: reply });
    session.lastAssistant = reply;

    SESSIONS.set(sessionId, session);

    res.json({
      ok: true,
      sessionId,
      reply,
      savedSnapshot: existingSnapshot,
      savedUpdatedAt: existingUpdatedAt,
      savedIntakeSummary: persistedSummary,
    });
  } catch (err: any) {
    console.error("concierge start error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});

router.post("/intake/reply", conciergeIntakeLimiter, validate(conciergeIntakeReplySchema), asyncHandler(async (req, res) => {
  try {
    const { sessionId, text: rawText, directive, context } =
      req.body as ConciergeIntakeReplyInput;
    const session = SESSIONS.get(sessionId);
    const account = res.locals.authenticatedAccount as AuthenticatedAccount;
    if (!session || session.userId !== account.id) {
      throw new AppError(404, "NOT_FOUND", "Intake session not found.", {
        reason: "session_not_found",
      });
    }

    const text = typeof rawText === "string" ? rawText.trim() : "";
    const trimmedContext = typeof context === "string" ? context.trim() : "";

    const parts: string[] = [];
    if (text) {
      parts.push(text);
      noteUserReply(session, text);
    }
    if (directive) {
      const directiveMessage = buildDirectiveMessage(directive, {
        lastAssistant: session.lastAssistant,
        context: trimmedContext,
      });
      if (directiveMessage) {
        parts.push(directiveMessage);
      }
      noteDirective(session, directive, trimmedContext);
    }

    const combined = parts.join("\n\n").trim();
    if (!combined) {
      res.status(400).json({ ok: false, error: "missing content" });
      return;
    }

    session.messages.push({ role: "user", content: combined });
    const reply = await conciergeChat("Intake", session.messages, {
      memo: buildContextMemo(session),
    });
    session.messages.push({ role: "assistant", content: reply });
    session.lastAssistant = reply;

    res.json({ ok: true, reply });
  } catch (err: any) {
    if (err instanceof AppError) throw err;
    console.error("concierge reply error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
}));

router.post("/intake/complete", conciergeIntakeLimiter, validate(conciergeIntakeCompleteSchema), asyncHandler(async (req, res) => {
  try {
    const { sessionId } = req.body as ConciergeIntakeCompleteInput;
    const session = SESSIONS.get(sessionId);
    const account = res.locals.authenticatedAccount as AuthenticatedAccount;
    if (!session || session.userId !== account.id) {
      throw new AppError(404, "NOT_FOUND", "Intake session not found.", {
        reason: "session_not_found",
      });
    }

    session.email = account.email;

    const transcript = session.messages
      .filter((m) => m.role !== "system")
      .map((m) => (m.role === "user" ? "U: " + m.content : "A: " + m.content))
      .join("\n");

    const snapshot = await extractSnapshotFromTranscript(transcript);
    const snapshotJson = snapshot as Prisma.InputJsonValue;
    const emailToPersist = session.email;
    const intakeSummary = session.intakeSummary ?? null;
    const storedName = session.name ?? null;

    SESSIONS.delete(sessionId);

    if (emailToPersist) {
      try {
        await prisma.conciergeSnapshot.upsert({
          where: { email: emailToPersist },
          create: {
            email: emailToPersist,
            name: storedName,
            intakeSummary,
            snapshot: snapshotJson,
            lastSessionAt: new Date(),
          },
          update: {
            name: storedName,
            intakeSummary,
            snapshot: snapshotJson,
            lastSessionAt: new Date(),
          },
        });
      } catch (persistError: any) {
        console.error("concierge snapshot persist error:", persistError?.message || persistError);
      }
    }

    res.json({ ok: true, snapshot });
  } catch (err: any) {
    if (err instanceof AppError) throw err;
    console.error("concierge complete error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
}));

router.post("/snapshot/update", validate(conciergeSnapshotUpdateSchema), async (req, res) => {
  try {
    const { email, identity } = req.body as {
      email: string;
      identity: {
        pronouns?: string | null;
        genderIdentities: string[];
        sexualOrientations: string[];
        relationshipStyles: string[];
      };
    };

    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      return res.status(400).json({ ok: false, error: "invalid_email" });
    }

    const record = await prisma.conciergeSnapshot.findUnique({ where: { email: normalizedEmail } });
    if (!record) {
      return res.status(404).json({ ok: false, error: "not_found" });
    }

    const sanitizedIdentity = {
      pronouns:
        typeof identity.pronouns === 'string' && identity.pronouns.trim().length
          ? identity.pronouns.trim()
          : null,
      genderIdentities: normalizeStringArray(identity.genderIdentities),
      sexualOrientations: normalizeStringArray(identity.sexualOrientations),
      relationshipStyles: normalizeStringArray(identity.relationshipStyles),
    };

    if (
      !sanitizedIdentity.genderIdentities.length ||
      !sanitizedIdentity.sexualOrientations.length ||
      !sanitizedIdentity.relationshipStyles.length
    ) {
      return res.status(400).json({ ok: false, error: "invalid_identity" });
    }

    const currentSnapshot = (record.snapshot ?? {}) as Record<string, any>;
    const currentValuesMap = asObject(currentSnapshot.valuesMap) ?? {};
    const nextSnapshot = {
      ...currentSnapshot,
      identity: sanitizedIdentity,
      valuesMap: {
        ...currentValuesMap,
        pronouns: sanitizedIdentity.pronouns,
        gender_identities: sanitizedIdentity.genderIdentities,
        orientation: sanitizedIdentity.sexualOrientations,
        relationship_styles: sanitizedIdentity.relationshipStyles,
      },
    };

    const nextData = asObject(record.data) ?? {};
    nextData.identity = sanitizedIdentity;

    await prisma.conciergeSnapshot.update({
      where: { email: normalizedEmail },
      data: {
        snapshot: nextSnapshot,
        data: nextData,
      },
    });

    res.json({ ok: true, snapshot: nextSnapshot });
  } catch (err: any) {
    console.error("concierge snapshot update error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});
router.post("/intake/previous", async (req, res) => {
  try {
    const { email: rawEmail } = req.body ?? {};
    if (!rawEmail || (typeof rawEmail === "string" && !rawEmail.trim().length)) {
      res.status(400).json({ ok: false, error: "missing email" });
      return;
    }

    const parsed = conciergeIntakeLookupSchema.safeParse({ email: rawEmail });
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "invalid email" });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();

    let record: Awaited<ReturnType<typeof prisma.conciergeSnapshot.findUnique>> | null = null;
    try {
      record = await prisma.conciergeSnapshot.findUnique({ where: { email } });
    } catch (lookupError: any) {
      console.warn("concierge snapshot lookup failed (previous):", lookupError?.message || lookupError);
    }

    if (!record) {
      res.json({ ok: true, snapshot: null });
      return;
    }

    const legacy = asObject(record.data);
    const legacyProfile = asObject(legacy?.profile);
    const snapshot = record.snapshot ?? legacy?.snapshot ?? null;
    const intakeSummary =
      asString(record.intakeSummary) ??
      asString(legacy?.intakeSummary) ??
      asString(legacy?.summary) ??
      null;
    const storedName =
      asString(record.name) ??
      asString(legacy?.name) ??
      asString(legacyProfile?.name) ??
      null;

    res.json({
      ok: true,
      snapshot,
      data: record.data ?? null,
      updatedAt: record.updatedAt ?? null,
      intakeSummary,
      name: storedName,
    });
  } catch (err: any) {
    console.error("concierge previous error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});
