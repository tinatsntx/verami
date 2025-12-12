import { Router } from "express";

export const router = Router();
const gitSha = process.env.GIT_SHA || process.env.COMMIT_SHA;

router.get("/", (_req, res) =>
  res.json({
    ok: true,
    service: "duet-backend",
    gitSha: gitSha || undefined,
    timestamp: new Date().toISOString(),
  }),
);
