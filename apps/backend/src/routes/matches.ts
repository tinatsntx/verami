import { Router } from "express";
import { CANDIDATES } from "../data/candidates";
import { whyThisCouldWork, firstMessageOpeners, draftIntroPlan } from "../ai/openai";
import { DEFAULTS } from "../config/defaults";

export const router = Router();

function scoreSnapshot(snapshot: any, cand: any) {
  let s = 0;
  const max = snapshot?.valuesMap?.distance_km ?? 30;
  const d = cand.distance_km ?? 999;
  if (d <= max) s += 40 * (1 - d / Math.max(max, 1));
  const minA = snapshot?.valuesMap?.age_range?.min ?? 18;
  const maxA = snapshot?.valuesMap?.age_range?.max ?? 99;
  if (cand.age >= minA && cand.age <= maxA) s += 35;
  const life = snapshot?.valuesMap?.lifestyle || {};
  if (life.smoking && life.smoking === cand.lifestyle.smoking) s += 15;
  if (life.drinking && life.drinking === cand.lifestyle.drinking) s += 10;
  return Math.max(0, Math.round(s));
}

router.post("/suggestions", async (req, res) => {
  try {
    const { snapshot, yourName } = req.body || {};
    if (!snapshot) return res.status(400).json({ ok: false, error: "missing snapshot" });

    const ranked = CANDIDATES.map((c) => ({ cand: c, score: scoreSnapshot(snapshot, c) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const results = [] as Array<Record<string, unknown>>;

    for (const { cand, score } of ranked) {
      let brief = "";
      try {
        brief = await whyThisCouldWork(snapshot?.valuesMap, cand);
      } catch {
        brief = `You and ${cand.name} align on distance and lifestyle. A simple coffee nearby could work.`;
      }
      results.push({ ...cand, score, brief });
    }

    res.json({ ok: true, suggestions: results });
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