import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';

type ConciergeSession = {
  id: string;
  name: string;
  email: string | null;
  transcript: Array<{ role: 'user' | 'assistant'; text: string }>;
  createdAt: number;
};

type SnapshotIdentity = {
  pronouns: string | null;
  genderIdentities: string[];
  sexualOrientations: string[];
  relationshipStyles: string[];
};

const sessions = new Map<string, ConciergeSession>();
const identitySnapshots = new Map<string, SnapshotIdentity>();

const startSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().email().optional(),
  intakeSummary: z.string().optional(),
  calibrationSummary: z.string().optional(),
  calibrationHighlights: z.array(z.string()).optional()
});

const replySchema = z.object({
  sessionId: z.string().min(1),
  text: z.string().optional(),
  directive: z.enum(['skip', 'refine', 'date_idea']).optional(),
  context: z.string().optional()
});

const completeSchema = z.object({
  sessionId: z.string().min(1),
  email: z.string().email().optional()
});

const previousSchema = z.object({
  email: z.string().email()
});

const snapshotUpdateSchema = z.object({
  email: z.string().email(),
  identity: z.object({
    pronouns: z.string().nullable(),
    genderIdentities: z.array(z.string()),
    sexualOrientations: z.array(z.string()),
    relationshipStyles: z.array(z.string())
  })
});

function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return Math.random().toString(36).slice(2, 12);
  }
}

function sanitizeIdentity(raw: SnapshotIdentity): SnapshotIdentity {
  const cleanList = (values: string[]) =>
    Array.from(
      new Set(
        values
          .map((value) => value?.trim())
          .filter((value): value is string => Boolean(value))
          .slice(0, 10)
      )
    );
  return {
    pronouns: raw.pronouns?.trim() || null,
    genderIdentities: cleanList(raw.genderIdentities ?? []),
    sexualOrientations: cleanList(raw.sexualOrientations ?? []),
    relationshipStyles: cleanList(raw.relationshipStyles ?? [])
  };
}

const DEFAULT_ASSISTANT_REPLY =
  "Thanks for the update! I'll keep this on the concierge radar. Share anything specific you'd like me to help with next, or let me know if you want date ideas, reminders, or to log new feedback.";

function extractFirstName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'there';
  const parts = trimmed.split(/\s+/);
  return parts[0] || 'there';
}

function summarizeBlock(text: string | undefined | null, limit = 220): string | null {
  if (!text) return null;
  const lines = text
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return null;
  const primary = lines[0];
  if (primary.length <= limit) {
    return primary;
  }
  return `${primary.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

function buildOpeningReply({
  name,
  intakeSummary,
  calibrationSummary,
  calibrationHighlights
}: {
  name: string;
  intakeSummary?: string | null;
  calibrationSummary?: string | null;
  calibrationHighlights?: string[] | null;
}): string {
  const firstName = extractFirstName(name);
  const lines: string[] = [
    `Hi ${firstName}! I'm your concierge, and I'll keep an eye on everything you've shared so we can move quickly when promising matches pop up.`
  ];

  const calibrationLine = summarizeBlock(calibrationSummary);
  if (calibrationLine) {
    lines.push(calibrationLine);
  } else {
    const intakeLine = summarizeBlock(intakeSummary);
    if (intakeLine) {
      lines.push(intakeLine);
    }
  }

  if (calibrationHighlights?.length) {
    const highlights = calibrationHighlights
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 3);
    if (highlights.length) {
      lines.push(`Recent highlights: ${highlights.join('; ')}.`);
    }
  }

  const OPENING_QUESTIONS = [
    "Quick calibration: what's one thing you're absolutely done tolerating in dating?",
    "How should a first meet feel for you right now — quick coffee, an activity, or dinner?",
    "What's the top must-have you want me to remember as I search?"
  ];

  const question =
    calibrationHighlights?.find((line) => line.trim().length > 0)?.trim() ?? OPENING_QUESTIONS[0];

  lines.push(
    "Let me know what you'd like to tackle next - I can capture new preferences, surface intros, suggest date ideas, or set reminders.",
    question
  );

  return lines.join(' ');
}

export function createConciergeRouter(): Router {
  const router = Router();

  router.post('/intake/start', (req, res) => {
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'invalid_request' });
      return;
    }

    const { name, email, intakeSummary, calibrationSummary, calibrationHighlights } = parsed.data;
    const normalizedEmail = email?.trim().toLowerCase() || null;
    const sessionId = randomId();
    const openingReply = buildOpeningReply({
      name,
      intakeSummary,
      calibrationSummary,
      calibrationHighlights
    });

    sessions.set(sessionId, {
      id: sessionId,
      name: name.trim(),
      email: normalizedEmail,
      createdAt: Date.now(),
      transcript: [{ role: 'assistant', text: openingReply }]
    });

    const identity = normalizedEmail ? identitySnapshots.get(normalizedEmail) ?? null : null;

    res.json({
      ok: true,
      sessionId,
      reply: openingReply,
      savedSnapshot: identity ? { identity } : null,
      savedUpdatedAt: null,
      savedIntakeSummary: null
    });
  });

  router.post('/intake/reply', (req, res) => {
    const parsed = replySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'invalid_request' });
      return;
    }
    const { sessionId, text, directive } = parsed.data;
    const session = sessions.get(sessionId);
    if (!session) {
      res.status(404).json({ ok: false, error: 'session_not_found' });
      return;
    }

    if (text) {
      session.transcript.push({ role: 'user', text: text.trim() });
    }

    let reply: string;
    switch (directive) {
      case 'skip':
        reply = "No worries, I'll steer the conversation to a new topic.";
        break;
      case 'refine':
        reply = "Got it — I'll rephrase and ask in a different way.";
        break;
      case 'date_idea':
        reply = "Happy to brainstorm! Tell me what kind of vibe or area you're thinking about.";
        break;
      default:
        reply = DEFAULT_ASSISTANT_REPLY;
    }

    session.transcript.push({ role: 'assistant', text: reply });

    res.json({ ok: true, reply });
  });

  router.post('/intake/complete', (req, res) => {
    const parsed = completeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'invalid_request' });
      return;
    }
    const { sessionId, email } = parsed.data;
    const session = sessions.get(sessionId);
    if (session && email) {
      session.email = email.trim().toLowerCase();
    }
    res.json({ ok: true, snapshot: {} });
  });

  router.post('/intake/previous', (req, res) => {
    const parsed = previousSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'invalid_request' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const identity = identitySnapshots.get(email) ?? null;
    res.json({
      ok: true,
      snapshot: identity ? { identity } : null,
      intakeSummary: null,
      name: null,
      updatedAt: null
    });
  });

  router.post('/snapshot/update', (req, res) => {
    const parsed = snapshotUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'invalid_request' });
      return;
    }
    const normalized = parsed.data.email.trim().toLowerCase();
    const sanitized = sanitizeIdentity(parsed.data.identity);
    identitySnapshots.set(normalized, sanitized);
    res.json({
      ok: true,
      snapshot: { identity: sanitized }
    });
  });

  return router;
}
