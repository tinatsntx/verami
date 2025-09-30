import { Router } from "express";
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
  type ConciergeIntakeLookupInput,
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

router.get("/ping", (_req, res) => res.json({ ok: true, where: "concierge" }));

router.post("/intake/start", validate(conciergeIntakeStartSchema), async (req, res) => {
  try {
    const { name: providedName, intakeSummary, email: rawEmail } = req.body as ConciergeIntakeStartInput;
    const name = providedName && providedName.trim() ? providedName.trim() : "there";
    const email = typeof rawEmail === "string" && rawEmail.trim().length ? rawEmail.trim().toLowerCase() : undefined;
    let existing: Awaited<ReturnType<typeof prisma.conciergeSnapshot.findUnique>> | null = null;
    if (email) {
      try {
        existing = await prisma.conciergeSnapshot.findUnique({
          where: { email },
        });
      } catch (lookupError: any) {
        console.warn("concierge snapshot lookup failed:", lookupError?.message || lookupError);
        existing = null;
      }
    }

    const providedSummary = typeof intakeSummary === "string" ? intakeSummary.trim() : "";
    const summary = providedSummary || existing?.intakeSummary?.trim() || "";

    const sessionId = generateSessionId();

    const kickoff = summary
      ? "Hi, I'm " +
        name +
        ". Here's what I've already shared in my intake\n" +
        summary +
        "\nPlease greet me by name and only ask about missing or unclear details. Start with the biggest gap."
      : "My name is " + name + ". Help me start.";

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
      existingSnapshot: existing?.snapshot ?? null,
      existingSnapshotUpdatedAt: existing?.updatedAt ?? null,
      existingIntakeSummary: existing?.intakeSummary ?? null,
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
    const { sessionId } = req.body as ConciergeIntakeCompleteInput;
    const session = SESSIONS.get(sessionId);
    if (!session) {
      res.status(400).json({ ok: false, error: "invalid sessionId" });
      return;
    }

    const transcript = session.messages
      .filter((m) => m.role !== "system")
      .map((m) => (m.role === "user" ? "U: " + m.content : "A: " + m.content))
      .join("\n");

    const snapshot = await extractSnapshotFromTranscript(transcript);
    SESSIONS.delete(sessionId);
    if (session.email) {
      try {
        await prisma.conciergeSnapshot.upsert({
          where: { email: session.email },
          create: {
            email: session.email,
            name: session.name,
            intakeSummary: session.intakeSummary ?? null,
            snapshot,
            lastSessionAt: new Date(),
          },
          update: {
            name: session.name,
            intakeSummary: session.intakeSummary ?? null,
            snapshot,
            lastSessionAt: new Date(),
          },
        });
      } catch (error) {
        console.error("concierge snapshot persist error:", error);
      }
    }
    res.json({ ok: true, snapshot });
  } catch (err: any) {
    console.error("concierge complete error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});

router.get(
  "/intake/previous",
  validate(conciergeIntakeLookupSchema, "query"),
  async (req, res) => {
    try {
      const { email: rawEmail } = req.query as ConciergeIntakeLookupInput;
      const email = rawEmail.trim().toLowerCase();
      let record: Awaited<ReturnType<typeof prisma.conciergeSnapshot.findUnique>> | null = null;
      try {
        record = await prisma.conciergeSnapshot.findUnique({ where: { email } });
      } catch (lookupError: any) {
        console.warn("concierge snapshot lookup failed (previous):", lookupError?.message || lookupError);
        record = null;
      }
      if (!record) {
        res.status(404).json({ ok: false, error: "not_found" });
        return;
      }

      res.json({
        ok: true,
        snapshot: record.snapshot,
        intakeSummary: record.intakeSummary,
        name: record.name,
        updatedAt: record.updatedAt,
      });
    } catch (err: any) {
      console.error("concierge previous error:", err?.message || err);
      res.status(500).json({ ok: false, error: err?.message || "server error" });
    }
  },
);


