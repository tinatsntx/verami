import { Router } from "express";
import { conciergeChat, extractSnapshotFromTranscript, type Msg } from "../ai/openai";
import { randomUUID } from "crypto";

export const router = Router();

type Session = { messages: Msg[]; name?: string };
const SESSIONS = new Map<string, Session>();

const generateSessionId = () =>
  globalThis.crypto?.randomUUID?.() ??
  (typeof randomUUID === "function" ? randomUUID() : Math.random().toString(36).slice(2));

router.get("/ping", (_req, res) => res.json({ ok: true, where: "concierge" }));

router.post("/intake/start", async (req, res) => {
  try {
    const rawName = req.body?.name;
    const name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : "there";
    const sessionId = generateSessionId();

    const messages: Msg[] = [
      { role: "user", content: `My name is ${name}. Help me start.` },
    ];

    const reply = await conciergeChat("Intake", messages);
    messages.push({ role: "assistant", content: reply });

    SESSIONS.set(sessionId, { messages, name });
    res.json({ ok: true, sessionId, reply });
  } catch (err: any) {
    console.error("concierge start error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});

router.post("/intake/reply", async (req, res) => {
  try {
    const { sessionId, text } = req.body || {};
    const session = typeof sessionId === "string" ? SESSIONS.get(sessionId) : undefined;
    if (!session) {
      res.status(400).json({ ok: false, error: "invalid sessionId" });
      return;
    }
    const msg = typeof text === "string" ? text.trim() : "";
    if (!msg) {
      res.status(400).json({ ok: false, error: "empty text" });
      return;
    }

    session.messages.push({ role: "user", content: msg });
    const reply = await conciergeChat("Intake", session.messages);
    session.messages.push({ role: "assistant", content: reply });

    res.json({ ok: true, reply });
  } catch (err: any) {
    console.error("concierge reply error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});

router.post("/intake/complete", async (req, res) => {
  try {
    const { sessionId } = req.body || {};
    const session = typeof sessionId === "string" ? SESSIONS.get(sessionId) : undefined;
    if (!session) {
      res.status(400).json({ ok: false, error: "invalid sessionId" });
      return;
    }

    const transcript = session.messages
      .filter((m) => m.role !== "system")
      .map((m) => (m.role === "user" ? `U: ${m.content}` : `A: ${m.content}`))
      .join("\n");

    const snapshot = await extractSnapshotFromTranscript(transcript);
    SESSIONS.delete(sessionId);
    res.json({ ok: true, snapshot });
  } catch (err: any) {
    console.error("concierge complete error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});

