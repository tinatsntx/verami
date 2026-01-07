// file: src/routes/matches.ts
import { Router } from 'express';
import createError from 'http-errors';
import { prisma } from '../lib/prisma';
import { authenticate, requireAuth } from '../middleware/auth';
import { requireLaunchGate } from '../middleware/requireLaunchGate';
import { requireState } from '../middleware/requireState';
import { emitToUser } from '../realtime/io';
import { toPublicProfile } from './helpers';

const router = Router();

const ensureActiveState = [authenticate, requireAuth, requireLaunchGate(), requireState('ACTIVE')] as const;

router.get('/matches/recommendations', ...ensureActiveState, async (req, res, next) => {
  try {
    const recommendations = await prisma.profile.findMany({
      where: {
        userId: { not: req.user!.id },
        visible: true,
        user: {
          state: 'ACTIVE'
        }
      },
      select: {
        userId: true,
        displayName: true,
        bio: true,
        location: true,
        photos: true,
        educationLevel: true,
        industry: true,
        workStyle: true
      },
      take: 10
    });

    res.json({
      recommendations: recommendations
        .map((profile) => toPublicProfile(profile))
        .filter((profile): profile is NonNullable<typeof profile> => Boolean(profile))
    });
  } catch (error) {
    next(error);
  }
});

router.post('/matches/:userId/like', ...ensureActiveState, async (req, res, next) => {
  try {
    const currentUser = req.user!;
    const targetUserId = req.params.userId;

    if (currentUser.id === targetUserId) {
      throw createError(400, 'Cannot like yourself');
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: { profile: true }
    });

    if (!targetUser || targetUser.state !== 'ACTIVE') {
      throw createError(404, 'User not available for matching');
    }

    const [userLowId, userHighId] =
      currentUser.id < targetUserId ? [currentUser.id, targetUserId] : [targetUserId, currentUser.id];

    const result = await prisma.$transaction(async (tx) => {
      let match = await tx.match.findUnique({
        where: { userLowId_userHighId: { userLowId, userHighId } },
        include: {
          userA: { include: { profile: true } },
          userB: { include: { profile: true } }
        }
      });

      let newlyAccepted = false;

      if (!match) {
        match = await tx.match.create({
          data: {
            userAId: currentUser.id,
            userBId: targetUserId,
            userLowId,
            userHighId,
            status: 'PENDING'
          },
          include: {
            userA: { include: { profile: true } },
            userB: { include: { profile: true } }
          }
        });
      } else if (match.status === 'PENDING' && match.userAId !== currentUser.id) {
        match = await tx.match.update({
          where: { id: match.id },
          data: { status: 'ACCEPTED' },
          include: {
            userA: { include: { profile: true } },
            userB: { include: { profile: true } }
          }
        });
        newlyAccepted = true;
        await tx.conversation.create({
          data: {
            matchId: match.id
          }
        });
        await tx.notification.createMany({
          data: [
            {
              userId: match.userAId,
              type: 'NEW_MATCH',
              payload: { matchId: match.id, otherUserId: match.userBId }
            },
            {
              userId: match.userBId,
              type: 'NEW_MATCH',
              payload: { matchId: match.id, otherUserId: match.userAId }
            }
          ]
        });
      } else if (match.status === 'DECLINED' || match.status === 'UNMATCHED') {
        match = await tx.match.update({
          where: { id: match.id },
          data: {
            status: 'PENDING',
            userAId: currentUser.id,
            userBId: targetUserId
          },
          include: {
            userA: { include: { profile: true } },
            userB: { include: { profile: true } }
          }
        });
      }

      return { match, newlyAccepted };
    });

    if (result.newlyAccepted) {
      emitToUser(result.match.userAId, 'matches:new', {
        matchId: result.match.id,
        otherUser: {
          id: result.match.userBId,
          displayName: result.match.userB.profile?.displayName ?? null
        },
        status: result.match.status
      });
      emitToUser(result.match.userBId, 'matches:new', {
        matchId: result.match.id,
        otherUser: {
          id: result.match.userAId,
          displayName: result.match.userA.profile?.displayName ?? null
        },
        status: result.match.status
      });
    }

    res.json({
      match: {
        id: result.match.id,
        status: result.match.status
      }
    });
  } catch (error) {
    next(error);
  }
});

router.post('/matches/:userId/decline', ...ensureActiveState, async (req, res, next) => {
  try {
    const currentUser = req.user!;
    const targetUserId = req.params.userId;

    if (currentUser.id === targetUserId) {
      throw createError(400, 'Cannot decline yourself');
    }

    const [userLowId, userHighId] =
      currentUser.id < targetUserId ? [currentUser.id, targetUserId] : [targetUserId, currentUser.id];

    await prisma.match.upsert({
      where: { userLowId_userHighId: { userLowId, userHighId } },
      update: {
        status: 'DECLINED',
        userAId: currentUser.id,
        userBId: targetUserId
      },
      create: {
        userAId: currentUser.id,
        userBId: targetUserId,
        userLowId,
        userHighId,
        status: 'DECLINED'
      }
    });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

export default router;
