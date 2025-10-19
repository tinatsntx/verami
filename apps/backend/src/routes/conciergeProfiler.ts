import crypto from "crypto";
import { Router } from "express";
import { z } from "zod";

import {
  CONFIDENCE_TARGET,
  MAX_QUESTIONS,
  applyAnswer,
  applySlateSelection,
  initFromForm,
  InMemoryTwoTowerIndex,
  proposeNextTurn,
  questionBank,
  type Candidate,
  type ProfileState
} from "@duet/conversational-profiler";

import { CANDIDATES as LEGACY_CANDIDATES } from "../data/candidates";

const STATE_SECRET = process.env.CONCIERGE_STATE_SECRET ?? "dev-only-insecure";

const questionMap = new Map(questionBank.map((question) => [question.id, question]));

const index = new InMemoryTwoTowerIndex();
const profilerCandidates = LEGACY_CANDIDATES.map((candidate, order) => mapCandidate(candidate, order));
profilerCandidates.forEach((candidate) => index.addProfile(candidate));

const answerSchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.string().min(1),
    kind: z.literal("single"),
    choice: z.string().min(1)
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal("bestworst"),
    most: z.string().min(1),
    least: z.string().min(1)
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal("triad"),
    choice: z.enum(["A", "B", "C"])
  })
]);

const turnSchema = z.object({
  sessionId: z.string().min(1),
  formData: z.record(z.any()).optional(),
  stateToken: z.string().min(1).optional(),
  answer: answerSchema.optional(),
  slatePick: z.string().min(1).optional(),
  skipQuestionId: z.string().min(1).optional()
});

export const conciergeProfilerRouter = Router();

conciergeProfilerRouter.get("/ping", (_req, res) => {
  res.json({ ok: true });
});

conciergeProfilerRouter.post("/turn", async (req, res) => {
  try {
    const parsed = turnSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_request", details: parsed.error.flatten() });
      return;
    }

    const { formData, stateToken, answer, slatePick, skipQuestionId } = parsed.data;

    let state: ProfileState | null = null;
    if (stateToken) {
      state = decodeState(stateToken);
    }

    if (!state) {
      if (!formData) {
        res.status(400).json({ error: "missing_form_data" });
        return;
      }
      state = initFromForm(formData);
      try {
        const keys = Object.keys(formData ?? {});
        console.info("[concierge-profiler] init state from seed keys:", keys.join(", "));
      } catch {
        console.info("[concierge-profiler] init state from seed");
      }
    }

    if (answer) {
      const question = questionMap.get(answer.id);
      if (!question) {
        res.status(400).json({ error: "unknown_question", questionId: answer.id });
        return;
      }

      if (question.kind !== answer.kind) {
        res.status(400).json({ error: "question_kind_mismatch", questionId: answer.id });
        return;
      }

      const libraryAnswer =
        answer.kind === "single"
          ? ({ question, choice: answer.choice } as const)
          : answer.kind === "bestworst"
          ? ({ question, best: answer.most, worst: answer.least } as const)
          : ({ question, choice: answer.choice } as const);

      state = applyAnswer(state, libraryAnswer as any);
      console.info("[concierge-profiler] applied answer for question:", question.id);
    }

    if (slatePick) {
      const selected = profilerCandidates.find((candidate) => candidate.id === slatePick);
      if (selected) {
        state = applySlateSelection(state, selected);
        console.info("[concierge-profiler] slate selection preference recorded:", selected.displayName);
      } else {
        console.info("[concierge-profiler] slate selection id not found:", slatePick);
      }
    }

    if (skipQuestionId && !state.askedQuestions.includes(skipQuestionId)) {
      state = {
        ...state,
        askedQuestions: [...state.askedQuestions, skipQuestionId]
      };
      console.info("[concierge-profiler] skipped question:", skipQuestionId);
    }

    const turn = await proposeNextTurn(state, index, {
      candidateSampleSize: 60,
      explorationRate: 0.1
    });

    const payloadQuestion = turn.question ? serializeQuestion(turn.question, state) : null;
    const payloadSlate = turn.slate?.map((entry) => {
      const slateCard: Record<string, unknown> = {
        id: entry.id,
        displayName: entry.displayName
      };
      if (entry.summary) slateCard.summary = entry.summary;
      if (entry.age != null) slateCard.age = entry.age;
      if (entry.photoUrl) slateCard.photoUrl = entry.photoUrl;
      if (entry.score != null) slateCard.score = entry.score;
      if (entry.extras && Object.keys(entry.extras).length) slateCard.extras = entry.extras;
      return slateCard;
    });

    const confidence = turn.meta?.confidence ?? 0;
    const askedCount = state.askedQuestions.length;
    const stateTokenPayload = encodeState(state);
    const baseMeta: Record<string, unknown> = {
      ...(turn.meta ?? {}),
      confidence,
      askedQuestions: askedCount
    };

    if (slatePick) {
      const pickedEntry = payloadSlate?.find((entry) => entry.id === slatePick);
      const pickedLabel =
        typeof pickedEntry?.displayName === "string" && pickedEntry.displayName.length
          ? pickedEntry.displayName
          : slatePick;
      const shouldCloseFlow = confidence >= CONFIDENCE_TARGET || askedCount >= MAX_QUESTIONS;
      const acknowledgement = shouldCloseFlow
        ? `Got it - ${pickedLabel} feels closest to your vibe. I'll line up the intro and nudge you once there's a mutual opt-in.`
        : `Noted - ${pickedLabel} feels closest to your vibe right now. I'll use that to tune the next slate.`;
      const combinedMeta: Record<string, unknown> = { ...baseMeta };
      if (shouldCloseFlow || combinedMeta["flowClosed"] === true) {
        combinedMeta["flowClosed"] = true;
      } else if ("flowClosed" in combinedMeta && combinedMeta["flowClosed"] !== true) {
        delete combinedMeta["flowClosed"];
      }
      res.json({
        message: shouldCloseFlow
          ? acknowledgement
          : turn.message
          ? `${acknowledgement} ${turn.message}`
          : acknowledgement,
        question: shouldCloseFlow ? null : payloadQuestion,
        slate: shouldCloseFlow ? null : payloadSlate ?? null,
        stateToken: stateTokenPayload,
        meta: combinedMeta
      });
      return;
    }

    res.json({
      message: turn.message,
      question: payloadQuestion,
      slate: payloadSlate ?? null,
      stateToken: stateTokenPayload,
      meta: baseMeta
    });
  } catch (error) {
    console.error("[concierge-profiler] turn error", error);
    res.status(500).json({ error: "internal_error" });
  }
});

