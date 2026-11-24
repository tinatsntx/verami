import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db/prisma';
import { asyncHandler } from '../middleware/errors';
import { validateBody } from '../middleware/validate';
import { blockMember } from '../services/memberBlocks';
export const memberBlocksRouter = Router();
memberBlocksRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
memberBlocksRouter.post(
  '/',
  validateBody(z.object({ targetUserId: z.string().uuid() }).strict()),
  asyncHandler(async (req, res) => {
    res.json(await blockMember(req.user!.id, req.body.targetUserId));
  }),
);
memberBlocksRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const items = await prisma.memberBlock.findMany({
      where: { blockerId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      select: {
        blockedId: true,
        createdAt: true,
        blocked: { select: { profile: { select: { displayName: true } } } },
      },
    });
    res.json({
      items: items.map((item) => ({
        id: item.blockedId,
        name: item.blocked.profile?.displayName || 'Member',
        createdAt: item.createdAt,
      })),
    });
  }),
);
memberBlocksRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const target = z.string().uuid().safeParse(req.params.id);
    if (!target.success) {
      res.status(400).json({ ok: false });
      return;
    }
    await prisma.memberBlock.deleteMany({
      where: { blockerId: req.user!.id, blockedId: target.data },
    });
    res.json({ ok: true });
  }),
);
