import { Router } from "express";
import { conciergeChat } from "../ai/openai";

export const router = Router();

// quick sanity check
router.get("/ping", (_req, res) => res.json({ ok: true, where: "concierge" }));

// was: "/intake:start"  <-- colons are params in Express
router.post("/intake/start", async (req, res) => {
  try {
    const name = req.body?.name ?? "there";
    const reply = await conciergeChat("Intake", [
      { role: "user", content: `My name is ${name}. Help me start.` },
    ]);
    res.json({ ok: true, reply });
  } catch (err: any) {
    console.error("concierge intake error:", err?.message || err);
    res.status(500).json({ ok: false, error: err?.message || "server error" });
  }
});
