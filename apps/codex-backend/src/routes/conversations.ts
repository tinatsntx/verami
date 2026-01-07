// file: src/routes/conversations.ts
import { Router } from 'express';
import createError from 'http-errors';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAuth } from '../middleware/auth';
import { requireHighTrust, requireLaunchGate } from '../middleware/requireLaunchGate';
import { requireState } from '../middleware/requireState';
import { emitToUser } from '../realtime/io';
import { detectJobSolicitation } from '../policy/jobSolicitation';
import {
  abuseGuardrailsEnabled,
  getJobSolicitationCooldown,
  recordJobSolicitationSignal
} from '../services/abuseSignalService';
import { logger } from '../lib/logger';

const router = Router();
const ensureActiveState = [authenticate, requireAuth, requireLaunchGate(), requireState('ACTIVE')] as const;

router.get('/conversations', ...ensureActiveState, async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const conversations = await prisma.conversation.findMany({
      where: {
        match: {
          status: 'ACCEPTED',
          OR: [{ userAId: userId }, { userBId: userId }]
        }
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        match: {
          select: {
            id: true,
            userAId: true,
            userBId: true,
            userA: { select: { id: true, profile: true } },
            userB: { select: { id: true, profile: true } }
          }
        }
      }
    });

    const formatted = conversations.map((conversation) => {
      const other =
        conversation.match.userAId === userId ? conversation.match.userB : conversation.match.userA;
      return {
        id: conversation.id,
        matchId: conversation.match.id,
        otherUser: {
          id: other.id,
          displayName: other.profile?.displayName ?? null
        },
        updatedAt: conversation.updatedAt
      };
    });

    res.json({ conversations: formatted });
  } catch (error) {
    next(error);
  }
});

const messagesQuery = z.object({
  cursor: z.string().datetime().optional(),
  limit: z.coerce.number().min(1).max(50).optional()
});

router.get('/conversations/:id/messages', ...ensureActiveState, async (req, res, next) => {
  try {
    const { cursor, limit = 30 } = messagesQuery.parse(req.query);
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: req.params.id,
        match: {
          status: 'ACCEPTED',
          OR: [{ userAId: req.user!.id }, { userBId: req.user!.id }]
        }
      }
    });

    if (!conversation) {
      throw createError(404, 'Conversation not found');
    }

    const messages = await prisma.message.findMany({
      where: {
        conversationId: conversation.id,
        ...(cursor ? { createdAt: { lt: new Date(cursor) } } : {})
      },
      orderBy: { createdAt: 'desc' },
      take: limit
    });

    res.json({
      messages: messages.map((message) => ({
        id: message.id,
        body: message.body,
        senderId: message.senderId,
        createdAt: message.createdAt,
        readAt: message.readAt
      }))
    });
  } catch (error) {
    next(error);
  }
});

const newMessageSchema = z.object({
  body: z.string().min(1).max(2000)
});

router.post('/conversations/:id/messages', ...ensureActiveState, requireHighTrust(), async (req, res, next) => {
  try {
    const { body } = newMessageSchema.parse(req.body);
    const conversation = await prisma.conversation.findFirst({
      where: {
        id: req.params.id,
        match: {
          status: 'ACCEPTED',
          OR: [{ userAId: req.user!.id }, { userBId: req.user!.id }]
        }
      },
      include: {
        match: true
      }
    });

    if (!conversation) {
      throw createError(404, 'Conversation not found');
    }

    const guardrailsEnabled = abuseGuardrailsEnabled();
    if (guardrailsEnabled) {
      const cooldown = await getJobSolicitationCooldown(req.user!.id);
      if (cooldown.blocked) {
        res.status(429).json({
          error: {
            code: 'MESSAGING_COOLDOWN_JOB_SOLICITATION',
            message: 'Messaging is temporarily restricted due to repeated job solicitation attempts.',
            details: { retryAfterSeconds: cooldown.retryAfterSeconds }
          }
        });
        return;
      }
    }

    if (guardrailsEnabled) {
      const priorCount = await prisma.message.count({ where: { conversationId: conversation.id } });
      const isFirstMessage = priorCount === 0;
      if (isFirstMessage) {
        const detection = detectJobSolicitation(body);
        if (detection.flagged) {
          await recordJobSolicitationSignal({
            userId: req.user!.id,
            score: detection.score,
            reasons: detection.reasons
          });
          logger.info('job_solicitation.flagged', {
            userId: req.user!.id,
            conversationId: conversation.id,
            score: detection.score,
            reasons: detection.reasons
          });
          const cooldown = await getJobSolicitationCooldown(req.user!.id);
          if (cooldown.blocked) {
            res.status(429).json({
              error: {
                code: 'MESSAGING_COOLDOWN_JOB_SOLICITATION',
                message: 'Messaging is temporarily restricted due to repeated job solicitation attempts.',
                details: { retryAfterSeconds: cooldown.retryAfterSeconds }
              }
            });
            return;
          }
          res.status(422).json({
            error: {
              code: 'MESSAGE_NEEDS_EDIT_JOB_SOLICITATION',
              message:
                'Verami isn\'t for recruiting or job referrals. Please rephrase to keep it dating-focused.',
              details: { reasons: ['JOB_SOLICITATION'] }
            }
          });
          return;
        }
      }
    }

    const otherUserId =
      conversation.match.userAId === req.user!.id
        ? conversation.match.userBId
        : conversation.match.userAId;

    const message = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          conversationId: conversation.id,
          senderId: req.user!.id,
          body
        }
      });

      await tx.notification.create({
        data: {
          userId: otherUserId,
          type: 'NEW_MESSAGE',
          payload: {
            conversationId: conversation.id,
            messageId: created.id
          }
        }
      });

      return created;
    });

    emitToUser(otherUserId, 'messages:new', {
      conversationId: conversation.id,
      message: {
        id: message.id,
        senderId: message.senderId,
        body: message.body,
        createdAt: message.createdAt.toISOString()
      }
    });

    res.status(201).json({
      message: {
        id: message.id,
        body: message.body,
        senderId: message.senderId,
        createdAt: message.createdAt
      }
    });
  } catch (error) {
    next(error);
  }
});

export default router;
