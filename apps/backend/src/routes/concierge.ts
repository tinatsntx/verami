import { Router } from "express";
import { conciergeChat, extractSnapshotFromTranscript, type Msg } from "../ai/openai";
import { randomUUID } from "crypto";
import { validate } from "../middleware/validate";
import {
  conciergeIntakeStartSchema,
  conciergeIntakeReplySchema,
  conciergeIntakeCompleteSchema,
  type ConciergeIntakeStartInput,
  type ConciergeIntakeReplyInput,
  type ConciergeIntakeCompleteInput,
} from "@duet/shared";

export const router = Router();

type Session = { messages: Msg[]; name?: string; intakeSummary?: string };
const SESSIONS = new Map<string, Session>();

const generateSessionId = () =>
  globalThis.crypto?.randomUUID?.() ??
  (typeof randomUUID === "function" ? randomUUID() : Math.random().toString(36).slice(2));

router.get("/ping", (_req, res) => res.json({ ok: true, where: "concierge" }));

router.post("/intake/start", validate(conciergeIntakeStartSchema), async (req, res) => {
  try {
    const { name: providedName, intakeSummary } = req.body as ConciergeIntakeStartInput;
    const name = providedName && providedName.trim() ? providedName.trim() : "there";
    const summary = typeof intakeSummary === "string" ? intakeSummary.trim() : "";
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

    SESSIONS.set(sessionId, { messages, name, intakeSummary: summary || undefined });
    res.json({ ok: true, sessionId, reply });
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
    res.json({ ok: true, snapshot });
  } catch (err: any) {
    console.error("concierge complete error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});
