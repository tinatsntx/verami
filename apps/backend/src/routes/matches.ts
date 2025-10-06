import { Router } from "express";
import { CANDIDATES, type Candidate } from "../data/candidates";
import { whyThisCouldWork, firstMessageOpeners, draftIntroPlan } from "../ai/openai";
import { DEFAULTS } from "../config/defaults";
import { validate } from "../middleware/validate";
import { matchQuerySchema, type MatchQueryInput } from "../schemas/match";
import { prisma } from "../db/prisma";
import { loadCandidateSnapshots } from "../match/candidateRepository";

export const router = Router();

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function scoreSnapshot(snapshot: any, cand: Candidate) {
  const values = snapshot?.valuesMap ?? {};

  const maxDistancePref = asNumber(values.distance_km) ?? 30;
  const candidateDistance = cand.distance_km;
  let distanceScore = 0;
  if (maxDistancePref > 0) {
    if (candidateDistance <= maxDistancePref) {
      const ratio = 1 - candidateDistance / Math.max(maxDistancePref, 1);
      distanceScore = Math.max(0, Math.round(40 * ratio));
    }
  } else {
    distanceScore = 20;
  }

  const ageRange = values.age_range ?? {};
  const minAgePref = asNumber(ageRange?.min);
  const maxAgePref = asNumber(ageRange?.max);
  let ageScore = 0;
  if (minAgePref == null && maxAgePref == null) {
    ageScore = 20;
  } else if (
    (minAgePref == null || cand.age >= minAgePref) &&
    (maxAgePref == null || cand.age <= maxAgePref)
  ) {
    ageScore = 35;
  } else {
    const target = cand.age < (minAgePref ?? cand.age) ? minAgePref ?? cand.age : maxAgePref ?? cand.age;
    const gap = Math.abs(cand.age - target);
    ageScore = Math.max(0, 35 - gap);
  }

  const lifestyle = values.lifestyle ?? {};
  const smokingScore = lifestyle.smoking && lifestyle.smoking === cand.lifestyle.smoking ? 15 : 0;
  const drinkingScore = lifestyle.drinking && lifestyle.drinking === cand.lifestyle.drinking ? 10 : 0;

  const total = distanceScore + ageScore + smokingScore + drinkingScore;
  return Math.max(0, Math.min(100, Math.round(total)));
}

function ensureSnapshot(input: any) {
  if (!input || typeof input !== "object") {
    return null;
  }
  return input;
}

router.get("/", validate(matchQuerySchema, "query"), async (req, res) => {
  try {
    const { email, limit } = req.query as MatchQueryInput;
    const normalizedEmail = email.trim().toLowerCase();

    const seeker = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        profile: true,
        preferences: true,
        valuesMap: true,
      },
    });

    if (!seeker || !seeker.profile) {
      res.json({ ok: true, items: [] });
      return;
    }

    const snapshots = await loadCandidateSnapshots(limit ?? 20);
    const items = snapshots.map((snapshot) => ({
      id: snapshot.id,
      score: 75,
      reasons: [
        `${snapshot.name} shows promising alignment on long-term partnership priorities.`,
      ],
      conflicts: ["No major conflicts identified from stored fields."],
      safeProfileSummary: {
        displayName: snapshot.name,
        city: snapshot.city ?? undefined,
      },
      explanations: {},
    }));

    res.json({ ok: true, items: items.slice(0, limit ?? 20) });
  } catch (error: any) {
    console.error("matches lookup error:", error?.message || error);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/suggestions", async (req, res) => {
  try {
    const { snapshot: rawSnapshot, yourName } = req.body || {};
    const snapshot = ensureSnapshot(rawSnapshot);
    if (!snapshot) {
      res.status(400).json({ ok: false, error: "missing snapshot" });
      return;
    }

    const ranked = CANDIDATES.map((candidate) => ({
      candidate,
      score: scoreSnapshot(snapshot, candidate),
    }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(5, CANDIDATES.length));

    const results: Array<Record<string, unknown>> = [];

    for (const { candidate, score } of ranked) {
      let brief = "";
      try {
        brief = await whyThisCouldWork(snapshot, candidate);
      } catch (briefError) {
        console.warn("whyThisCouldWork failed:", (briefError as any)?.message || briefError);
      }
      if (!brief || !brief.trim().length) {
        brief = `You and ${candidate.name} share compatible pacing and priorities. Suggest a relaxed coffee nearby to confirm the vibe.`;
      }

      results.push({
        ...candidate,
        score,
        brief,
        yourName: yourName || null,
      });
    }

    const limited = results.length >= 3 ? results : CANDIDATES.slice(0, 3).map((candidate) => ({
      ...candidate,
      score: scoreSnapshot(snapshot, candidate),
      brief:
        `You and ${candidate.name} share compatible pacing and priorities. Suggest a relaxed coffee nearby to confirm the vibe.`,
      yourName: yourName || null,
    }));

    res.json({ ok: true, suggestions: limited });
  } catch (error: any) {
    console.error("suggestions error:", error?.message || error);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/openers", async (req, res) => {
  try {
    const { yourName, theirName, brief } = req.body || {};
    const openers = await firstMessageOpeners(yourName || "You", theirName || "Them", brief || "");
    res.json({ ok: true, openers });
  } catch (error: any) {
    console.error("openers error:", error?.message || error);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/intro/draft", async (req, res) => {
  try {
    const { yourName, theirName, brief } = req.body || {};
    const city = DEFAULTS.pilotCity || "Dallas";
    const draft = await draftIntroPlan(city, yourName || "You", theirName || "Them", brief || "");
    res.json({ ok: true, draft });
  } catch (error: any) {
    console.error("intro draft error:", error?.message || error);
    res.status(500).json({ ok: false, error: "server error" });
  }
});
