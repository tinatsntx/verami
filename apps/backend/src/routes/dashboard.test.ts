import { promises as fs } from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { describeDb } from '../testUtils/describeDb';
import { ensureDatabaseReady } from '../testUtils/ensureDatabaseReady';

const JWT_SECRET = 'test-jwt-secret';
process.env.JWT_SECRET = JWT_SECRET;

describeDb('dashboard hub routes', () => {
  const app = createApp();
  const userId = '30000000-0000-0000-0000-000000000001';
  const otherUserId = '30000000-0000-0000-0000-000000000002';
  const outsiderUserId = '30000000-0000-0000-0000-000000000003';
  const token = jwt.sign({ sub: userId }, JWT_SECRET);
  const outsiderToken = jwt.sign({ sub: outsiderUserId }, JWT_SECRET);
  let matchId = '';
  let warmIntroActionId = '';

  beforeAll(async () => {
    await ensureDatabaseReady();
    process.env.CHEMISTRY_MODE = 'on';

    await prisma.user.upsert({
      where: { id: userId },
      update: {},
      create: {
        id: userId,
        email: 'dashboard-user@example.com',
        planStatus: 'active_paid',
        intakeComplete: true,
        phoneVerified: true,
        phoneVerifiedAt: new Date(),
        selfieStatus: 'approved',
      },
    });

    await prisma.user.upsert({
      where: { id: otherUserId },
      update: {},
      create: {
        id: otherUserId,
        email: 'dashboard-other@example.com',
        planStatus: 'active_paid',
        phoneVerified: true,
        selfieStatus: 'approved',
      },
    });

    await prisma.user.upsert({
      where: { id: outsiderUserId },
      update: {},
      create: {
        id: outsiderUserId,
        email: 'dashboard-outsider@example.com',
      },
    });

    await prisma.profile.upsert({
      where: { userId },
      update: {
        displayName: 'Casey',
        photos: ['https://example.com/casey-1.jpg', 'https://example.com/casey-2.jpg'] as any,
      },
      create: {
        userId,
        displayName: 'Casey',
        birthdate: new Date('1995-01-01'),
        photos: ['https://example.com/casey-1.jpg', 'https://example.com/casey-2.jpg'] as any,
      },
    });

    await prisma.profile.upsert({
      where: { userId: otherUserId },
      update: {
        displayName: 'Ari',
        birthdate: new Date('1994-06-20'),
        bio: 'Intentional dater and kind communicator.',
      },
      create: {
        userId: otherUserId,
        displayName: 'Ari',
        birthdate: new Date('1994-06-20'),
        bio: 'Intentional dater and kind communicator.',
      },
    });

    await prisma.valuesMap.upsert({
      where: { userId: otherUserId },
      update: {
        map: {
          city: 'Austin',
          state: 'TX',
          relationship_intent: 'long_term',
          values: ['kindness', 'consistency'],
          interests: ['music', 'travel'],
        },
      },
      create: {
        userId: otherUserId,
        map: {
          city: 'Austin',
          state: 'TX',
          relationship_intent: 'long_term',
          values: ['kindness', 'consistency'],
          interests: ['music', 'travel'],
        },
      },
    });

    await prisma.valuesMap.upsert({
      where: { userId },
      update: {
        map: {
          city: 'Dallas',
          state: 'TX',
          relationship_intent: 'long_term',
          values: ['kindness', 'consistency'],
          interests: ['hiking'],
          age_min: 27,
          age_max: 36,
        },
      },
      create: {
        userId,
        map: {
          city: 'Dallas',
          state: 'TX',
          relationship_intent: 'long_term',
          values: ['kindness', 'consistency'],
          interests: ['hiking'],
          age_min: 27,
          age_max: 36,
        },
      },
    });

    await prisma.preferences.upsert({
      where: { userId },
      update: {
        ageMin: 27,
        ageMax: 36,
        maxDistanceKm: 35,
      },
      create: {
        userId,
        ageMin: 27,
        ageMax: 36,
        maxDistanceKm: 35,
      },
    });

    const match = await prisma.match.create({
      data: {
        a: userId,
        b: otherUserId,
        status: 'chat_open',
      },
    });
    matchId = match.id;
    await prisma.matchMessage.create({
      data: {
        matchId: match.id,
        senderId: otherUserId,
        body: 'Hey there!',
      },
    });
    await prisma.dateStake.create({
      data: {
        matchId: match.id,
        initiatorId: userId,
        counterpartId: otherUserId,
        amountCents: 500,
        currency: 'USD',
        status: 'authorized',
        graceWindowHours: 4,
        authorizedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    if (warmIntroActionId) {
      await prisma.adminAudit.deleteMany({
        where: { entityType: 'concierge_action', entityId: warmIntroActionId },
      });
      await prisma.conciergeAction.deleteMany({
        where: { id: warmIntroActionId },
      });
    }
    await prisma.feedback.deleteMany({
      where: {
        OR: [{ fromUser: userId }, { fromUser: otherUserId }],
      },
    });
    await prisma.datePlan.deleteMany({
      where: {
        matchId,
      },
    });
    await prisma.dateStake.deleteMany({
      where: {
        OR: [
          { initiatorId: userId },
          { initiatorId: otherUserId },
          { counterpartId: userId },
          { counterpartId: otherUserId },
        ],
      },
    });
    await prisma.matchMessage.deleteMany({
      where: {
        OR: [{ senderId: userId }, { senderId: otherUserId }],
      },
    });
    await prisma.match.deleteMany({
      where: {
        OR: [{ a: userId }, { b: userId }, { a: otherUserId }, { b: otherUserId }],
      },
    });
    await prisma.preferences.deleteMany({ where: { userId } });
    await prisma.valuesMap.deleteMany({ where: { userId: { in: [userId, otherUserId] } } });
    await prisma.profile.deleteMany({ where: { userId: { in: [userId, otherUserId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId, outsiderUserId] } } });
    await fs.rm(path.resolve(process.cwd(), 'uploads', 'profile-photos', userId), {
      recursive: true,
      force: true,
    });
  });

  it('returns dashboard summary payload', async () => {
    const response = await request(app)
      .get('/v1/me/dashboard')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.user?.id).toBe(userId);
    expect(response.body?.intake?.status).toBe('submitted');
    expect(response.body?.verification?.phoneVerified).toBe(true);
    expect(response.body?.relationshipProfile?.overallScore).toBeGreaterThan(0);
    expect(Array.isArray(response.body?.nextBestActions)).toBe(true);
    expect(response.body?.nextBestActions?.[0]?.key).toBe('reply_to_match');
    expect(response.body?.operatingMetrics?.personal?.userId).toBe(userId);
    expect(Array.isArray(response.body?.messages?.matches)).toBe(true);
    expect(response.body?.messages?.matches?.[0]?.dateStake?.status).toBe('authorized');
    expect(response.body?.messages?.matches?.[0]?.plan).toBeNull();
    expect(response.body?.messages?.matches?.[0]?.chatOpenedAt).not.toBeNull();
    expect(response.body?.messages?.matches?.[0]?.messageCount).toBe(1);
    expect(response.body?.messages?.matches?.[0]?.viewerMessageCount).toBe(0);
    expect(response.body?.messages?.matches?.[0]?.otherMemberMessageCount).toBe(1);
    expect(response.body?.messages?.matches?.[0]?.lastMessage?.isYou).toBe(false);
  });

  it('returns a safe match profile for an active match', async () => {
    const response = await request(app)
      .get(`/v1/me/matches/${matchId}/profile`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.profile?.matchId).toBe(matchId);
    expect(response.body?.profile?.displayName).toBe('Ari');
    expect(response.body?.profile?.city).toBe('Austin');
    expect(response.body?.profile?.state).toBe('TX');
    expect(response.body?.profile?.dateStake?.status).toBe('authorized');
    expect(response.body?.profile?.plan).toBeNull();
    expect(response.body?.profile?.snapshotSummary?.relationshipIntent).toBe('long_term');
  });

  it('returns warm intro guidance, persists member view state, and captures member responses without duplicating audits', async () => {
    const warmIntroAction = await prisma.conciergeAction.create({
      data: {
        targetType: 'match',
        targetId: matchId,
        actionType: 'warm_intro_packet',
        status: 'waiting_on_member',
        workflowStatus: 'ready',
        audience: 'both',
        summary: 'Warm intro ready for the active match.',
        body: 'Internal note for operators only.',
        reasonTagsJson: ['intro_ready', 'shared_fit'] as any,
        memberContentJson: {
          headline: 'This match already has enough signal to feel easy to start.',
          whyThisCouldWork: [
            'Both members want long-term dating and low-pressure first plans.',
            'Their values overlap on consistency and kindness.',
          ],
          conversationStarter: 'Ask what kind of first date feels easy this week.',
          goodNextStep: 'Keep the first move to one simple question and one public plan idea.',
          safetyNote: 'Keep any first plan public until details feel clear.',
        } as any,
        draftText: null,
        createdBy: 'ops-admin',
        updatedBy: 'ops-admin',
        assignedTo: 'ops-owner-1',
      },
    });
    warmIntroActionId = warmIntroAction.id;

    const summaryResponse = await request(app)
      .get('/v1/me/dashboard')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(summaryResponse.body?.messages?.matches?.[0]?.warmIntro).toEqual(
      expect.objectContaining({
        id: warmIntroActionId,
        status: 'ready',
        headline: 'This match already has enough signal to feel easy to start.',
        viewerState: expect.objectContaining({
          lifecycleStatus: 'intro_pending_view',
          responseIntent: null,
        }),
        resolution: expect.objectContaining({
          status: 'opener_sent_or_chat_started',
          openerSentOrChatStarted: true,
          mutualInterest: false,
        }),
      }),
    );

    const profileResponse = await request(app)
      .get(`/v1/me/matches/${matchId}/profile`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(profileResponse.body?.profile?.warmIntro).toEqual(
      expect.objectContaining({
        id: warmIntroActionId,
        audience: 'both',
        goodNextStep: 'Keep the first move to one simple question and one public plan idea.',
        viewerState: expect.objectContaining({
          lifecycleStatus: 'intro_pending_view',
        }),
        resolution: expect.objectContaining({
          status: 'opener_sent_or_chat_started',
          openerSentOrChatStarted: true,
        }),
      }),
    );

    const firstViewedResponse = await request(app)
      .post(`/v1/me/matches/${matchId}/warm-intro-viewed`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(firstViewedResponse.body?.warmIntro).toEqual(
      expect.objectContaining({
        id: warmIntroActionId,
        viewerState: expect.objectContaining({
          lifecycleStatus: 'intro_response_needed',
          responseIntent: null,
        }),
        resolution: expect.objectContaining({
          status: 'opener_sent_or_chat_started',
          openerSentOrChatStarted: true,
        }),
      }),
    );

    await request(app)
      .post(`/v1/me/matches/${matchId}/warm-intro-viewed`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const viewedAuditCount = await prisma.adminAudit.count({
      where: {
        entityType: 'match',
        entityId: matchId,
        action: 'concierge_intro.viewed',
        actor: `member:${userId}`,
      },
    });
    expect(viewedAuditCount).toBe(1);

    const firstResponse = await request(app)
      .post(`/v1/me/matches/${matchId}/warm-intro-response`)
      .set('Authorization', `Bearer ${token}`)
      .send({ intent: 'need_help' })
      .expect(200);

    expect(firstResponse.body?.warmIntro).toEqual(
      expect.objectContaining({
        id: warmIntroActionId,
        viewerState: expect.objectContaining({
          lifecycleStatus: 'intro_need_help',
          responseIntent: 'need_help',
        }),
        resolution: expect.objectContaining({
          status: 'opener_sent_or_chat_started',
          openerSentOrChatStarted: true,
          viewerAskedForHelp: true,
        }),
      }),
    );

    await request(app)
      .post(`/v1/me/matches/${matchId}/warm-intro-response`)
      .set('Authorization', `Bearer ${token}`)
      .send({ intent: 'need_help' })
      .expect(200);

    const updatedWarmIntroAction = await prisma.conciergeAction.findUnique({
      where: { id: warmIntroActionId },
      select: {
        status: true,
        memberStateJson: true,
      },
    });

    expect(updatedWarmIntroAction?.status).toBe('needs_action');
    expect(updatedWarmIntroAction?.memberStateJson).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          memberId: userId,
          memberSide: 'member_a',
          responseIntent: 'need_help',
        }),
      ]),
    );

    const respondedAuditCount = await prisma.adminAudit.count({
      where: {
        entityType: 'concierge_action',
        entityId: warmIntroActionId,
        action: 'concierge_intro.responded',
        actor: `member:${userId}`,
      },
    });
    expect(respondedAuditCount).toBe(1);
  });

  it('creates and returns a confirmed plan for the member match loop', async () => {
    const startsAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const response = await request(app)
      .post(`/v1/me/matches/${matchId}/plan`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        activity: 'Coffee',
        venue: 'Bishop Arts',
        startsAt,
      })
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.plan?.status).toBe('confirmed');
    expect(response.body?.plan?.activity).toBe('Coffee');
    expect(response.body?.plan?.venue).toBe('Bishop Arts');
    expect(response.body?.plan?.currentUserFeedback).toBeNull();
  });

  it('records a post-plan follow-through check-in after the scheduled time passes', async () => {
    const existingPlan = await prisma.datePlan.findFirst({
      where: { matchId },
      orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    expect(existingPlan?.id).toBeTruthy();

    await prisma.datePlan.update({
      where: { id: existingPlan!.id },
      data: {
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000),
      },
    });

    const response = await request(app)
      .post(`/v1/me/matches/${matchId}/plan-feedback`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        followUpInterest: 'yes',
        connection: 4,
        logistics: 4,
        feltSafe: 5,
        notes: 'Clear follow-through and easy conversation.',
      })
      .expect(200);

    expect(response.body?.ok).toBe(true);
    expect(response.body?.plan?.currentUserFeedback?.followUpInterest).toBe('yes');
    expect(response.body?.plan?.currentUserFeedback?.connection).toBe(4);
    expect(response.body?.plan?.currentUserFeedback?.logistics).toBe(4);
    expect(response.body?.plan?.currentUserFeedback?.feltSafe).toBe(5);
    expect(response.body?.plan?.currentUserFeedback?.notes).toBe(
      'Clear follow-through and easy conversation.',
    );
    expect(response.body?.plan?.isPast).toBe(true);
  });

  it('blocks match profile access for users outside the match', async () => {
    await request(app)
      .get(`/v1/me/matches/${matchId}/profile`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .expect(403);
  });

  it('falls back when date stakes table is unavailable', async () => {
    const p2021Error = Object.assign(new Error('missing date stakes table'), {
      code: 'P2021',
      meta: { table: 'public.date_stakes' },
    });
    const countSpy = vi.spyOn(prisma.dateStake, 'count');
    countSpy.mockRejectedValueOnce(p2021Error as never);
    countSpy.mockRejectedValueOnce(p2021Error as never);

    const response = await request(app)
      .get('/v1/me/dashboard')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body?.dateStakes?.pendingCount).toBe(0);
    expect(response.body?.dateStakes?.activeCount).toBe(0);
    countSpy.mockRestore();
  });

  it('updates and returns quick-edit profile fields', async () => {
    const patchResponse = await request(app)
      .patch('/v1/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        displayName: 'Casey Updated',
        city: 'Austin',
        pronouns: 'they/them',
      })
      .expect(200);

    expect(patchResponse.body?.ok).toBe(true);
    expect(patchResponse.body?.profile?.displayName).toBe('Casey Updated');
    expect(patchResponse.body?.profile?.city).toBe('Austin');
    expect(patchResponse.body?.profile?.pronouns).toBe('they/them');

    const profileResponse = await request(app)
      .get('/v1/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(profileResponse.body?.profile?.displayName).toBe('Casey Updated');
    expect(profileResponse.body?.profile?.city).toBe('Austin');
    expect(profileResponse.body?.profile?.pronouns).toBe('they/them');
  });

  it('supports photo add/remove and enforces free-tier cap', async () => {
    await prisma.user.update({
      where: { id: userId },
      data: {
        planStatus: 'inactive',
        membershipActiveUntil: null,
        membershipSource: null,
      },
    });
    await prisma.profile.update({
      where: { userId },
      data: { photos: [] as any },
    });

    for (let index = 1; index <= 3; index += 1) {
      await request(app)
        .post('/v1/me/profile/photos')
        .set('Authorization', `Bearer ${token}`)
        .send({ url: `https://images.example.com/photo-${index}.jpg` })
        .expect(200);
    }

    const overCapResponse = await request(app)
      .post('/v1/me/profile/photos')
      .set('Authorization', `Bearer ${token}`)
      .send({ url: 'https://images.example.com/photo-4.jpg' })
      .expect(403);

    expect(overCapResponse.body?.error?.code).toBe('PHOTO_LIMIT_REACHED');

    const shown = await request(app).get('/v1/me/profile/photos').set('Authorization', `Bearer ${token}`).expect(200);
    const removeResponse = await request(app)
      .delete('/v1/me/profile/photos/0').send({ photoId: shown.body.photoIds[0] })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(removeResponse.body?.photos?.length).toBe(2);

    await prisma.user.update({
      where: { id: userId },
      data: {
        planStatus: 'active_paid',
      },
    });
  });

  it('returns browser-renderable profile photo URLs for stored keys', async () => {
    const fixturePath = path.resolve(
      process.cwd(),
      'uploads',
      'profile-photos',
      userId,
      'fixture.jpg',
    );
    await fs.mkdir(path.dirname(fixturePath), { recursive: true });
    await fs.writeFile(fixturePath, Buffer.from('fixture-bytes'));

    await prisma.profile.update({
      where: { userId },
      data: {
        photos: [`profile-photos/${userId}/fixture.jpg`] as any,
      },
    });

    const response = await request(app)
      .get('/v1/me/profile')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const firstPhoto = response.body?.profile?.photos?.[0] as string | undefined;
    expect(typeof firstPhoto).toBe('string');
    expect(firstPhoto).toContain('/uploads/profile-photos/');
    expect(firstPhoto?.startsWith('profile-photos/')).toBe(false);
  });

  it('blocks legacy dashboard chemistry upload and tag routes', async () => {
    await request(app)
      .post('/v1/me/chemistry/photos/upload')
      .set('Authorization', `Bearer ${token}`)
      .expect(410);

    await request(app)
      .post('/v1/me/chemistry/process')
      .set('Authorization', `Bearer ${token}`)
      .expect(410);

    await request(app)
      .patch('/v1/me/chemistry/tags')
      .set('Authorization', `Bearer ${token}`)
      .send({ tags: ['hiking'] })
      .expect(410);

    await request(app)
      .delete('/v1/me/chemistry/photos/00000000-0000-4000-8000-000000000000')
      .set('Authorization', `Bearer ${token}`)
      .expect(410);
  });

  it('returns chemistry mobile session links with deep-link override in web fallback URL', async () => {
    process.env.CHEMISTRY_MOBILE_DEEP_LINK = 'veramiapp://chemistry-scan';
    process.env.CHEMISTRY_MOBILE_WEB_LINK = 'https://intake.verami.app/mobile/chemistry-scan';

    const chemistryState = await request(app)
      .get('/v1/me/chemistry')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const selectedPhotoIds =
      chemistryState.body?.chemistry?.availablePhotos?.map((photo: { id: string }) => photo.id) ??
      [];

    const response = await request(app)
      .post('/v1/me/chemistry/mobile-session')
      .set('Authorization', `Bearer ${token}`)
      .send({
        selectedPhotoIds,
        modules: {
          visualAttraction: true,
          styleTrendFit: true,
          premiumPolishCues: true,
          bodyPresentation: false,
        },
      })
      .expect(201);

    expect(response.body?.ok).toBe(true);
    expect(typeof response.body?.mobileDeepLink).toBe('string');
    expect(typeof response.body?.mobileWebLink).toBe('string');
    expect(response.body.mobileDeepLink).toContain('veramiapp://chemistry-scan');
    expect(response.body.mobileWebLink).toContain('token=');
    expect(response.body.mobileWebLink).toContain('open=');
    expect(response.body.mobileWebLink).toContain('api=');
    expect(response.body?.consent?.version).toBe('v2');
    expect(response.body?.consent?.selectedPhotoIds).toEqual(selectedPhotoIds);
  });

  it('requires extra consent before enabling body presentation chemistry', async () => {
    const chemistryState = await request(app)
      .get('/v1/me/chemistry')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const selectedPhotoIds =
      chemistryState.body?.chemistry?.availablePhotos?.map((photo: { id: string }) => photo.id) ??
      [];

    const response = await request(app)
      .post('/v1/me/chemistry/mobile-session')
      .set('Authorization', `Bearer ${token}`)
      .send({
        selectedPhotoIds,
        modules: {
          visualAttraction: true,
          styleTrendFit: true,
          premiumPolishCues: true,
          bodyPresentation: true,
        },
      })
      .expect(400);

    expect(response.body?.error?.details?.fields?.bodyPresentationConfirmed?.[0]).toContain(
      'requires separate consent',
    );
  });

  it('includes chemistry v2 consent in dashboard state and clears it on delete', async () => {
    const chemistryState = await request(app)
      .get('/v1/me/chemistry')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const selectedPhotoIds =
      chemistryState.body?.chemistry?.availablePhotos?.map((photo: { id: string }) => photo.id) ??
      [];

    await request(app)
      .post('/v1/me/chemistry/mobile-session')
      .set('Authorization', `Bearer ${token}`)
      .send({
        selectedPhotoIds,
        modules: {
          visualAttraction: true,
          styleTrendFit: true,
          premiumPolishCues: true,
          bodyPresentation: false,
        },
      })
      .expect(201);

    const withConsent = await request(app)
      .get('/v1/me/chemistry')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(withConsent.body?.chemistry?.selectedPhotoIds).toEqual(selectedPhotoIds);
    expect(withConsent.body?.chemistry?.modules?.visualAttraction).toBe(true);
    expect(withConsent.body?.chemistry?.consentVersion).toBe('v2');

    await request(app)
      .delete('/v1/me/chemistry')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const resetState = await request(app)
      .get('/v1/me/chemistry')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(resetState.body?.chemistry?.consentVersion).toBeNull();
    expect(resetState.body?.chemistry?.selectedPhotoIds).toEqual(selectedPhotoIds);
  });
});
