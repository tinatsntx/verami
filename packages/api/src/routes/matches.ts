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

export default router;