function mapCandidate(
  candidate: (typeof LEGACY_CANDIDATES)[number],
  order: number
): Candidate {
  const tagSummary = candidate.tags.slice(0, 2).join(" & ");
  const summary = `${candidate.name} - ${tagSummary}`;
  return {
    id: candidate.id,
    displayName: candidate.name,
    summary,
    age: candidate.age,
    distanceKm: candidate.distance_km,
    lifestyle: {
      smoking: candidate.lifestyle.smoking,
      drinking: candidate.lifestyle.drinking
    },
    attributes: {
      group: order % 2 === 0 ? "primary" : "secondary",
      lifestyle: {
        smoking: candidate.lifestyle.smoking,
        drinking: candidate.lifestyle.drinking
      },
      values: candidate.tags.reduce<Record<string, number>>((acc, tag) => {
        acc[`tag_${tag.replace(/\s+/g, "_").toLowerCase()}`] = 1;
        return acc;
      }, {})
    },
    embedding: generateEmbedding(candidate.id),
    attractivenessWeights: [
      {
        feature: "lifestyle.outdoorsy",
        weight: candidate.tags.includes("hiking") ? 0.8 : 0.4,
        confidence: 0.6
      },
      {
        feature: "values.pet_flexible",
        weight: candidate.tags.includes("pets") ? 0.7 : 0.3,
        confidence: 0.5
      }
    ]
  };
}

function encodeState(state: ProfileState): string {
  const payload = Buffer.from(JSON.stringify(state), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", STATE_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function decodeState(token: string): ProfileState | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", STATE_SECRET).update(payload).digest("base64url");
  if (sig !== expected) {
    return null;
  }
  try {
    const json = Buffer.from(payload, "base64url").toString("utf8");
    return JSON.parse(json) as ProfileState;
  } catch {
    return null;
  }
}

function serializeQuestion(question: (typeof questionBank)[number], state: ProfileState) {
  const base = {
    id: question.id,
    kind: question.kind,
    text: question.text,
    choices: question.choices,
    dealbreaker: Boolean(question.dealbreaker),
    estimatedSeconds: question.estimatedSeconds
  };

  if (question.kind === "triad") {
    const preview = index.query(state.latentVector, 3).map((candidate) => ({
      id: candidate.id,
      displayName: candidate.displayName,
      summary: candidate.summary,
      age: candidate.age,
      photoUrl: candidate.photoUrl,
      distanceKm: candidate.distanceKm
    }));
    return { ...base, cards: preview };
  }

  return base;
}

function generateEmbedding(id: string): number[] {
  const vector: number[] = [];
  let hash = 0;
  for (let idx = 0; idx < id.length; idx += 1) {
    hash = (hash << 5) - hash + id.charCodeAt(idx);
    hash |= 0;
  }
  for (let i = 0; i < 12; i += 1) {
    hash = (hash * 1103515245 + 12345) % 2 ** 31;
    vector.push(((hash % 1000) - 500) / 500);
  }
  return vector;
}
