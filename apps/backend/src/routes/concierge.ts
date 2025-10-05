import { Router } from "express";
import { z } from "zod";
import { conciergeChat, extractSnapshotFromTranscript, type Msg } from "../ai/openai";
import { randomUUID } from "crypto";
import { prisma } from "../db/prisma";
import { validate } from "../middleware/validate";
import {
  conciergeIntakeStartSchema,
  conciergeIntakeReplySchema,
  conciergeIntakeCompleteSchema,
  conciergeIntakeLookupSchema,
  type ConciergeIntakeStartInput,
  type ConciergeIntakeReplyInput,
  type ConciergeIntakeCompleteInput,
} from "@duet/shared";

export const router = Router();

type Session = {
  messages: Msg[];
  name?: string;
  intakeSummary?: string;
  email?: string;
};
const SESSIONS = new Map<string, Session>();

const generateSessionId = () =>
  globalThis.crypto?.randomUUID?.() ??
  (typeof randomUUID === "function" ? randomUUID() : Math.random().toString(36).slice(2));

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
router.get("/ping", (_req, res) => res.json({ ok: true, where: "concierge" }));

router.post("/intake/start", validate(conciergeIntakeStartSchema), async (req, res) => {
  try {
    const { name: providedName, intakeSummary, email: providedEmail } = req.body as ConciergeIntakeStartInput;
    const name = providedName && providedName.trim().length ? providedName.trim() : "there";
    const email = normalizeEmail(providedEmail);

    let existingSnapshot: any = null;
    let existingUpdatedAt: Date | null = null;
    let persistedSummary: string | null = null;
    let persistedData: any = null;

    if (email) {
      try {
        const record = await prisma.conciergeSnapshot.findUnique({ where: { email } });
        if (record) {
          existingSnapshot = record.snapshot ?? null;
          existingUpdatedAt = record.updatedAt ?? null;
          persistedSummary = record.intakeSummary ?? null;
          persistedData = record.data ?? null;

          const legacy = asObject(persistedData);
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
    const summary = suppliedSummary || persistedSummary || "";

    const sessionId = generateSessionId();

    const kickoff = summary
      ? `Hi, I'm ${name}. Here's what I've already shared in my intake\n${summary}\nPlease greet me by name and only ask about missing or unclear details. Start with the biggest gap.`
      : `My name is ${name}. Help me start.`;

    const messages: Msg[] = [{ role: "user", content: kickoff }];
    const reply = await conciergeChat("Intake", messages);
    messages.push({ role: "assistant", content: reply });

    SESSIONS.set(sessionId, {
      messages,
      name,
      intakeSummary: summary || undefined,
      email,
    });

    res.json({
      ok: true,
      sessionId,
      reply,
      savedSnapshot: existingSnapshot,
      savedUpdatedAt: existingUpdatedAt,
      savedIntakeSummary: persistedSummary,
      savedData: persistedData,
    });
  } catch (err: any) {
    console.error("concierge start error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});

router.post("/intake/reply", validate(conciergeIntakeReplySchema), async (req, res) => {
  try {
    const { sessionId, text: userText } = req.body as ConciergeIntakeReplyInput;
    const session = SESSIONS.get(sessionId);
    if (!session) {
      res.status(400).json({ ok: false, error: "invalid sessionId" });
      return;
    }

    const msg = userText.trim();
    session.messages.push({ role: "user", content: msg });
    const reply = await conciergeChat("Intake", session.messages);
    session.messages.push({ role: "assistant", content: reply });

    res.json({ ok: true, reply });
  } catch (err: any) {
    console.error("concierge reply error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});

router.post("/intake/complete", validate(conciergeIntakeCompleteSchema), async (req, res) => {
  try {
    const { sessionId, email: providedEmail } = req.body as ConciergeIntakeCompleteInput;
    const session = SESSIONS.get(sessionId);
    if (!session) {
      res.status(400).json({ ok: false, error: "invalid sessionId" });
      return;
    }

    const normalizedEmail = normalizeEmail(providedEmail);
    if (normalizedEmail) {
      session.email = normalizedEmail;
    }

    const transcript = session.messages
      .filter((m) => m.role !== "system")
      .map((m) => (m.role === "user" ? "U: " + m.content : "A: " + m.content))
      .join("\n");

    const snapshot = await extractSnapshotFromTranscript(transcript);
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
            snapshot,
            lastSessionAt: new Date(),
          },
          update: {
            name: storedName,
            intakeSummary,
            snapshot,
            lastSessionAt: new Date(),
          },
        });
      } catch (persistError: any) {
        console.error("concierge snapshot persist error:", persistError?.message || persistError);
      }
    }

    res.json({ ok: true, snapshot });
  } catch (err: any) {
    console.error("concierge complete error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});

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
