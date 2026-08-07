import { expect, test } from '@playwright/test';

import { mockAuthenticatedUser } from './helpers/auth';
import { CORS_HEADERS, apiPath, fulfillPreflight } from './helpers/route';

test('redirects unauthenticated admin and ops routes to login', async ({ page }) => {
  await page.route('**/api/auth/session**', (route) => {
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  });
  await page.route(apiPath('/me(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    route.fulfill({
      status: 401,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: { code: 'UNAUTHORIZED' } }),
    });
  });

  await page.goto('/admin');
  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fadmin$/);
  await expect(page.getByRole('heading', { name: 'Admin Console' })).toHaveCount(0);

  await page.goto('/admin/ops');
  await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fadmin%2Fops$/);
  await expect(page.getByRole('heading', { name: 'Pilot support dashboard' })).toHaveCount(0);
});

test.describe('Admin ops health', () => {
  test('renders the read-only pilot health and trust registry surfaces', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.stack ?? error.message));

    await mockAuthenticatedUser(page, {
      userId: 'admin-user-1',
      email: 'admin@example.com',
      backendToken: 'admin-backend-token',
      seedLaunchGate: true,
    });

    await page.route(apiPath('/me(?:\\?.*)?'), (route) => {
      if (fulfillPreflight(route)) return;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          user: {
            id: 'admin-user-1',
            email: 'admin@example.com',
            emailVerifiedAt: new Date().toISOString(),
            phone: null,
            phoneVerifiedAt: null,
            state: 'ACTIVE',
            role: 'ADMIN',
            intakeComplete: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          profile: null,
          intake: {
            id: 'intake-1',
            status: 'SUBMITTED',
            updatedAt: new Date().toISOString(),
          },
          features: {
            canAccessIntake: true,
            canUseMessaging: true,
            canSeeDiscovery: true,
            profileStatus: 'ACTIVE',
          },
          nextStep: 'READY_TO_USE',
        }),
      });
    });

    await page.route('**/api/admin/stakes/active', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      });
    });
    await page.route('**/api/admin/memberships/past-due', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      });
    });
    await page.route('**/api/admin/identity?state=*', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      });
    });
    await page.route('**/api/admin/match-ops/metrics?limit=7', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          metrics: {
            latest: null,
            trend: [],
            derivedRates: {
              chatOpenRatePer100VerifiedActiveUsers: null,
              firstMessageRate: null,
              successfulDateRate: null,
              noShowRate: null,
            },
            alerts: [],
          },
        }),
      });
    });
    await page.route('**/api/admin/experiments/match-ranking/rollout', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          key: 'match_ranker_v1',
          featureFlags: {
            experimentsEnabled: true,
            rcfaEnabled: true,
            rcfaMatchRankingEnabled: true,
            rcfaExplanationsEnabled: true,
          },
          canonicalBackend: {
            service: 'apps/backend',
            legacyService: 'packages/api',
          },
          experiment: null,
          assignments: [],
          exposures: [],
          outcomes: [],
        }),
      });
    });
    await page.route('**/api/admin/experiments/journey/readout', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          item: {
            generatedAt: '2026-03-16T12:00:00.000Z',
            featureEnabled: true,
            totals: { experiments: 5, active: 4, assignments: 28, exposures: 19, outcomes: 8 },
            items: [
              {
                key: 'warm_intro_guidance_v1',
                active: true,
                memberVisible: true,
                assignmentUnit: 'user',
                exposureEvent: 'intro_guidance.exposed',
                exposureSurfaces: ['dashboard_matches_warm_intro'],
                outcomeTypes: ['intro_guidance.chat_started'],
                experiment: {
                  id: 'exp-warm-1',
                  key: 'warm_intro_guidance_v1',
                  active: true,
                  startAt: '2026-03-16T00:00:00.000Z',
                  endAt: null,
                  variants: ['control', 'affirming_bridge'],
                },
                variants: [
                  {
                    variant: 'affirming_bridge',
                    copyFamily: 'affirming',
                    assignments: 5,
                    exposures: 4,
                    outcomes: [{ type: 'intro_guidance.chat_started', count: 2 }],
                  },
                ],
                latestExposure: {
                  variant: 'affirming_bridge',
                  surface: 'dashboard_matches_warm_intro',
                  createdAt: '2026-03-16T11:45:00.000Z',
                },
                latestOutcome: {
                  variant: 'affirming_bridge',
                  type: 'intro_guidance.chat_started',
                  createdAt: '2026-03-16T11:50:00.000Z',
                },
                totals: { assignments: 5, exposures: 4, outcomes: 2 },
              },
              {
                key: 'concierge_queue_strategy_v1',
                active: true,
                memberVisible: false,
                assignmentUnit: 'user',
                exposureEvent: 'concierge_queue_strategy.exposed',
                exposureSurfaces: ['admin_concierge_workspace'],
                outcomeTypes: ['concierge_queue_strategy.action_saved'],
                experiment: {
                  id: 'exp-queue-1',
                  key: 'concierge_queue_strategy_v1',
                  active: true,
                  startAt: '2026-03-16T00:00:00.000Z',
                  endAt: null,
                  variants: ['control', 'follow_through_priority'],
                },
                variants: [
                  {
                    variant: 'follow_through_priority',
                    copyFamily: 'follow_through',
                    assignments: 3,
                    exposures: 3,
                    outcomes: [{ type: 'concierge_queue_strategy.action_saved', count: 1 }],
                  },
                ],
                latestExposure: {
                  variant: 'follow_through_priority',
                  surface: 'admin_concierge_workspace',
                  createdAt: '2026-03-16T11:40:00.000Z',
                },
                latestOutcome: {
                  variant: 'follow_through_priority',
                  type: 'concierge_queue_strategy.action_saved',
                  createdAt: '2026-03-16T11:55:00.000Z',
                },
                totals: { assignments: 3, exposures: 3, outcomes: 1 },
              },
            ],
          },
        }),
      });
    });
    await page.route('**/api/admin/experiments/chemistry-rerank/evaluation', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          item: {
            key: 'chemistry_rerank_v1',
            featureEnabled: true,
            experiment: {
              id: 'exp-chem-1',
              key: 'chemistry_rerank_v1',
              active: true,
              startAt: '2026-03-16T00:00:00.000Z',
              endAt: null,
              variants: ['control', 'assist'],
            },
            tuning: {
              topWindowSize: 6,
              scoreDeltaWindow: 0.12,
              staleAfterDays: 30,
              minConfidenceForRerank: 0.55,
              highConfidenceThreshold: 0.78,
              smallBoostScoreThreshold: 0.62,
              mediumBoostScoreThreshold: 0.82,
              smallBoost: 0.04,
              mediumBoost: 0.08,
            },
            slateSummary: {
              totalSlates: 5,
              totalCandidates: 18,
              summarizedCandidates: 14,
              missingCandidateSummaries: 4,
              eligible: 6,
              applied: 2,
              suppressed: 4,
              inactive: 8,
              applicationRateWithinEligible: 33.33,
              states: [
                { key: 'inactive', count: 8, percentage: 57.14 },
                { key: 'eligible', count: 4, percentage: 28.57 },
                { key: 'applied', count: 2, percentage: 14.29 },
              ],
              reasons: [
                { key: 'feature_disabled', count: 0, percentage: 0 },
                { key: 'control', count: 2, percentage: 14.29 },
                { key: 'not_available', count: 8, percentage: 57.14 },
                { key: 'low_signal', count: 1, percentage: 7.14 },
                { key: 'outside_window', count: 1, percentage: 7.14 },
                { key: 'applied', count: 2, percentage: 14.29 },
              ],
              confidenceBuckets: [
                { key: 'medium', count: 3, percentage: 21.43 },
                { key: 'high', count: 2, percentage: 14.29 },
                { key: 'not_surfaced', count: 9, percentage: 64.29 },
              ],
              boostBands: [
                { key: 'none', count: 12, percentage: 85.71 },
                { key: 'small', count: 1, percentage: 7.14 },
                { key: 'medium', count: 1, percentage: 7.14 },
              ],
            },
            variants: [
              {
                variant: 'control',
                assignments: 11,
                exposures: 7,
                outcomes: [
                  { type: 'chemistry_rerank.applied', count: 0 },
                  { type: 'chemistry_rerank.match_opened', count: 2 },
                  { type: 'chemistry_rerank.chat_started', count: 1 },
                  { type: 'chemistry_rerank.plan_ready', count: 0 },
                  { type: 'chemistry_rerank.plan_confirmed', count: 0 },
                  { type: 'chemistry_rerank.follow_through_positive', count: 0 },
                ],
              },
              {
                variant: 'assist',
                assignments: 10,
                exposures: 8,
                outcomes: [
                  { type: 'chemistry_rerank.applied', count: 2 },
                  { type: 'chemistry_rerank.match_opened', count: 4 },
                  { type: 'chemistry_rerank.chat_started', count: 3 },
                  { type: 'chemistry_rerank.plan_ready', count: 2 },
                  { type: 'chemistry_rerank.plan_confirmed', count: 1 },
                  { type: 'chemistry_rerank.follow_through_positive', count: 1 },
                ],
              },
            ],
          },
        }),
      });
    });
    await page.route('**/api/admin/release/evidence', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          item: {
            generatedAt: new Date().toISOString(),
            latestSignoff: {
              schemaVersion: 'phase_2_10',
              reviewer: 'codex',
              environmentLabel: 'staging',
              environmentTag: 'staging-live',
              commitSha: 'abc1234',
              apiUrl: 'https://api.verami.app',
              webUrl: 'https://verami.app',
              migrationVersion: '20260416_phase_2_9',
              attestation: {
                operatorName: 'ops-admin',
                operatorRole: 'Launch operator',
                approverName: 'launch-reviewer',
                approverRole: 'Approver',
                commitSha: 'abc1234',
                apiUrlUsed: 'https://api.verami.app',
                webUrlUsed: 'https://verami.app',
                startedAt: new Date().toISOString(),
                endedAt: new Date().toISOString(),
                correctUrlsConfirmed: true,
                correctLaunchModeConfirmed: true,
                goNoGoCriteriaAcknowledged: true,
                expectedLaunchMode: 'invite_only_small_cohort',
                observedLaunchMode: 'invite_only_small_cohort',
                notes: 'Manual checks completed.',
                evidenceLinks: ['https://example.com/signoff'],
              },
              workerHealth: {
                status: 'green',
                notes: null,
                lastHeartbeatAt: new Date().toISOString(),
                lastProcessedJobAt: new Date().toISOString(),
                backlogCount: 0,
                failedCount: 0,
              },
              cronHealth: { status: 'green', notes: null, staleTaskCount: 0, taskCount: 1 },
              protectedHealth: {
                readinessStatus: 'green',
                readinessRecommendation: 'pilot_go',
                readinessReasons: [],
                worker: {
                  status: 'green',
                  notes: null,
                  summary: 'Background worker is publishing evidence and privacy jobs on time.',
                  lastHeartbeatAt: new Date().toISOString(),
                  lastProcessedJobAt: new Date().toISOString(),
                  backlogCount: 0,
                  failedCount: 0,
                  oldestBacklogAgeMinutes: null,
                },
                cron: {
                  status: 'green',
                  notes: null,
                  summary: 'Cron tasks are current.',
                  tasks: [],
                },
              },
              commands: [{ name: 'npm run lint', status: 'passed', output: 'ok', required: true }],
              manualChecks: {
                memberLoginLaunchGate: { status: 'passed', notes: null, evidenceLinks: [] },
                inviteWaitlistPath: { status: 'passed', notes: null, evidenceLinks: [] },
                verificationStatusSurface: { status: 'passed', notes: null, evidenceLinks: [] },
                privacyExport: { status: 'passed', notes: null, evidenceLinks: [] },
                privacyDeletion: { status: 'passed', notes: null, evidenceLinks: [] },
                reportToModerationCase: { status: 'passed', notes: null, evidenceLinks: [] },
                adminOpsVisibility: { status: 'passed', notes: null, evidenceLinks: [] },
                workerCronHealthVisibility: { status: 'passed', notes: null, evidenceLinks: [] },
                launchModeAuditTrail: { status: 'passed', notes: null, evidenceLinks: [] },
              },
              requiredDrills: {
                totalRequired: 6,
                completed: 1,
                failed: 0,
                missing: [],
                stale: [],
                items: [],
              },
              preflight: {
                executedAt: new Date().toISOString(),
                environmentTag: 'staging-live',
                expectedLaunchMode: 'invite_only_small_cohort',
                safeLiveTestingConfirmed: true,
                safeDatabaseConfirmed: true,
                requiredEnvironment: ['VERAMI_API_URL'],
                warnings: [],
                toolchain: {
                  requiredNode: '20.19.0',
                  requiredNpm: '10.x',
                  actualNode: '20.19.0',
                  actualNpm: '10.8.0',
                },
              },
              recommendation: 'pilot_go',
              summary: 'All automated checks passed.',
              liveEvidence: {
                attestationSource: 'backend_capture',
                attestationRecordedAt: new Date().toISOString(),
                healthCaptureRecordedAt: new Date().toISOString(),
                healthCaptureFreshUntil: new Date(Date.now() + 20 * 60 * 1000).toISOString(),
                healthCaptureActor: 'admin-user-1',
                healthCaptureEnvironmentTag: 'staging-live',
                drillSource: 'backend_capture',
                requiredDrillMaxAgeHours: 168,
                bundleJsonPath: 'docs/release-signoff/2026-04-16-phase-2-9.json',
              },
              managedRunner: {
                runnerType: 'managed',
                environmentName: 'pilot-live-signoff',
                workflowName: 'Release Go/No-Go',
                workflowRunId: '90210',
                workflowRunAttempt: '1',
                workflowRunUrl: 'https://github.com/example/verami/actions/runs/90210',
              },
              releaseMetadata: {
                releaseSha: 'abc1234',
                environmentLabel: 'staging',
                expectedLaunchMode: 'invite_only_small_cohort',
                workflowRunId: '90210',
                workflowRunUrl: 'https://github.com/example/verami/actions/runs/90210',
                operatorName: 'ops-admin',
                approverName: 'launch-reviewer',
                recordedAt: new Date().toISOString(),
                dryRun: true,
                source: 'managed_runner',
              },
              authoritativeOutcome: 'awaiting_operator_dispatch',
              recordedAt: new Date().toISOString(),
            },
            latestAttestation: null,
            latestHealthCapture: {
              schemaVersion: 'phase_2_10_health_capture',
              environmentLabel: 'staging',
              environmentTag: 'staging-live',
              regionKey: 'dfw',
              capturedAt: new Date().toISOString(),
              freshnessWindowMinutes: 20,
              backendHealth: {
                ok: true,
                service: 'duet-backend',
                readiness: true,
                commitSha: 'abc1234',
                checkedAt: new Date().toISOString(),
              },
              protectedHealth: {
                readinessStatus: 'green',
                readinessRecommendation: 'pilot_go',
                readinessReasons: [],
                worker: {
                  status: 'green',
                  notes: null,
                  summary: 'Background worker is publishing evidence and privacy jobs on time.',
                  lastHeartbeatAt: new Date().toISOString(),
                  lastProcessedJobAt: new Date().toISOString(),
                  backlogCount: 0,
                  failedCount: 0,
                  oldestBacklogAgeMinutes: null,
                },
                cron: {
                  status: 'green',
                  notes: null,
                  summary: 'Cron tasks are current.',
                  tasks: [],
                },
              },
              pilotReadiness: {
                status: 'green',
                recommendation: 'pilot_go',
                reasons: [],
                effectiveMode: 'invite_only_small_cohort',
                effectiveLabel: 'Invite only · small cohort',
                workerStatus: 'healthy',
                cronStatus: 'healthy',
                workerBacklogCount: 0,
                cronTaskCount: 1,
                moderationOpenCases: 2,
                reportsEscalated24h: 1,
                privacyBacklogCount: 2,
                watchWindow: 'day_0',
                freezeRecommended: false,
              },
              notes: null,
              releaseMetadata: {
                releaseSha: 'abc1234',
                environmentLabel: 'staging',
                expectedLaunchMode: 'invite_only_small_cohort',
                workflowRunId: '90210',
                workflowRunUrl: 'https://github.com/example/verami/actions/runs/90210',
                operatorName: 'ops-admin',
                approverName: 'launch-reviewer',
                recordedAt: new Date().toISOString(),
                dryRun: true,
                source: 'managed_runner',
              },
            },
            drillSummary: {
              totalRequired: 6,
              completed: 1,
              failed: 0,
              missing: [],
              stale: [],
              items: [
                {
                  drillKey: 'report_spike',
                  status: 'completed',
                  environmentLabel: 'staging',
                  environmentTag: 'staging-live',
                  commitSha: 'abc1234',
                  operatorName: 'ops-admin',
                  reviewerName: 'launch-reviewer',
                  startedAt: new Date().toISOString(),
                  completedAt: new Date().toISOString(),
                  triggerMethod: 'seeded spike',
                  observedState: 'Queue depth increased',
                  actionTaken: 'triaged queue',
                  recoveryConfirmed: 'queue normalized',
                  evidenceLinks: ['https://example.com/drill/report-spike'],
                  followUpNotes: null,
                  recordedAt: new Date().toISOString(),
                },
              ],
            },
            latestActivation: null,
            latestFreeze: null,
            launchPosture: {
              status: 'awaiting_operator_dispatch',
              reason: 'Managed dry-run is complete and waiting for protected live dispatch.',
              commitSha: 'abc1234',
              environmentLabel: 'staging',
              environmentTag: 'staging-live',
              expectedLaunchMode: 'invite_only_small_cohort',
              latestRecordedAt: new Date().toISOString(),
              eligibleForActivation: false,
              authoritativeOutcome: 'awaiting_operator_dispatch',
              dryRun: true,
              source: 'managed_runner',
              workflowRunUrl: 'https://github.com/example/verami/actions/runs/90210',
            },
            activationGate: {
              allowed: false,
              blockers: ['Latest signoff is awaiting operator dispatch.'],
              staleAfterHours: 24,
              healthFreshnessMinutes: 20,
              requiredDrillMaxAgeHours: 168,
              latestSignoff: null,
              latestHealthCapture: null,
              drillSummary: {
                totalRequired: 6,
                completed: 1,
                failed: 0,
                missing: [],
                stale: [],
                items: [],
              },
            },
            decisionSummaryMarkdown:
              '# Release Decision Summary\n\n- Authoritative outcome: awaiting_operator_dispatch\n',
            blockerLedger: ['Latest signoff is awaiting operator dispatch.'],
          },
        }),
      });
    });
    let conciergeActionMode: 'none' | 'created' | 'updated' = 'none';
    let savedWarmIntroAction: Record<string, unknown> | null = null;
    let savedGuidedNudgeAction: Record<string, unknown> | null = null;

    const buildWarmIntroAction = (
      payload: Record<string, any>,
      existing?: Record<string, unknown> | null,
    ) => {
      const now =
        payload.workflowStatus === 'ready'
          ? '2026-03-16T12:10:00.000Z'
          : '2026-03-16T12:00:00.000Z';
      const memberStates = savedGuidedNudgeAction
        ? [
            {
              memberId: 'member-2',
              memberName: 'Jordan',
              memberSide: 'member_b',
              lifecycleStatus: 'intro_need_help',
              responseIntent: 'need_help',
              viewedAt: '2026-03-16T12:12:00.000Z',
              respondedAt: '2026-03-16T12:18:00.000Z',
            },
          ]
        : [];
      return {
        id: existing?.id ?? 'warm-intro-1',
        targetType: 'match',
        targetId: 'match-1',
        actionType: 'warm_intro_packet',
        status: payload.status ?? 'needs_action',
        workflowStatus: payload.workflowStatus ?? 'draft',
        audience: payload.audience ?? 'both',
        summary: payload.summary ?? 'Warm intro packet ready for both members.',
        body: payload.body ?? 'Operator-only note about shared fit.',
        reasonTags: payload.reasonTags ?? ['intro_ready', 'shared_fit'],
        draftProvenance: payload.draftProvenance ?? null,
        memberStates,
        memberContent: payload.memberContent ?? {
          headline: 'This match already has enough signal to feel easy to start.',
          whyThisCouldWork: [
            'Both members want low-pressure first plans.',
            'Their stated values overlap on consistency and kindness.',
          ],
          conversationStarter: 'Ask what a simple first date looks like for them this week.',
          goodNextStep: 'Keep the first move to one easy question and one public plan idea.',
          safetyNote: 'Keep the first plan public until details feel settled.',
        },
        draftText: null,
        createdBy: 'admin-user-1',
        updatedBy: 'admin-user-1',
        assignedTo: payload.assignedTo ?? 'admin-user-1',
        createdAt: existing?.createdAt ?? '2026-03-16T12:00:00.000Z',
        updatedAt: now,
        resolvedAt:
          payload.workflowStatus === 'archived' || payload.workflowStatus === 'superseded'
            ? now
            : null,
        closedAt: null,
        warmIntro: {
          matchId: 'match-1',
          status: payload.workflowStatus ?? 'draft',
          audience: payload.audience ?? 'both',
          headline:
            payload.memberContent?.headline ??
            'This match already has enough signal to feel easy to start.',
          whyThisCouldWork: payload.memberContent?.whyThisCouldWork ?? [
            'Both members want low-pressure first plans.',
            'Their stated values overlap on consistency and kindness.',
          ],
          conversationStarter:
            payload.memberContent?.conversationStarter ??
            'Ask what a simple first date looks like for them this week.',
          goodNextStep:
            payload.memberContent?.goodNextStep ??
            'Keep the first move to one easy question and one public plan idea.',
          safetyNote:
            payload.memberContent?.safetyNote ??
            'Keep the first plan public until details feel settled.',
          internalNote: payload.body ?? 'Operator-only note about shared fit.',
          createdBy: 'admin-user-1',
          updatedBy: 'admin-user-1',
          createdAt: existing?.createdAt ?? '2026-03-16T12:00:00.000Z',
          updatedAt: now,
          memberStates,
        },
        guidedNudge: null,
      };
    };

    const buildGuidedNudgeAction = (
      payload: Record<string, any>,
      existing?: Record<string, unknown> | null,
    ) => {
      const now =
        payload.workflowStatus === 'sent_via_existing_channel'
          ? '2026-03-16T12:20:00.000Z'
          : '2026-03-16T12:15:00.000Z';
      return {
        id: existing?.id ?? 'guided-nudge-1',
        targetType: 'match',
        targetId: 'match-1',
        actionType: 'guided_nudge',
        status: payload.status ?? 'needs_action',
        workflowStatus: payload.workflowStatus ?? 'drafted',
        audience: null,
        summary: payload.summary ?? 'Drafted a guided nudge for the quieter side.',
        body: payload.body ?? 'Only use if the thread stays one-sided through tomorrow.',
        reasonTags: payload.reasonTags ?? ['needs_warm_nudge'],
        draftProvenance: payload.draftProvenance ?? existing?.draftProvenance ?? null,
        memberContent: null,
        draftText:
          payload.draftText ??
          'Hi Avery and Jordan — this looks close to a real plan. If you’re both still interested, narrow it to one public option, one time window, and one place. Right now the working plan is Coffee at Oak Cliff around 3/17/2026, 1:00:00 PM.',
        createdBy: 'admin-user-1',
        updatedBy: 'admin-user-1',
        assignedTo: payload.assignedTo ?? 'admin-user-1',
        createdAt: existing?.createdAt ?? '2026-03-16T12:15:00.000Z',
        updatedAt: now,
        resolvedAt: payload.workflowStatus === 'dismissed' ? now : null,
        closedAt: null,
        warmIntro: null,
        guidedNudge: {
          matchId: 'match-1',
          status: payload.workflowStatus ?? 'drafted',
          summary: payload.summary ?? 'Drafted a guided nudge for the quieter side.',
          draftText:
            payload.draftText ??
            'Hi Avery and Jordan — this looks close to a real plan. If you’re both still interested, narrow it to one public option, one time window, and one place. Right now the working plan is Coffee at Oak Cliff around 3/17/2026, 1:00:00 PM.',
          internalNote: payload.body ?? 'Only use if the thread stays one-sided through tomorrow.',
          createdBy: 'admin-user-1',
          updatedBy: 'admin-user-1',
          createdAt: existing?.createdAt ?? '2026-03-16T12:15:00.000Z',
          updatedAt: now,
        },
      };
    };

    const buildWarmIntroLoop = () => {
      const warmIntroAction = savedWarmIntroAction as Record<string, any> | null;
      if (!warmIntroAction) {
        return null;
      }

      const helpRequested = Boolean(savedGuidedNudgeAction);
      return {
        packetId: String(warmIntroAction.id),
        status: helpRequested ? 'intro_help_requested' : 'intro_pending_response',
        label: helpRequested ? 'Concierge help requested' : 'Pending response',
        summary: helpRequested
          ? 'A member explicitly asked concierge for help opening this match, so the next real action is an assistive draft or operator follow-up.'
          : 'The intro was viewed, but no explicit next-step response is on file yet.',
        createdAt: String(warmIntroAction.createdAt),
        surfacedAt: String(warmIntroAction.updatedAt),
        latestResponseAt: helpRequested ? '2026-03-16T12:18:00.000Z' : null,
        memberStates: helpRequested
          ? [
              {
                memberId: 'member-2',
                memberName: 'Jordan',
                memberSide: 'member_b',
                lifecycleStatus: 'intro_need_help',
                responseIntent: 'need_help',
                viewedAt: '2026-03-16T12:12:00.000Z',
                respondedAt: '2026-03-16T12:18:00.000Z',
              },
            ]
          : [
              {
                memberId: 'member-2',
                memberName: 'Jordan',
                memberSide: 'member_b',
                lifecycleStatus: 'intro_response_needed',
                responseIntent: null,
                viewedAt: '2026-03-16T12:12:00.000Z',
                respondedAt: null,
              },
            ],
        conversionSignals: helpRequested
          ? [
              'Jordan viewed the intro packet.',
              'Jordan asked concierge for help opening this match.',
            ]
          : ['Jordan viewed the intro packet.', 'Jordan still needs to choose the next step.'],
        waitingOnMemberIds: helpRequested ? [] : ['member-2'],
        mutualInterest: false,
        openerReady: false,
        openerSentOrChatStarted: false,
        conversationStartedAt: null,
      };
    };

    const buildMatchFollowThrough = () => ({
      primaryStatus: 'date_day_attention',
      queueBucket: 'date_day_attention',
      attentionLevel: 'high',
      recommendedAction: 'date_day_support',
      trajectory:
        'A live plan reached the date-day window, so same-day clarity now matters more than more momentum.',
      currentFrictionPoint:
        'A member asked concierge for same-day help before the current plan can settle cleanly.',
      recommendedActionText:
        'Offer one calm same-day support path: confirm, adjust the time, or move into factual recovery without inflating pressure.',
      reasonSummary:
        'A member explicitly asked concierge for same-day help before the current plan can settle cleanly.',
      lastMeaningfulAt: '2026-03-16T15:36:00.000Z',
      lastMeaningfulEvent: 'Date-day signal saved.',
      stalenessBucket: 'fresh',
      operatorHelpAvailable: true,
      safetyActive: false,
      safetyFlags: [],
      trustFlags: ['Date Stakes is already authorized for this match.'],
      bullets: [
        'A live plan reached the date-day window, so same-day clarity now matters more than more momentum.',
        'A member asked concierge for same-day help before the current plan can settle cleanly.',
        'Offer one calm same-day support path: confirm, adjust the time, or move into factual recovery without inflating pressure.',
        'Date Stakes is already authorized for this match.',
      ],
    });

    const buildMemberFollowThrough = () => {
      const matchFollowThrough = buildMatchFollowThrough();
      return {
        ...matchFollowThrough,
        trajectory:
          "Avery's clearest live follow-through sits with Jordan. A live plan reached the date-day window, so same-day clarity now matters more than more momentum.",
        focusMatchId: 'match-1',
        focusMatchLabel: 'Jordan',
        bullets: [
          'Jordan is the highest-attention live thread right now.',
          ...matchFollowThrough.bullets,
        ],
      };
    };

    const buildConciergeWorkspace = () => {
      const matchFollowThrough = buildMatchFollowThrough();
      const memberFollowThrough = buildMemberFollowThrough();
      const matchExperiments = [
        {
          userId: 'member-1',
          userLabel: 'Avery',
          key: 'warm_intro_guidance_v1',
          variant: 'confidence_first',
          memberVisible: true,
          copyFamily: 'confidence',
          latestExposureSurface: 'intro_guidance.exposed:dashboard_matches_warm_intro:match-1',
          latestExposureAt: '2026-03-16T11:10:00.000Z',
          latestOutcomeType: 'intro_guidance.responded',
          latestOutcomeAt: '2026-03-16T11:18:00.000Z',
        },
        {
          userId: 'member-2',
          userLabel: 'Jordan',
          key: 'proposal_assist_v1',
          variant: 'specific_proposal',
          memberVisible: true,
          copyFamily: 'specific',
          latestExposureSurface:
            'proposal_assist.exposed:dashboard_messages_plan_readiness:match-1',
          latestExposureAt: '2026-03-16T11:35:00.000Z',
          latestOutcomeType: 'proposal_assist.plan_confirmed',
          latestOutcomeAt: '2026-03-16T11:40:00.000Z',
        },
      ] as const;
      const queueStrategyExperiment = {
        userId: 'admin-user-1',
        userLabel: 'Admin queue',
        key: 'concierge_queue_strategy_v1',
        variant: 'follow_through_priority',
        memberVisible: false,
        copyFamily: 'follow_through',
        latestExposureSurface: 'concierge_queue_strategy.exposed:admin_ops_queue:admin-user-1',
        latestExposureAt: '2026-03-16T11:05:00.000Z',
        latestOutcomeType: 'concierge_queue_strategy.action_completed',
        latestOutcomeAt: '2026-03-16T11:45:00.000Z',
      } as const;
      const planResponseLoop = {
        status: 'needs_new_time',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            status: 'plan_confirmed',
            viewedAt: '2026-03-16T11:32:00.000Z',
            intent: 'confirm_interest',
            respondedAt: '2026-03-16T11:34:00.000Z',
            needsResponse: false,
            needsRecovery: false,
          },
          {
            memberId: 'member-2',
            memberName: 'Jordan',
            status: 'needs_new_time',
            viewedAt: '2026-03-16T11:36:00.000Z',
            intent: 'need_different_time',
            respondedAt: '2026-03-16T11:40:00.000Z',
            needsResponse: false,
            needsRecovery: true,
          },
        ],
        waitingOnMemberIds: [],
        pendingViewMemberIds: [],
        readyToRespondMemberIds: [],
        needsNewTimeMemberIds: ['member-2'],
        notReadyMemberIds: [],
        helpRequestedMemberIds: [],
        confirmedMemberIds: ['member-1'],
        latestResponseAt: '2026-03-16T11:40:00.000Z',
        allConfirmed: false,
        needsRecovery: true,
      };
      const dayOfLoop = {
        status: 'needs_day_of_help',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            status: 'day_of_check_in_needed',
            viewedAt: '2026-03-16T15:28:00.000Z',
            kind: null,
            signaledAt: null,
            feedbackSubmitted: false,
          },
          {
            memberId: 'member-2',
            memberName: 'Jordan',
            status: 'needs_day_of_help',
            viewedAt: '2026-03-16T15:34:00.000Z',
            kind: 'help_me',
            signaledAt: '2026-03-16T15:36:00.000Z',
            feedbackSubmitted: false,
          },
        ],
        waitingOnMemberIds: ['member-1'],
        viewedMemberIds: ['member-1', 'member-2'],
        pendingSignalMemberIds: ['member-1'],
        stillOnMemberIds: [],
        runningLateMemberIds: [],
        needsNewTimeMemberIds: [],
        helpRequestedMemberIds: ['member-2'],
        noShowReportedMemberIds: [],
        latestSignalAt: '2026-03-16T15:36:00.000Z',
        allSet: false,
        needsRecovery: true,
      };
      const outcomeLoop = {
        status: 'interested_in_second_date',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            status: 'interested_in_second_date',
            viewedAt: '2026-03-16T20:05:00.000Z',
            intent: 'happened_and_interested',
            respondedAt: '2026-03-16T20:08:00.000Z',
            needsResponse: false,
            needsRecovery: false,
            needsSafetyFollowUp: false,
          },
          {
            memberId: 'member-2',
            memberName: 'Jordan',
            status: 'awaiting_my_outcome_resolution',
            viewedAt: null,
            intent: null,
            respondedAt: null,
            needsResponse: true,
            needsRecovery: false,
            needsSafetyFollowUp: false,
          },
        ],
        waitingOnMemberIds: ['member-2'],
        pendingViewMemberIds: ['member-2'],
        readyToRespondMemberIds: [],
        happenedMemberIds: ['member-1'],
        didNotHappenMemberIds: [],
        interestedMemberIds: ['member-1'],
        notSureMemberIds: [],
        gracefulCloseMemberIds: [],
        helpRequestedMemberIds: [],
        unsafeMemberIds: [],
        latestOutcomeAt: '2026-03-16T20:08:00.000Z',
        allResponded: false,
        needsRecovery: false,
        needsSafetyFollowUp: false,
      };
      const alignmentLoop = {
        status: 'awaiting_other_outcome',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            status: 'interested_in_second_date',
            viewedAt: '2026-03-16T20:05:00.000Z',
            intent: 'happened_and_interested',
            respondedAt: '2026-03-16T20:08:00.000Z',
            needsResponse: false,
            needsRecovery: false,
            needsSafetyFollowUp: false,
          },
          {
            memberId: 'member-2',
            memberName: 'Jordan',
            status: 'awaiting_my_outcome_resolution',
            viewedAt: null,
            intent: null,
            respondedAt: null,
            needsResponse: true,
            needsRecovery: false,
            needsSafetyFollowUp: false,
          },
        ],
        waitingOnMemberIds: ['member-2'],
        interestedMemberIds: ['member-1'],
        notSureMemberIds: [],
        gracefulCloseMemberIds: [],
        helpRequestedMemberIds: [],
        unsafeMemberIds: [],
        latestAlignmentAt: '2026-03-16T20:08:00.000Z',
        mutualSecondDateReady: false,
        oneSidedInterest: false,
        needsConciergeFollowUp: false,
        needsSafetyFollowUp: false,
      };
      const nextStepLoop = {
        status: 'keep_it_light_for_now',
        alignmentStatus: 'awaiting_other_outcome',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            viewedAt: '2026-03-16T20:10:00.000Z',
            intent: 'i_want_more_chat_first',
            respondedAt: '2026-03-16T20:12:00.000Z',
            needsReview: false,
            canRespond: true,
            wantsSecondDateHelp: false,
            wantsMoreChatFirst: true,
            wantsToPause: false,
            wantsClosureHelp: false,
            wantsConciergeHelp: false,
          },
          {
            memberId: 'member-2',
            memberName: 'Jordan',
            viewedAt: null,
            intent: null,
            respondedAt: null,
            needsReview: true,
            canRespond: false,
            wantsSecondDateHelp: false,
            wantsMoreChatFirst: false,
            wantsToPause: false,
            wantsClosureHelp: false,
            wantsConciergeHelp: false,
          },
        ],
        viewedMemberIds: ['member-1'],
        waitingOnReviewMemberIds: ['member-2'],
        secondDateHelpMemberIds: [],
        keepLightMemberIds: ['member-1'],
        notReadyMemberIds: [],
        closureHelpMemberIds: [],
        conciergeHelpMemberIds: [],
        latestIntentAt: '2026-03-16T20:12:00.000Z',
        recommendsSecondDateAssist: false,
        recommendsClosureAssist: false,
        recommendsConciergeIntervention: false,
        recommendsPause: true,
      };
      const warmIntroLoop = buildWarmIntroLoop();
      const latestAction =
        conciergeActionMode === 'none'
          ? null
          : {
              id: 'action-1',
              targetType: 'match',
              targetId: 'match-1',
              actionType: 'match_plan_support',
              status: conciergeActionMode === 'updated' ? 'waiting_on_member' : 'needs_action',
              workflowStatus: null,
              audience: null,
              summary:
                conciergeActionMode === 'updated'
                  ? 'Waiting on Jordan to confirm the time window.'
                  : 'Confirm the coffee plan before day-of reminders.',
              body: 'Check that both members still agree on Oak Cliff and Thursday evening.',
              reasonTags: ['plan_pending', 'day_of_follow_through'],
              memberContent: null,
              draftText:
                conciergeActionMode === 'updated'
                  ? 'Quick check-in: does Thursday at 6 still work for both of you?'
                  : null,
              createdBy: 'admin-user-1',
              updatedBy: 'admin-user-1',
              assignedTo: 'admin-user-1',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              resolvedAt: null,
              closedAt: null,
              warmIntro: null,
              guidedNudge: null,
            };
      const matchHistory = [savedGuidedNudgeAction, savedWarmIntroAction, latestAction].filter(
        Boolean,
      );
      const matchTimeline = [
        ...(latestAction
          ? [
              {
                id: 'audit-1',
                actionId: 'action-1',
                actor: 'admin-user-1',
                eventType: 'concierge_action.create',
                targetType: 'match',
                targetId: 'match-1',
                status: 'needs_action',
                workflowStatus: null,
                summary: 'Confirm the coffee plan before day-of reminders.',
                notes: null,
                createdAt: new Date().toISOString(),
              },
              ...(conciergeActionMode === 'updated'
                ? [
                    {
                      id: 'audit-2',
                      actionId: 'action-1',
                      actor: 'admin-user-1',
                      eventType: 'concierge_action.update',
                      targetType: 'match',
                      targetId: 'match-1',
                      status: 'waiting_on_member',
                      workflowStatus: null,
                      summary: 'Waiting on Jordan to confirm the time window.',
                      notes: null,
                      createdAt: new Date().toISOString(),
                    },
                  ]
                : []),
            ]
          : []),
        ...(warmIntroLoop
          ? [
              {
                id: 'audit-warm-intro-viewed',
                actionId: warmIntroLoop.packetId,
                actor: 'member-2',
                eventType: 'concierge_intro.viewed',
                targetType: 'match',
                targetId: 'match-1',
                status: 'needs_action',
                workflowStatus: 'ready',
                summary: 'Jordan viewed the member-facing intro packet.',
                notes: null,
                createdAt: '2026-03-16T12:12:00.000Z',
              },
              ...(warmIntroLoop.status === 'intro_help_requested'
                ? [
                    {
                      id: 'audit-warm-intro-responded',
                      actionId: warmIntroLoop.packetId,
                      actor: 'member-2',
                      eventType: 'concierge_intro.help_requested',
                      targetType: 'match',
                      targetId: 'match-1',
                      status: 'needs_action',
                      workflowStatus: 'ready',
                      summary: 'Jordan asked concierge for help opening this match.',
                      notes: null,
                      createdAt: '2026-03-16T12:18:00.000Z',
                    },
                  ]
                : []),
            ]
          : []),
        {
          id: 'audit-plan-response-needs-new-time',
          actionId: 'plan-1',
          actor: 'member-2',
          eventType: 'plan.response_needs_new_time',
          targetType: 'match',
          targetId: 'match-1',
          status: 'waiting_on_member',
          workflowStatus: null,
          summary: 'Jordan asked for a different time for the current plan.',
          notes: null,
          createdAt: '2026-03-16T11:40:00.000Z',
        },
        {
          id: 'audit-date-day-help',
          actionId: 'plan-1',
          actor: 'member-2',
          eventType: 'plan.day_of_help_requested',
          targetType: 'match',
          targetId: 'match-1',
          status: 'needs_action',
          workflowStatus: null,
          summary: 'Jordan asked concierge for same-day help on the live plan.',
          notes: null,
          createdAt: '2026-03-16T15:36:00.000Z',
        },
        {
          id: 'audit-next-step',
          actionId: 'plan-1',
          actor: 'member-1',
          eventType: 'next_step.keep_light_selected',
          targetType: 'match',
          targetId: 'match-1',
          status: 'waiting_on_member',
          workflowStatus: null,
          summary: 'Avery saved a keep-it-light next-step choice.',
          notes: null,
          createdAt: '2026-03-16T20:12:00.000Z',
        },
        ...(savedWarmIntroAction
          ? [
              {
                id: 'audit-warm-intro',
                actionId: savedWarmIntroAction.id,
                actor: 'admin-user-1',
                eventType: 'concierge_action.create',
                targetType: 'match',
                targetId: 'match-1',
                status: savedWarmIntroAction.status,
                workflowStatus: savedWarmIntroAction.workflowStatus,
                summary: savedWarmIntroAction.summary,
                notes: null,
                createdAt: savedWarmIntroAction.createdAt,
              },
            ]
          : []),
        ...(savedGuidedNudgeAction
          ? [
              {
                id: 'audit-guided-nudge',
                actionId: savedGuidedNudgeAction.id,
                actor: 'admin-user-1',
                eventType: 'concierge_action.create',
                targetType: 'match',
                targetId: 'match-1',
                status: savedGuidedNudgeAction.status,
                workflowStatus: savedGuidedNudgeAction.workflowStatus,
                summary: savedGuidedNudgeAction.summary,
                draftProvenance: savedGuidedNudgeAction.draftProvenance ?? null,
                notes: null,
                createdAt: savedGuidedNudgeAction.createdAt,
              },
            ]
          : []),
      ];

      return {
        generatedAt: new Date().toISOString(),
        viewerAdminId: 'admin-user-1',
        experiments: {
          queueStrategy: queueStrategyExperiment,
        },
        selectedMemberId: 'member-1',
        selectedMatchId: 'match-1',
        queue: {
          bucketCounts: {
            needs_opener_help: 0,
            conversation_stalled: 0,
            plan_assist_ready: 0,
            plan_recovery: 0,
            date_day_attention: 2,
            outcome_follow_up: 0,
            second_date_follow_up: 0,
            graceful_close_follow_up: 0,
            safety_follow_up: 0,
            resolved: 0,
          },
          members: [
            {
              id: 'member-1',
              displayName: 'Avery',
              email: 'avery@example.com',
              city: 'Dallas',
              state: 'TX',
              membershipTier: 'MEMBER',
              verificationLabel: 'Phone + selfie verified',
              activeConversationCount: 1,
              pendingPlanCount: 1,
              cooledConversationCount: 0,
              relatedMatchId: 'match-1',
              warmIntroLoop,
              followThrough: memberFollowThrough,
              queueState: {
                bucket: 'date_day_attention',
                priority: 'high',
                reasonSummary: memberFollowThrough.reasonSummary,
                lastTouchedAt: new Date().toISOString(),
                latestAction: latestAction
                  ? {
                      id: latestAction.id,
                      targetType: latestAction.targetType,
                      targetId: latestAction.targetId,
                      actionType: latestAction.actionType,
                      status: latestAction.status,
                      workflowStatus: latestAction.workflowStatus ?? null,
                      summary: latestAction.summary,
                      reasonTags: latestAction.reasonTags,
                      assignedTo: latestAction.assignedTo,
                      updatedAt: latestAction.updatedAt,
                    }
                  : null,
                actionCount: latestAction ? 1 : 0,
              },
            },
          ],
          matches: [
            {
              matchId: 'match-1',
              label: 'Avery + Jordan',
              status: 'chat_open',
              lastActivityAt: new Date().toISOString(),
              messageCount: 3,
              planStatus: 'confirmed',
              stakeStatus: 'authorized',
              warmIntroLoop,
              followThrough: matchFollowThrough,
              queueState: {
                bucket: 'date_day_attention',
                priority: 'high',
                reasonSummary: matchFollowThrough.reasonSummary,
                lastTouchedAt: new Date().toISOString(),
                latestAction: latestAction
                  ? {
                      id: latestAction.id,
                      targetType: latestAction.targetType,
                      targetId: latestAction.targetId,
                      actionType: latestAction.actionType,
                      status: latestAction.status,
                      workflowStatus: latestAction.workflowStatus ?? null,
                      summary: latestAction.summary,
                      reasonTags: latestAction.reasonTags,
                      assignedTo: latestAction.assignedTo,
                      updatedAt: latestAction.updatedAt,
                    }
                  : null,
                actionCount: latestAction ? 1 : 0,
              },
            },
          ],
        },
        member: {
          member: {
            id: 'member-1',
            displayName: 'Avery',
            email: 'avery@example.com',
            city: 'Dallas',
            state: 'TX',
            bio: 'Warm communicator',
            launchMode: 'IN_PILOT',
            intakeStatus: 'submitted',
            membershipTier: 'MEMBER',
            planStatus: 'active_paid',
            membershipActiveUntil: null,
            membershipSource: 'PAYPAL',
            verificationLabel: 'Phone + selfie verified',
            phoneVerified: true,
            selfieStatus: 'approved',
            faceCheckStatus: 'passed',
            moderationState: 'CLEAR',
            profileReadinessPercent: 90,
          },
          snapshotSummary: {
            relationshipIntent: 'long_term',
            ageRange: { min: 28, max: 38 },
            distanceKm: 25,
            values: ['kindness', 'consistency'],
            interests: ['coffee', 'walks'],
            dealbreakers: [],
            politicsConsent: false,
            politics: null,
          },
          relationshipProfile: {
            band: 'HIGH_SIGNAL',
            overallScore: 84,
            trustScore: 88,
            outcomeScore: 74,
            summaryBullets: ['Usually follows through once plans are explicit.'],
            behavior: {
              activeDays30: 8,
              chatsOpened30: 4,
              messagesSent30: 18,
              successfulDates90: 2,
              noShowOrFailedDates90: 0,
              reportsAgainst90: 0,
              outcomeScore: 74,
            },
          },
          counts: {
            totalMatches: 3,
            activeConversationCount: 1,
            cooledConversationCount: 0,
            pendingPlanCount: 1,
            pendingReflectionCount: 0,
            unreadMatches: 0,
            reportsAgainst90: 0,
            openModerationCases: 0,
          },
          flags: [],
          followThrough: memberFollowThrough,
          nextBestActions: [],
          recentOutcomeHighlights: [],
          relatedMatches: [
            {
              matchId: 'match-1',
              partnerId: 'member-2',
              partnerName: 'Jordan',
              status: 'chat_open',
              lastActivityAt: new Date().toISOString(),
              introWindowClosed: false,
              unread: false,
              messageCount: 3,
              plan: {
                id: 'plan-1',
                status: 'confirmed',
                activity: 'Coffee',
                venue: 'Oak Cliff',
                startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
                updatedAt: '2026-03-16T11:30:00.000Z',
                isPast: false,
                feedbacks: [],
                responseLoop: planResponseLoop,
                dayOfLoop,
                outcomeLoop,
                alignmentLoop,
                nextStepLoop,
              },
              dateStake: {
                id: 'stake-1',
                status: 'authorized',
                amountCents: 500,
                currency: 'USD',
                graceWindowHours: 4,
                ruleOutcome: null,
                authorizedAt: new Date().toISOString(),
                releasedAt: null,
                completedAt: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              warmIntroLoop,
              followThrough: matchFollowThrough,
            },
          ],
          warmIntroLoops: warmIntroLoop
            ? [
                {
                  matchId: 'match-1',
                  partnerName: 'Jordan',
                  label: warmIntroLoop.label,
                  summary: warmIntroLoop.summary,
                },
              ]
            : [],
          queueState: {
            bucket: 'date_day_attention',
            priority: 'high',
            reasonSummary: memberFollowThrough.reasonSummary,
            lastTouchedAt: new Date().toISOString(),
            latestAction: null,
            actionCount: 0,
          },
        },
        match: {
          match: {
            matchId: 'match-1',
            status: 'chat_open',
            createdAt: new Date().toISOString(),
            chatOpenedAt: new Date().toISOString(),
            closesAt: null,
            introWindowClosed: false,
            lastActivityAt: new Date().toISOString(),
          },
          members: [
            {
              id: 'member-1',
              displayName: 'Avery',
              email: 'avery@example.com',
              age: 32,
              city: 'Dallas',
              state: 'TX',
              membershipTier: 'MEMBER',
              verificationLabel: 'Phone + selfie verified',
              phoneVerified: true,
              selfieStatus: 'approved',
              moderationState: 'CLEAR',
              snapshotSummary: {
                relationshipIntent: 'long_term',
                ageRange: { min: 28, max: 38 },
                distanceKm: 25,
                values: ['kindness', 'consistency'],
                interests: ['coffee', 'walks'],
                dealbreakers: [],
                politicsConsent: false,
                politics: null,
              },
            },
            {
              id: 'member-2',
              displayName: 'Jordan',
              email: 'jordan@example.com',
              age: 33,
              city: 'Dallas',
              state: 'TX',
              membershipTier: 'MEMBER',
              verificationLabel: 'Phone verified',
              phoneVerified: true,
              selfieStatus: 'pending',
              moderationState: 'CLEAR',
              snapshotSummary: {
                relationshipIntent: 'long_term',
                ageRange: { min: 29, max: 39 },
                distanceKm: 20,
                values: ['kindness', 'consistency'],
                interests: ['coffee', 'music'],
                dealbreakers: [],
                politicsConsent: false,
                politics: null,
              },
            },
          ],
          conversation: {
            messageCount: 3,
            reciprocalExchange: true,
            lastMessage: {
              senderId: 'member-2',
              senderName: 'Jordan',
              text: 'Thursday works for me.',
              createdAt: new Date().toISOString(),
            },
          },
          plan: {
            id: 'plan-1',
            status: 'confirmed',
            activity: 'Coffee',
            venue: 'Oak Cliff',
            startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            updatedAt: '2026-03-16T11:30:00.000Z',
            isPast: false,
            feedbacks: [],
            responseLoop: planResponseLoop,
            dayOfLoop,
            outcomeLoop,
            alignmentLoop,
            nextStepLoop,
          },
          dateStake: {
            id: 'stake-1',
            status: 'authorized',
            amountCents: 500,
            currency: 'USD',
            graceWindowHours: 4,
            ruleOutcome: null,
            authorizedAt: new Date().toISOString(),
            releasedAt: null,
            completedAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          warmIntroLoop,
          chemistryInfluence: [
            {
              memberId: 'member-1',
              memberName: 'Avery',
              counterpartId: 'member-2',
              counterpartName: 'Jordan',
              eligible: true,
              applied: true,
              state: 'applied',
              reason: 'applied',
              confidenceBucket: 'high',
              boostBand: 'small',
            },
            {
              memberId: 'member-2',
              memberName: 'Jordan',
              counterpartId: 'member-1',
              counterpartName: 'Avery',
              eligible: true,
              applied: false,
              state: 'eligible',
              reason: 'control',
              confidenceBucket: null,
              boostBand: 'none',
            },
          ],
          followThrough: matchFollowThrough,
          experiments: [
            ...matchExperiments,
            {
              userId: 'member-1',
              userLabel: 'Avery',
              key: 'chemistry_rerank_v1',
              variant: 'assist',
              memberVisible: false,
              copyFamily: 'bounded_assist',
              latestExposureSurface: 'chemistry_rerank.exposed:matches_curated_slate:match:match-1',
              latestExposureAt: new Date().toISOString(),
              latestOutcomeType: 'chemistry_rerank.applied',
              latestOutcomeAt: new Date().toISOString(),
            },
          ],
          safety: {
            pairReportCount: 0,
            openModerationCases: 0,
          },
          queueState: {
            bucket: 'date_day_attention',
            priority: 'high',
            reasonSummary: matchFollowThrough.reasonSummary,
            lastTouchedAt: new Date().toISOString(),
            latestAction: latestAction
              ? {
                  id: latestAction.id,
                  targetType: latestAction.targetType,
                  targetId: latestAction.targetId,
                  actionType: latestAction.actionType,
                  status: latestAction.status,
                  workflowStatus: latestAction.workflowStatus ?? null,
                  summary: latestAction.summary,
                  reasonTags: latestAction.reasonTags,
                  assignedTo: latestAction.assignedTo,
                  updatedAt: latestAction.updatedAt,
                }
              : null,
            actionCount: latestAction ? 1 : 0,
          },
        },
        actions: {
          member: {
            targetType: 'member',
            targetId: 'member-1',
            latestAction: null,
            activeAction: null,
            history: [],
            timeline: [],
          },
          match: {
            targetType: 'match',
            targetId: 'match-1',
            latestAction,
            activeAction: latestAction,
            history: matchHistory,
            timeline: matchTimeline,
          },
        },
      };
    };
    await page.route('**/api/admin/concierge/workspace**', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          workspace: buildConciergeWorkspace(),
        }),
      });
    });
    await page.route('**/api/admin/concierge/actions', (route) => {
      const payload = route.request().postDataJSON() as Record<string, any>;
      if (payload.actionType === 'warm_intro_packet') {
        savedWarmIntroAction = buildWarmIntroAction(payload, savedWarmIntroAction);
      } else if (payload.actionType === 'guided_nudge') {
        savedGuidedNudgeAction = buildGuidedNudgeAction(payload, savedGuidedNudgeAction);
      } else {
        conciergeActionMode = 'created';
      }
      route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          item:
            payload.actionType === 'warm_intro_packet'
              ? savedWarmIntroAction
              : payload.actionType === 'guided_nudge'
                ? savedGuidedNudgeAction
                : buildConciergeWorkspace().actions.match.latestAction,
        }),
      });
    });
    await page.route('**/api/admin/concierge/actions/*', (route) => {
      const payload = route.request().postDataJSON() as Record<string, any>;
      const actionId = route.request().url().split('/').pop();
      if (actionId === 'warm-intro-1') {
        savedWarmIntroAction = buildWarmIntroAction(payload, savedWarmIntroAction);
      } else if (actionId === 'guided-nudge-1') {
        savedGuidedNudgeAction = buildGuidedNudgeAction(payload, savedGuidedNudgeAction);
      } else {
        conciergeActionMode = 'updated';
      }
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          item:
            actionId === 'warm-intro-1'
              ? savedWarmIntroAction
              : actionId === 'guided-nudge-1'
                ? savedGuidedNudgeAction
                : buildConciergeWorkspace().actions.match.latestAction,
        }),
      });
    });
    await page.route('**/api/admin/pilot/health', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          item: {
            generatedAt: new Date().toISOString(),
            readiness: {
              status: 'yellow',
              recommendation: 'pilot_go_with_restrictions',
              reasons: [
                'Launch is running invite-only while trust-sensitive operations stay within SLA.',
              ],
            },
            region: {
              regionKey: 'dfw',
              name: 'Dallas-Fort Worth',
              mode: 'INVITE_ONLY',
              regionEnabled: true,
              admitsPaused: false,
              invitesPaused: false,
              newMemberDailyCap: 25,
              activeMemberCap: 150,
              fallbackMessage: null,
              effectiveMode: 'invite_only_small_cohort',
              effectiveLabel: 'Invite only · small cohort',
            },
            launch: {
              effectiveMode: 'invite_only_small_cohort',
              effectiveLabel: 'Invite only · small cohort',
              admissionsOpen: true,
              invitesOpen: true,
              reasons: ['Admissions are capped while operator staffing ramps.'],
              recentChanges: [
                {
                  id: 'launch-change-1',
                  actor: 'admin@example.com',
                  action: 'pilot_controls_updated',
                  createdAt: new Date().toISOString(),
                  rawMode: 'INVITE_ONLY',
                  effectiveMode: 'invite_only_small_cohort',
                  effectiveLabel: 'Invite only · small cohort',
                  notes: 'Holding cohort size during launch week.',
                },
              ],
              suggestedPresets: [
                {
                  effectiveMode: 'invite_only_small_cohort',
                  mode: 'INVITE_ONLY',
                  regionEnabled: true,
                  admitsPaused: false,
                  invitesPaused: false,
                  newMemberDailyCap: 25,
                  activeMemberCap: 150,
                  fallbackMessage: null,
                },
              ],
            },
            kpis: {
              last24h: {
                invitesSent: 4,
                invitesRedeemed: 2,
                waitlistEntries: 3,
                onboardingStarts: 5,
                onboardingCompleted: 4,
                onboardingCompletionRate: 80,
                verificationStarts: 4,
                verificationCompleted: 3,
                verificationStartRate: 100,
                verificationCompletionRate: 75,
                reportsCreated: 1,
                reportsEscalated: 1,
                privacyExportRequests: 1,
                deletionRequests: 0,
              },
              last7d: {
                invitesSent: 20,
                invitesRedeemed: 10,
                waitlistEntries: 11,
                onboardingStarts: 13,
                onboardingCompleted: 10,
                onboardingCompletionRate: 76.92,
                verificationStarts: 11,
                verificationCompleted: 8,
                verificationStartRate: 84.62,
                verificationCompletionRate: 72.73,
                reportsCreated: 3,
                reportsEscalated: 2,
                privacyExportRequests: 2,
                deletionRequests: 1,
              },
            },
            waitlist: { total: 11, last24h: 3, last7d: 5 },
            invites: {
              created: 8,
              redeemed: 3,
              active: 5,
              last24h: 4,
              last7d: 8,
              redeemedLast24h: 2,
              redeemedLast7d: 3,
            },
            members: {
              usersInScope: 14,
              active: 9,
              newToday: 2,
              onboardingStarts24h: 5,
              onboardingStarts7d: 13,
            },
            verificationFunnel: {
              intakeComplete: 12,
              phoneVerified: 10,
              selfieApproved: 8,
              rcfaCompleted: 7,
              matchable: 9,
              verificationStarts24h: 4,
              verificationStarts7d: 11,
              verificationCompleted24h: 3,
              verificationCompleted7d: 8,
            },
            trust: [
              {
                key: 'phone_verification',
                label: 'Phone verification',
                mode: 'vendor_backed',
                providerConfigured: true,
                providerName: 'twilio_verify',
                health: 'healthy',
                memberClaim: 'Phone is confirmed with a one-time verification code.',
                disabledReason: null,
                lastHealthCheckAt: new Date().toISOString(),
              },
            ],
            moderation: {
              openCases: 2,
              urgentCases: 1,
              casesLast7d: 3,
              reportsLast7d: 3,
              reportsEscalated24h: 1,
              reportsEscalated7d: 2,
              medianOpenCaseAgeHours: 6,
              slaBreaches: 0,
              severityMix: { low: 1, medium: 1, high: 1, critical: 0 },
            },
            concierge: {
              threads: 6,
              backlogThreads: 2,
              userMessages24h: 15,
              assistantMessages24h: 13,
              fallbackResponses24h: 2,
              modelResponses24h: 11,
              averageLatencyMs24h: 840,
            },
            trustSummary: {
              manualReviewOnly: 1,
              degraded: 0,
              disabled: 0,
            },
            matchFlow: {
              latest: null,
              trend: [],
              derivedRates: {
                chatOpenRatePer100VerifiedActiveUsers: null,
                firstMessageRate: null,
                successfulDateRate: null,
                noShowRate: null,
              },
              alerts: [],
            },
            stakes: {
              activeIntents: 1,
              releasedBothLast7d: 2,
              failedLast7d: 0,
            },
            privacy: {
              dueCounts: {
                chemistryPhotosDue: 0,
                faceCheckMediaDue: 1,
                selfieSessionsDue: 0,
                exportsDue: 1,
                pendingDeletionRequests: 1,
                blockedDeletionRequests: 0,
                readyExports: 1,
              },
              backlog: {
                oldestPendingDeletionAgeHours: 6,
                oldestReadyExportAgeHours: 2,
              },
              latestJobs: {
                purge: { status: 'completed', completedAt: new Date().toISOString() },
                accountDeletion: { status: 'completed', completedAt: new Date().toISOString() },
              },
            },
            operations: {
              worker: {
                enabled: true,
                status: 'healthy',
                summary: 'Background worker is publishing evidence and privacy jobs on time.',
                reasons: [],
                unpublishedCount: 0,
                failedCount: 0,
                oldestUnpublishedAgeMinutes: null,
                lastHeartbeatAt: new Date().toISOString(),
                lastProcessedJobAt: new Date().toISOString(),
                latestPublishedAt: new Date().toISOString(),
                latestAttemptAt: new Date().toISOString(),
              },
              cron: {
                status: 'healthy',
                summary: 'Cron tasks are current.',
                reasons: [],
                tasks: [
                  {
                    key: 'privacy-retention',
                    label: 'Privacy retention',
                    status: 'healthy',
                    lastSuccessAt: new Date().toISOString(),
                    lastAttemptAt: new Date().toISOString(),
                    backlogCount: 0,
                    errorCount: 0,
                    staleMinutes: 5,
                    summary: 'Last run completed successfully.',
                  },
                ],
              },
              smoke: {
                status: 'yellow',
                latest: {
                  schemaVersion: 'phase_2_6',
                  reviewer: 'codex',
                  environmentLabel: 'staging',
                  commitSha: 'abc1234',
                  apiUrl: 'https://api.verami.app',
                  webUrl: 'https://verami.app',
                  migrationVersion: '20260416_phase_2_5',
                  attestation: {
                    operatorName: 'ops-admin',
                    approverName: 'launch-reviewer',
                    startedAt: new Date().toISOString(),
                    endedAt: new Date().toISOString(),
                    correctUrlsConfirmed: true,
                    correctLaunchModeConfirmed: true,
                    expectedLaunchMode: 'invite_only_small_cohort',
                    observedLaunchMode: 'invite_only_small_cohort',
                    notes: 'Manual checks completed.',
                    evidenceLinks: ['https://example.com/signoff'],
                  },
                  workerHealth: {
                    status: 'green',
                    notes: null,
                    lastHeartbeatAt: new Date().toISOString(),
                    lastProcessedJobAt: new Date().toISOString(),
                    backlogCount: 0,
                    failedCount: 0,
                  },
                  cronHealth: { status: 'green', notes: null, staleTaskCount: 0, taskCount: 1 },
                  protectedHealth: {
                    readinessStatus: 'yellow',
                    readinessRecommendation: 'pilot_go_with_restrictions',
                    readinessReasons: ['Invite-only cap remains in place.'],
                    worker: {
                      status: 'green',
                      notes: null,
                      summary: 'Background worker is publishing evidence and privacy jobs on time.',
                      lastHeartbeatAt: new Date().toISOString(),
                      lastProcessedJobAt: new Date().toISOString(),
                      backlogCount: 0,
                      failedCount: 0,
                      oldestBacklogAgeMinutes: null,
                    },
                    cron: {
                      status: 'green',
                      notes: null,
                      summary: 'Cron tasks are current.',
                      tasks: [
                        {
                          key: 'privacy-retention',
                          label: 'Privacy retention',
                          status: 'green',
                          lastSuccessAt: new Date().toISOString(),
                          lastAttemptAt: new Date().toISOString(),
                          backlogCount: 0,
                          errorCount: 0,
                          staleMinutes: 5,
                          summary: 'Last run completed successfully.',
                        },
                      ],
                    },
                  },
                  commands: [
                    { name: 'npm run lint', status: 'passed', output: 'ok', required: true },
                  ],
                  manualChecks: {
                    memberLoginLaunchGate: { status: 'passed', notes: null, evidenceLinks: [] },
                    inviteWaitlistPath: { status: 'passed', notes: null, evidenceLinks: [] },
                    verificationStatusSurface: { status: 'passed', notes: null, evidenceLinks: [] },
                    privacyExport: { status: 'passed', notes: null, evidenceLinks: [] },
                    privacyDeletion: { status: 'passed', notes: null, evidenceLinks: [] },
                    reportToModerationCase: { status: 'passed', notes: null, evidenceLinks: [] },
                    adminOpsVisibility: { status: 'passed', notes: null, evidenceLinks: [] },
                    workerCronHealthVisibility: {
                      status: 'passed',
                      notes: null,
                      evidenceLinks: [],
                    },
                    launchModeAuditTrail: { status: 'passed', notes: null, evidenceLinks: [] },
                  },
                  requiredDrills: {
                    totalRequired: 6,
                    completed: 1,
                    failed: 0,
                    missing: [],
                    items: [
                      {
                        drillKey: 'report_spike',
                        status: 'completed',
                        environmentLabel: 'staging',
                        operatorName: 'ops-admin',
                        reviewerName: 'launch-reviewer',
                        triggerMethod: 'seeded spike',
                        observedState: 'Queue depth increased',
                        actionTaken: 'triaged queue',
                        recoveryConfirmed: 'queue normalized',
                        evidenceLinks: ['https://example.com/drill/report-spike'],
                        followUpNotes: null,
                        recordedAt: new Date().toISOString(),
                      },
                    ],
                  },
                  preflight: {
                    executedAt: new Date().toISOString(),
                    environmentTag: 'staging-live',
                    expectedLaunchMode: 'invite_only_small_cohort',
                    safeLiveTestingConfirmed: true,
                    safeDatabaseConfirmed: true,
                    requiredEnvironment: ['VERAMI_API_URL'],
                    warnings: [],
                  },
                  recommendation: 'pilot_go_with_restrictions',
                  summary: 'All automated checks passed; cohort remains invite only.',
                  recordedAt: new Date().toISOString(),
                },
              },
            },
            cohort: {
              currentTargetSize: 25,
              maxBatchInvites: 25,
              activationGate: {
                allowed: true,
                blockers: [],
                staleAfterHours: 24,
                latestSignoff: null,
                drillSummary: {
                  totalRequired: 6,
                  completed: 1,
                  failed: 0,
                  missing: [],
                  items: [
                    {
                      drillKey: 'report_spike',
                      status: 'completed',
                      environmentLabel: 'staging',
                      operatorName: 'ops-admin',
                      reviewerName: 'launch-reviewer',
                      triggerMethod: 'seeded spike',
                      observedState: 'Queue depth increased',
                      actionTaken: 'triaged queue',
                      recoveryConfirmed: 'queue normalized',
                      evidenceLinks: ['https://example.com/drill/report-spike'],
                      followUpNotes: null,
                      recordedAt: new Date().toISOString(),
                    },
                  ],
                },
              },
              recentBatches: [
                {
                  id: 'campaign-1',
                  name: 'DFW Cohort Batch 1',
                  source: 'manual',
                  createdAt: new Date().toISOString(),
                  expiresAt: null,
                  maxUses: 25,
                  redeemedCount: 3,
                  activeCount: 1,
                  createdByAdminId: 'ops-admin',
                },
              ],
            },
            watchMode: {
              activationStartedAt: new Date().toISOString(),
              currentWindow: 'day_0',
              freezeRecommended: false,
              ownerFields: {
                launchOwner: 'ops-admin',
                moderationOwner: 'trust-lead',
                privacyOwner: 'privacy-lead',
              },
              abortThresholds: [
                {
                  key: 'worker_backlog',
                  title: 'Worker backlog',
                  status: 'healthy',
                  value: 0,
                  threshold: 10,
                  summary: 'Worker backlog is inside the healthy band.',
                },
              ],
            },
            alerts: [
              {
                key: 'concierge_backlog',
                title: 'Concierge backlog threads',
                status: 'watch',
                value: 2,
                threshold: 5,
                summary: 'Concierge backlog threads is inside the healthy band.',
              },
            ],
          },
        }),
      });
    });

    await page.goto('/admin/ops');

    await expect(page.getByRole('heading', { name: 'Pilot support dashboard' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(pageErrors).toEqual([]);
    await expect(page.getByRole('heading', { name: 'Release evidence controls' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Launch readiness' })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Release signoff and background jobs' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Cohort activation and drills' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '72-hour watch mode' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pilot KPIs' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Trust registry' })).toBeVisible();
    await expect(page.getByText('Queue coverage unavailable')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Verification, moderation, and concierge' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Launch control audit' })).toBeVisible();
    await expect(page.getByText('Dallas-Fort Worth')).toBeVisible();
    await expect(page.getByText('Phone verification')).toBeVisible();
    await expect(page.getByText('Concierge load')).toBeVisible();
    await expect(page.getByText('Operator message support')).toBeVisible();
    await expect(page.getByText('Plan readiness / proposal assist')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Journey experiment readout' })).toBeVisible();
    await expect(page.getByText('Operator-only treatment')).toBeVisible();
    await expect(
      page.getByText('Outcome intro guidance · chat started · affirming bridge'),
    ).toBeVisible();
    await expect(page.getByText('Chemistry rerank · Avery')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Chemistry rerank evaluation' })).toBeVisible();
    await expect(page.getByText('Safe reason breakdown')).toBeVisible();
    await expect(page.getByText('Control held baseline order')).toBeVisible();
    await expect(page.getByText('Inactive / no signal')).toBeVisible();
    await expect(page.getByText('Queue buckets')).toBeVisible();
    await expect(page.getByText('Action editor')).toBeVisible();
    await expect(page.getByText('Chemistry influence')).toBeVisible();
    await expect(page.getByText('Bounded assist applied').first()).toBeVisible();
    await expect(page.getByText('Decision-quality check')).toBeVisible();
    await expect(page.getByText('Mixed Signals')).toBeVisible();
    await expect(
      page.getByText(
        'Experiment context is present, but live follow-through is the stronger signal for this next action.',
      ),
    ).toBeVisible();
    await expect(page.getByText(/Best draft posture: Clarify or hold/).first()).toBeVisible();
    await expect(
      page.getByText(
        /^Clarify or hold: ask for one current signal, soften the ask, or pause instead of treating the next step as settled\.$/,
      ),
    ).toBeVisible();
    await expect(page.getByText('Plan response / reschedule loop')).toBeVisible();
    await expect(page.getByText('Date-day check-in / recovery loop')).toBeVisible();
    await expect(page.getByText('Outcome resolution / second-date loop')).toBeVisible();
    await expect(page.getByText('Mutual outcome alignment')).toBeVisible();
    await expect(page.getByText('Next-step alignment / second-date or closure')).toBeVisible();
    await expect(page.getByText('Needs New Time').first()).toBeVisible();
    await expect(page.getByText('Needs Day Of Help').first()).toBeVisible();
    await expect(page.getByText(/Interested in second date/i).first()).toBeVisible();
    await expect(
      page.getByText(
        'At least one member still has not saved a private post-date outcome, so mutual next-step guidance is not settled yet.',
      ),
    ).toBeVisible();
    await expect(
      page.getByText(
        'The shared next-step loop says the match should stay lighter for now instead of forcing a more committed push.',
      ),
    ).toBeVisible();
    await expect(
      page
        .getByText(
          'A member explicitly asked concierge for same-day help before the current plan can settle cleanly.',
        )
        .first(),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Capture attestation' })).toBeVisible();

    await page.getByRole('button', { name: 'Claim to me' }).click();
    await page
      .getByLabel('Action summary')
      .fill('Confirm the coffee plan before day-of reminders.');
    await page.getByRole('button', { name: 'Create action' }).click();

    await expect(page.getByText('Concierge action created.')).toBeVisible();
    await expect(page.getByText('Assigned to admin-user-1').first()).toBeVisible();

    await page.getByLabel('Action status').selectOption('waiting_on_member');
    await page.getByLabel('Action summary').fill('Waiting on Jordan to confirm the time window.');
    await page.getByRole('button', { name: 'Save action' }).click();

    await expect(page.getByText('Concierge action updated.')).toBeVisible();
    await expect(page.getByText('Timeline and saved threads')).toBeVisible();
    await expect(page.getByText(/^Action updated$/)).toBeVisible();
    await expect(page.getByText('Different time requested')).toBeVisible();
    await expect(page.getByText('Date-day help requested')).toBeVisible();
    await expect(page.getByText('Keep-it-light path selected')).toBeVisible();

    const introPacketCard = page
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Draft member-facing intro' }) });
    await introPacketCard
      .getByLabel('Headline')
      .fill('This match already has enough signal to feel easy to start.');
    await introPacketCard
      .getByLabel(/Why this could work/i)
      .fill(
        'Both members want low-pressure first plans.\nTheir stated values overlap on consistency and kindness.',
      );
    await introPacketCard
      .getByLabel('A good first topic')
      .fill('Ask what a simple first date looks like for them this week.');
    await introPacketCard
      .getByLabel('What to do next')
      .fill('Keep the first move to one easy question and one public plan idea.');
    await introPacketCard.getByRole('button', { name: 'Create packet' }).click();

    await expect(page.getByText('Warm intro packet created.')).toBeVisible();
    await expect(page.getByText('Preview meta')).toBeVisible();
    await expect(
      page.getByText('This match already has enough signal to feel easy to start.'),
    ).toBeVisible();

    const nudgeCard = page
      .locator('article')
      .filter({ has: page.getByRole('heading', { name: 'Draft guided nudge' }) });
    await expect(nudgeCard.getByText('Using the recommended draft family.')).toBeVisible();
    await nudgeCard.getByLabel('Draft family').selectOption('momentum_nudge');
    await nudgeCard.getByLabel('Override reason').selectOption('needed_softer_tone');
    await nudgeCard.getByLabel('Workflow state').selectOption('sent_via_existing_channel');
    await nudgeCard.getByRole('button', { name: 'Generate draft' }).click();
    await nudgeCard.getByRole('button', { name: 'Create nudge log' }).click();

    await expect(page.getByText('Guided nudge created.')).toBeVisible();
    await expect(page.getByText('Sent via existing channel').first()).toBeVisible();
    await expect(page.getByText('Warm intro conversion')).toBeVisible();
    await expect(page.getByText('Warm intro loops')).toBeVisible();
    await expect(page.getByText('Warm intro help requested')).toBeVisible();
    await expect(page.getByText('Concierge help requested').first()).toBeVisible();
    await expect(
      page.getByText(
        'Draft provenance: overrode Date-day help with Momentum nudge · Needed softer tone.',
      ).first(),
    ).toBeVisible();
  });
});
