import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { requireFlag } from "../middleware/requireFlag";
import { extendMatch, getMatch, startConversationViaPrompt, createMatch } from "../services/matchService";

const router = Router();
router.use(authMiddleware, requireFlag("opening_moves_v1"));

router.get("/matches/:id", async (req, res) => {
  try {
    const match = await getMatch(req.params.id, req.user!.sub);
    const now = new Date();
    const minutesRemaining = Math.max(0, Math.ceil((match.expiresAt.getTime() - now.getTime()) / 60000));
    const payload = {
      id: match.id,
      status: match.status,
      policy: match.policy,
      createdAt: match.createdAt,
      expiresAt: match.expiresAt,
      extendedById: match.extendedById,
      canExtend: !match.extendedById && match.status !== "expired",
      startedViaPromptId: match.startedViaPromptId,
      timerMinutesRemaining: minutesRemaining,
      conversation: match.conversation
        ? {
            id: match.conversation.id,
            state: match.conversation.state,
            firstMessageAt: match.conversation.firstMessageAt
          }
        : null,
      participants: [
        {
          id: match.userAId,
          displayName: match.userA.displayName,
          gender: match.userA.gender
        },
        {
          id: match.userBId,
          displayName: match.userB.displayName,
          gender: match.userB.gender
        }
      ]
    };
    res.json({ data: payload });
  } catch (error) {
    if ((error as Error).message === "Forbidden") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    if ((error as Error).message === "Match not found") {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    throw error;
  }
});

router.post("/matches/:id/extend", async (req, res) => {
  try {
    const match = await extendMatch(req.params.id, req.user!.sub);
    res.json({ data: { id: match.id, expiresAt: match.expiresAt, extendedById: match.extendedById } });
  } catch (error) {
    const message = (error as Error).message;
    if (message === "Match not found") {
      res.status(404).json({ error: message });
      return;
    }
    if (message === "Forbidden") {
      res.status(403).json({ error: message });
      return;
    }
    res.status(409).json({ error: message });
    return;
  }
});

const openingMoveSchema = z.object({
  promptId: z.string().optional()
});

router.post("/conversations/:id/opening-move", async (req, res) => {
  const body = openingMoveSchema.parse(req.body);
  try {
    const updated = await startConversationViaPrompt({
      conversationId: req.params.id,
      userId: req.user!.sub,
      promptId: body.promptId
    });
    res.json({
      data: {
        matchId: updated.id,
        conversation: updated.conversation,
        status: updated.status,
        startedViaPromptId: updated.startedViaPromptId
      }
    });
  } catch (error) {
    const message = (error as Error).message;
    if (message === "Conversation not found" || message === "Match not found" || message === "Prompt not found") {
      res.status(404).json({ error: message });
      return;
    }
    if (message === "Forbidden" || message === "Opening move not allowed by policy") {
      res.status(403).json({ error: message });
      return;
    }
    if (message === "Match expired") {
      res.status(409).json({ error: message });
      return;
    }
    throw error;
  }
});

// Internal helper route for tests only (guarded by NODE_ENV)
if (process.env.NODE_ENV !== "production") {
  router.post("/matches", async (req, res) => {
    const schema = z.object({
      userAId: z.string(),
      userBId: z.string(),
      policy: z.enum(["women_first", "either_first", "prompt_only"]),
      expiresAt: z.string().datetime().optional()
    });
    const body = schema.parse(req.body);
    const match = await createMatch({
      userAId: body.userAId,
      userBId: body.userBId,
      policy: body.policy,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : undefined
    });
    res.status(201).json({ data: match });
  });
}

type DemoCandidate = {
  id: string;
  name: string;
  age: number;
  distance_km: number;
  interests: string[];
};

const DEMO_CANDIDATES: DemoCandidate[] = [
  {
    id: "demo_alex",
    name: "Alex",
    age: 34,
    distance_km: 6,
    interests: ["coffee shops", "live jazz"]
  },
  {
    id: "demo_sam",
    name: "Sam",
    age: 38,
    distance_km: 11,
    interests: ["bookstores", "weekend hikes"]
  },
  {
    id: "demo_jordan",
    name: "Jordan",
    age: 41,
    distance_km: 18,
    interests: ["farmers markets", "classic films"]
  }
];

router.post("/matches/suggestions", async (req, res) => {
  const yourName = typeof req.body?.yourName === "string" && req.body.yourName.trim().length
    ? req.body.yourName.trim()
    : "You";
  try {
    const suggestions = DEMO_CANDIDATES.map((candidate, index) => {
      const scoreBase = 82 - index * 6;
      return {
        id: candidate.id,
        name: candidate.name,
        age: candidate.age,
        distance_km: candidate.distance_km,
        score: Math.max(60, scoreBase),
        brief: `${candidate.name} also enjoys ${candidate.interests.join(
          " + "
        )}. Suggest a relaxed catch-up nearby so ${yourName} can compare notes.`,
        chat: null
      };
    });
    res.json({ ok: true, suggestions });
  } catch (error) {
    res.status(500).json({ ok: false, error: "matches_unavailable" });
  }
});

router.post("/matches/openers", async (req, res) => {
  const yourName = typeof req.body?.yourName === "string" && req.body.yourName.trim().length
    ? req.body.yourName.trim()
    : "You";
  const theirName = typeof req.body?.theirName === "string" && req.body.theirName.trim().length
    ? req.body.theirName.trim()
    : "them";
  const brief = typeof req.body?.brief === "string" ? req.body.brief : "";
  const openers = [
    `Hi ${theirName}! ${brief ? `${brief} — ` : ""}Would you be up for swapping favorite local spots sometime soon?`,
    `${theirName}, ${yourName} here. Want to grab coffee this week and compare notes on upcoming gallery openings?`,
    `Hey ${theirName}, your profile radiates good energy. Feel like planning a relaxed walk-and-talk to see if the vibe matches in person?`
  ];
  res.json({ ok: true, openers });
});

router.post("/matches/intro/draft", async (req, res) => {
  const theirName = typeof req.body?.theirName === "string" && req.body.theirName.trim().length
    ? req.body.theirName.trim()
    : "them";
  const opener =
    `Hi ${theirName}! I'd love to plan something simple so we can chat without distractions. Are you free one evening this week?`;
  const draft = {
    opener,
    plan: {
      day: "Thursday",
      window: "early evening",
      vibe: "casual wine bar",
      area: "Uptown"
    }
  };
  res.json({ ok: true, draft });
});

export default router;
