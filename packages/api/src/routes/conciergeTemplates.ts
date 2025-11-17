import { Router } from "express";
import { authMiddleware } from "../middleware/auth";
import { requireFlag } from "../middleware/requireFlag";
import { prisma } from "../lib/prisma";

const router = Router();

router.use(authMiddleware, requireFlag("sms_concierge_v1"));

router.get("/concierge/templates", async (_req, res) => {
  const rows = await prisma.messageTemplate.findMany({
    where: { channel: "sms", status: "enabled" },
    orderBy: { key: "asc" }
  });
  res.json({
    data: rows.map((row) => ({
      key: row.key,
      body: row.body,
      updatedAt: row.updatedAt
    }))
  });
});

export default router;
