// apps/backend/src/routes/concierge.ts
import { Router } from "express";
import crypto from "crypto";
import {
  conciergeChat,
  extractSnapshotFromTranscript,
  generateMatchRecommendations,
} from "../ai/openai";
import { validate } from "../middleware/validate";
import {
  conciergeIntakeCompleteSchema,
  conciergeIntakeReplySchema,
  conciergeIntakeStartSchema,
  intakeDraftPersistSchema,
  intakeDraftQuerySchema,
} from "@duet/shared";

export const router = Router();

// In-memory store for transient chat sessions (user/assistant pairs only)
type ChatMsg = { role: "user" | "assistant"; content: string };
const SESSIONS = new Map<string, { messages: ChatMsg[]; name?: string }>();
const DRAFTS = new Map<string, { draft: unknown; updatedAt: string }>();

router.get("/ping", (_req, res) => res.json({ ok: true, where: "concierge" }));

router.post("/intake/draft", validate(intakeDraftPersistSchema), async (req, res) => {
  const { email, draft } = req.body;
  const updatedAt = new Date().toISOString();
  DRAFTS.set(email.toLowerCase(), { draft, updatedAt });
  res.json({ ok: true, updatedAt });
});

router.get("/intake/draft", validate(intakeDraftQuerySchema, "query"), async (req, res) => {
  const email = String((req.query as { email: string }).email).toLowerCase();
  const record = DRAFTS.get(email);
  res.json({ ok: true, draft: record?.draft ?? null, updatedAt: record?.updatedAt ?? null });
});

router.post(
  "/intake/start",
  validate(conciergeIntakeStartSchema),
  async (req, res) => {
    try {
      const name: string = req.body?.name || "there";
      const sessionId = crypto.randomUUID();

      const messages: ChatMsg[] = [
        { role: "user", content: `My name is ${name}. Help me start.` },
      ];

      const reply = await conciergeChat("Intake", messages);

      messages.push({ role: "assistant", content: reply });
      SESSIONS.set(sessionId, { messages, name });

      res.json({ ok: true, sessionId, reply });
    } catch (err: any) {
      console.error("concierge intake start error:", err?.message || err);
      res.status(500).json({ ok: false, error: err?.message || "server error" });
    }
  },
);

router.post(
  "/intake/reply",
  validate(conciergeIntakeReplySchema),
  async (req, res) => {
    try {
      const { sessionId, text } = req.body || {};
      const s = SESSIONS.get(sessionId);
      if (!s) return res.status(400).json({ ok: false, error: "invalid sessionId" });

      s.messages.push({ role: "user", content: text });
      const reply = await conciergeChat("Intake", s.messages);
      s.messages.push({ role: "assistant", content: reply });

      res.json({ ok: true, reply });
    } catch (err: any) {
      console.error("concierge intake reply error:", err?.message || err);
      res.status(500).json({ ok: false, error: err?.message || "server error" });
    }
  },
);

router.post(
  "/intake/complete",
  validate(conciergeIntakeCompleteSchema),
  async (req, res) => {
    try {
      const { sessionId } = req.body || {};
      const s = SESSIONS.get(sessionId);
      if (!s) return res.status(400).json({ ok: false, error: "invalid sessionId" });

      const transcript = s.messages
        .map((m) => (m.role === "user" ? `U: ${m.content}` : `A: ${m.content}`))
        .join("\n");

      const snapshot = await extractSnapshotFromTranscript(transcript);
      const recommendation = await generateMatchRecommendations(snapshot);

      SESSIONS.delete(sessionId);

      const matches = recommendation.matches.map((m) => ({
        id: m.candidate.id,
        name: m.candidate.name,
        age: m.candidate.age,
        pronouns: m.candidate.pronouns,
        city: m.candidate.city,
        neighborhood: m.candidate.neighborhood,
        occupation: m.candidate.occupation,
        tagline: m.candidate.tagline,
        about: m.candidate.about,
        values: m.candidate.values,
        interests: m.candidate.interests,
        lifestyle: m.candidate.lifestyle,
        readyFor: m.candidate.readyFor,
        sharedValues: m.sharedValues,
        whyItWorks: m.whyItWorks,
        conversationStarter: m.conversationStarter,
        headline: m.headline || m.candidate.tagline,
      }));

      res.json({
        ok: true,
        summary: recommendation.summary,
        matches,
        transcript,
        snapshot,
      });
    } catch (err: any) {
      console.error("concierge intake complete error:", err?.message || err);
      res.status(500).json({ ok: false, error: err?.message || "server error" });
    }
  },
);