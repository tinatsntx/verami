import { Router } from "express";

import { loadCandidateSnapshots } from "../match/candidateRepository";
import { rankCandidates, type MatchContext } from "../match/matchingEngine";

export const router = Router();

router.get("/suggestions", async (_req, res) => {
  const candidates = await loadCandidateSnapshots(50);

  if (candidates.length === 0) {
    return res.json({ ok: true, matches: [], suggestions: "" });
  }

  const context: MatchContext = { intent: "long_term" };
  const ranked = rankCandidates(candidates, context, 3);

  const matches = ranked.map((result) => ({
    id: result.candidate.id,
    name: result.candidate.name,
    age: result.candidate.age,
    pronouns: result.candidate.pronouns,
    city: result.candidate.city,
    neighborhood: result.candidate.neighborhood,
    occupation: result.candidate.occupation,
    tagline: result.candidate.tagline,
    about: result.candidate.about,
    reasons: result.reasons,
    conflicts: result.conflicts,
  }));

  res.json({
    ok: true,
    matches,
    suggestions: matches.map((m) => `${m.name}: ${m.tagline ?? "Potential match"}`).join("\n"),
  });
});