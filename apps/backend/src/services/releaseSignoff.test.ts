import { describe, expect, it } from 'vitest';

import {
  isReleaseHealthCaptureFresh,
  listReleaseSignoffBlockers,
  parseReleaseHealthCaptureRecord,
  parseReleaseSignoffRecord,
} from './releaseSignoff';

describe('parseReleaseSignoffRecord', () => {
  it('normalizes a phase 2.10 managed-runner payload with authoritative outcome metadata', () => {
    const parsed = parseReleaseSignoffRecord({
      schemaVersion: 'phase_2_10',
      reviewer: 'codex',
      environmentLabel: 'pilot-staging',
      environmentTag: 'pilot-live-safe',
      commitSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
      apiUrl: 'https://api.verami.test',
      webUrl: 'https://web.verami.test',
      migrationVersion: '202604161200_phase2_10',
      attestation: {
        operatorName: 'Alex Operator',
        approverName: 'Riley Approver',
        commitSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
        apiUrlUsed: 'https://api.verami.test',
        webUrlUsed: 'https://web.verami.test',
        startedAt: '2026-04-16T18:15:00.000Z',
        endedAt: '2026-04-16T19:00:00.000Z',
        correctUrlsConfirmed: true,
        correctLaunchModeConfirmed: true,
        goNoGoCriteriaAcknowledged: true,
        expectedLaunchMode: 'invite_only_small_cohort',
        observedLaunchMode: 'invite_only_small_cohort',
      },
      workerHealth: {
        status: 'green',
        notes: null,
        lastHeartbeatAt: '2026-04-16T18:59:00.000Z',
        lastProcessedJobAt: '2026-04-16T18:58:00.000Z',
        backlogCount: 0,
        failedCount: 0,
      },
      cronHealth: { status: 'green', notes: null, staleTaskCount: 0, taskCount: 2 },
      protectedHealth: {
        readinessStatus: 'green',
        readinessRecommendation: 'pilot_go',
        readinessReasons: [],
        worker: {
          status: 'green',
          notes: null,
          summary: 'Worker healthy.',
          lastHeartbeatAt: '2026-04-16T18:59:00.000Z',
          lastProcessedJobAt: '2026-04-16T18:58:00.000Z',
          backlogCount: 0,
          failedCount: 0,
          oldestBacklogAgeMinutes: null,
        },
        cron: {
          status: 'green',
          notes: null,
          summary: 'Cron healthy.',
          tasks: [],
        },
      },
      commands: [
        { name: 'npm run release:live:required', status: 'passed', output: 'ok', required: true },
      ],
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
        totalRequired: 4,
        completed: 4,
        failed: 0,
        missing: [],
        stale: [],
        items: [],
      },
      preflight: {
        executedAt: '2026-04-16T18:05:00.000Z',
        environmentTag: 'pilot-live-safe',
        expectedLaunchMode: 'invite_only_small_cohort',
        safeLiveTestingConfirmed: true,
        safeDatabaseConfirmed: true,
        requiredEnvironment: ['VERAMI_API_URL', 'RELEASE_SIGNOFF_ADMIN_TOKEN'],
        warnings: [],
        toolchain: {
          requiredNode: '20.19.0',
          requiredNpm: '10.x',
          actualNode: '20.19.0',
          actualNpm: '10.8.0',
        },
        worktree: {
          clean: true,
          dirtyPaths: [],
          allowedDirtyPaths: [],
          unauthorizedDirtyPaths: [],
        },
        repoProof: {
          command: 'npm run release:repo-proof',
          artifactPath: '.release-artifacts/repo-proof.json',
          commitSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
          recordedAt: '2026-04-16T18:00:00.000Z',
          passed: true,
          commands: [{ name: 'npm run lint', status: 'passed', output: 'ok', required: true }],
        },
      },
      recommendation: 'pilot_go',
      summary: 'Dry-run path proved the release lane.',
      liveEvidence: {
        attestationSource: 'backend_capture',
        attestationRecordedAt: '2026-04-16T18:30:00.000Z',
        healthCaptureRecordedAt: '2026-04-16T18:31:00.000Z',
        healthCaptureFreshUntil: '2026-04-16T18:51:00.000Z',
        healthCaptureActor: 'Alex Operator',
        healthCaptureEnvironmentTag: 'pilot-live-safe',
        drillSource: 'backend_capture',
        requiredDrillMaxAgeHours: 168,
        bundleJsonPath: 'docs/release-signoff/2026-04-16-phase-2-10.json',
      },
      managedRunner: {
        runnerType: 'managed',
        environmentName: 'pilot-release-dry-run',
        workflowName: 'Release Go/No-Go',
        workflowRunId: '24530496088',
        workflowRunAttempt: '1',
        workflowRunUrl: 'https://github.com/example/repo/actions/runs/24530496088',
      },
      releaseMetadata: {
        releaseSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
        environmentLabel: 'pilot-staging',
        expectedLaunchMode: 'invite_only_small_cohort',
        workflowRunId: '24530496088',
        workflowRunUrl: 'https://github.com/example/repo/actions/runs/24530496088',
        operatorName: 'Alex Operator',
        approverName: 'Riley Approver',
        recordedAt: '2026-04-16T19:00:00.000Z',
        dryRun: true,
        source: 'managed_runner',
      },
      authoritativeOutcome: 'awaiting_operator_dispatch',
      recordedAt: '2026-04-16T19:00:00.000Z',
    });

    expect(parsed).toMatchObject({
      schemaVersion: 'phase_2_10',
      recommendation: 'pilot_go',
      authoritativeOutcome: 'awaiting_operator_dispatch',
      releaseMetadata: {
        dryRun: true,
        source: 'managed_runner',
        workflowRunId: '24530496088',
      },
      managedRunner: {
        runnerType: 'managed',
      },
      liveEvidence: {
        attestationSource: 'backend_capture',
      },
    });
  });

  it('normalizes a phase 2.8 persisted audit payload into a release signoff record', () => {
    const parsed = parseReleaseSignoffRecord({
      schemaVersion: 'phase_2_8',
      reviewer: 'codex',
      environmentLabel: 'staging',
      environmentTag: 'staging-live',
      commitSha: '4191981',
      apiUrl: 'https://api.verami.app',
      webUrl: 'https://intake.verami.app',
      migrationVersion: '202604161200_phase2_7',
      attestation: {
        operatorName: 'ops-admin',
        operatorRole: 'Launch operator',
        approverName: 'reviewer',
        approverRole: 'Approver',
        commitSha: '4191981',
        apiUrlUsed: 'https://api.verami.app',
        webUrlUsed: 'https://intake.verami.app',
        startedAt: '2026-04-16T11:00:00.000Z',
        endedAt: '2026-04-16T12:00:00.000Z',
        correctUrlsConfirmed: true,
        correctLaunchModeConfirmed: true,
        goNoGoCriteriaAcknowledged: true,
        expectedLaunchMode: 'invite_only_small_cohort',
        observedLaunchMode: 'invite_only_small_cohort',
      },
      workerHealth: {
        status: 'green',
        notes: null,
        lastHeartbeatAt: '2026-04-16T11:59:00.000Z',
        lastProcessedJobAt: '2026-04-16T11:58:00.000Z',
        backlogCount: 0,
        failedCount: 0,
      },
      cronHealth: { status: 'yellow', notes: 'purge backlog', staleTaskCount: 1, taskCount: 2 },
      protectedHealth: {
        readinessStatus: 'yellow',
        readinessRecommendation: 'pilot_go_with_restrictions',
        readinessReasons: ['Purge backlog is still clearing.'],
        worker: {
          status: 'green',
          notes: null,
          summary: 'Worker looks healthy.',
          lastHeartbeatAt: '2026-04-16T11:59:00.000Z',
          lastProcessedJobAt: '2026-04-16T11:58:00.000Z',
          backlogCount: 0,
          failedCount: 0,
          oldestBacklogAgeMinutes: null,
        },
        cron: {
          status: 'yellow',
          notes: 'purge backlog',
          summary: 'Cron needs attention.',
          tasks: [],
        },
      },
      commands: [
        { name: 'npm run release:smoke:live', status: 'passed', output: 'pass', required: true },
      ],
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
        totalRequired: 4,
        completed: 4,
        failed: 0,
        missing: [],
        stale: [],
        items: [],
      },
      preflight: {
        executedAt: '2026-04-16T10:55:00.000Z',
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
        worktree: {
          clean: true,
          dirtyPaths: ['docs/release-signoff/2026-04-16-phase-2-8.json'],
          allowedDirtyPaths: ['docs/release-signoff/2026-04-16-phase-2-8.json'],
          unauthorizedDirtyPaths: [],
        },
        repoProof: {
          command: 'npm run release:repo-proof',
          artifactPath: 'docs/release-signoff/2026-04-16-phase-2-8-repo-proof.json',
          commitSha: '4191981',
          recordedAt: '2026-04-16T10:45:00.000Z',
          passed: true,
          commands: [
            { name: 'npm run lint', status: 'passed', output: 'ok', required: true },
            { name: 'npm run typecheck', status: 'passed', output: 'ok', required: true },
            { name: 'npm run test', status: 'passed', output: 'ok', required: true },
            { name: 'npm run build', status: 'passed', output: 'ok', required: true },
          ],
        },
      },
      recommendation: 'pilot_go_with_restrictions',
      summary: 'Keep the cohort capped while backlog clears.',
      liveEvidence: {
        attestationSource: 'backend_capture',
        attestationRecordedAt: '2026-04-16T12:00:00.000Z',
        healthCaptureRecordedAt: '2026-04-16T12:01:00.000Z',
        healthCaptureFreshUntil: '2026-04-16T12:21:00.000Z',
        healthCaptureActor: 'admin',
        healthCaptureEnvironmentTag: 'staging-live',
        drillSource: 'backend_capture',
        requiredDrillMaxAgeHours: 168,
        bundleJsonPath: 'docs/release-signoff/2026-04-16-phase-2-8.json',
      },
      managedRunner: {
        runnerType: 'managed',
        environmentName: 'pilot-live-signoff',
        workflowName: 'Release Go/No-Go',
        workflowRunId: '42',
        workflowRunAttempt: '1',
        workflowRunUrl: 'https://github.com/example/repo/actions/runs/42',
      },
      recordedAt: '2026-04-16T12:00:00.000Z',
    });

    expect(parsed).toMatchObject({
      schemaVersion: 'phase_2_8',
      reviewer: 'codex',
      environmentLabel: 'staging',
      environmentTag: 'staging-live',
      recommendation: 'pilot_go_with_restrictions',
      workerHealth: { status: 'green' },
      cronHealth: { status: 'yellow' },
      liveEvidence: {
        attestationSource: 'backend_capture',
        drillSource: 'backend_capture',
      },
    });
    expect(parsed?.commands[0]).toMatchObject({
      name: 'npm run release:smoke:live',
      status: 'passed',
      required: true,
    });
    expect(parsed?.attestation.operatorRole).toBe('Launch operator');
    expect(parsed?.attestation.goNoGoCriteriaAcknowledged).toBe(true);
    expect(parsed?.preflight.toolchain.requiredNode).toBe('20.19.0');
    expect(parsed?.preflight.repoProof?.passed).toBe(true);
    expect(parsed?.preflight.worktree?.clean).toBe(true);
  });

  it('falls back gracefully when older signoff payloads are missing phase 2.7 fields', () => {
    const parsed = parseReleaseSignoffRecord({
      reviewer: 'codex',
      environmentLabel: 'staging',
      commitSha: '4191981',
      apiUrl: 'https://api.verami.app',
      webUrl: 'https://intake.verami.app',
      migrationVersion: '202604151200_phase2',
      workerHealth: { status: 'green', notes: null },
      cronHealth: { status: 'yellow', notes: 'purge backlog' },
      commands: [{ name: 'npm run release:smoke:live', status: 'passed', output: 'pass' }],
      recommendation: 'no_go',
      summary: 'Legacy no-go.',
      recordedAt: '2026-04-16T12:00:00.000Z',
    });

    expect(parsed?.schemaVersion).toBe('phase_2_6');
    expect(parsed?.attestation.operatorName).toBe('unknown');
    expect(parsed?.attestation.goNoGoCriteriaAcknowledged).toBe(false);
    expect(parsed?.manualChecks.memberLoginLaunchGate.status).toBe('not_run');
    expect(parsed?.protectedHealth.worker.status).toBe('green');
    expect(parsed?.liveEvidence).toBeNull();
  });

  it('flags blocker conditions that should prevent cohort activation', () => {
    const parsed = parseReleaseSignoffRecord({
      schemaVersion: 'phase_2_8',
      reviewer: 'codex',
      environmentLabel: 'staging',
      environmentTag: 'staging-live',
      commitSha: '4191981',
      apiUrl: 'https://api.verami.app',
      webUrl: 'https://intake.verami.app',
      migrationVersion: '202604151200_phase2',
      attestation: {
        operatorName: 'ops-admin',
        approverName: 'reviewer',
        commitSha: 'attestsha',
        apiUrlUsed: 'https://api.verami.app',
        webUrlUsed: 'https://intake.verami.app',
        startedAt: '2026-04-15T11:00:00.000Z',
        endedAt: '2026-04-15T12:00:00.000Z',
        correctUrlsConfirmed: false,
        correctLaunchModeConfirmed: false,
        goNoGoCriteriaAcknowledged: false,
        expectedLaunchMode: 'invite_only_small_cohort',
        observedLaunchMode: 'waitlist_only',
      },
      workerHealth: {
        status: 'red',
        notes: 'worker backlog',
        lastHeartbeatAt: null,
        lastProcessedJobAt: null,
        backlogCount: 12,
        failedCount: 3,
      },
      cronHealth: { status: 'red', notes: 'stale task', staleTaskCount: 2, taskCount: 2 },
      protectedHealth: {
        readinessStatus: 'red',
        readinessRecommendation: 'no_go',
        readinessReasons: ['worker backlog'],
        worker: {
          status: 'red',
          notes: 'worker backlog',
          summary: 'Worker health is degraded.',
          lastHeartbeatAt: null,
          lastProcessedJobAt: null,
          backlogCount: 12,
          failedCount: 3,
          oldestBacklogAgeMinutes: 45,
        },
        cron: {
          status: 'red',
          notes: 'stale task',
          summary: 'Cron health is degraded.',
          tasks: [],
        },
      },
      commands: [
        {
          name: 'npm run release:live:required',
          status: 'failed',
          output: 'failed',
          required: true,
        },
      ],
      manualChecks: {
        memberLoginLaunchGate: { status: 'failed', notes: null, evidenceLinks: [] },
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
        totalRequired: 4,
        completed: 4,
        failed: 1,
        missing: ['worker_cron_stopped'],
        stale: ['report_spike'],
        items: [
          {
            drillKey: 'verification_vendor_outage',
            status: 'completed',
            environmentLabel: 'staging',
            environmentTag: 'staging-live',
            commitSha: 'different-sha',
            operatorName: 'ops-admin',
            reviewerName: 'reviewer',
            startedAt: '2026-04-15T11:05:00.000Z',
            completedAt: '2026-04-15T11:15:00.000Z',
            triggerMethod: 'manual drill',
            observedState: 'vendor outage',
            actionTaken: 'switched to fallback',
            recoveryConfirmed: 'verified',
            evidenceLinks: ['https://example.invalid/drill'],
            followUpNotes: null,
            recordedAt: '2026-04-15T11:16:00.000Z',
          },
        ],
      },
      preflight: {
        executedAt: '2026-04-15T10:55:00.000Z',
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
        worktree: {
          clean: false,
          dirtyPaths: ['README.md'],
          allowedDirtyPaths: [],
          unauthorizedDirtyPaths: ['README.md'],
        },
        repoProof: {
          command: 'npm run release:repo-proof',
          artifactPath: 'docs/release-signoff/2026-04-16-phase-2-8-repo-proof.json',
          commitSha: 'differentsha',
          recordedAt: '2026-04-15T10:40:00.000Z',
          passed: false,
          commands: [{ name: 'npm run lint', status: 'failed', output: 'boom', required: true }],
        },
      },
      recommendation: 'no_go',
      summary: 'Blocked.',
      liveEvidence: {
        attestationSource: 'backend_capture',
        attestationRecordedAt: '2026-04-15T12:00:00.000Z',
        healthCaptureRecordedAt: null,
        healthCaptureFreshUntil: null,
        healthCaptureActor: null,
        healthCaptureEnvironmentTag: 'staging-live',
        drillSource: 'backend_capture',
        requiredDrillMaxAgeHours: 168,
        bundleJsonPath: null,
      },
      recordedAt: '2026-04-15T12:00:00.000Z',
    });

    const blockers = listReleaseSignoffBlockers(parsed, '2026-04-17T12:00:00.000Z');

    expect(blockers.join(' ')).toContain('Required command did not pass');
    expect(blockers.join(' ')).toContain('correct URLs');
    expect(blockers.join(' ')).toContain('go / no-go criteria');
    expect(blockers.join(' ')).toContain('Protected worker health is red');
    expect(blockers.join(' ')).toContain('Required drills are missing evidence');
    expect(blockers.join(' ')).toContain('stale');
    expect(blockers.join(' ')).toContain('Repo-proof');
    expect(blockers.join(' ')).toContain('dirty worktree');
    expect(blockers.join(' ')).toContain('Attestation commit SHA');
    expect(blockers.join(' ')).toContain('Drill evidence commit SHA');
  });

  it('treats dry-run managed signoff as awaiting operator dispatch', () => {
    const parsed = parseReleaseSignoffRecord({
      schemaVersion: 'phase_2_10',
      reviewer: 'codex',
      environmentLabel: 'pilot-staging',
      environmentTag: 'pilot-live-safe',
      commitSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
      apiUrl: 'https://api.verami.test',
      webUrl: 'https://web.verami.test',
      migrationVersion: '202604161200_phase2_10',
      attestation: {
        operatorName: 'Alex Operator',
        approverName: 'Riley Approver',
        commitSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
        apiUrlUsed: 'https://api.verami.test',
        webUrlUsed: 'https://web.verami.test',
        startedAt: '2026-04-16T18:15:00.000Z',
        endedAt: '2026-04-16T19:00:00.000Z',
        correctUrlsConfirmed: true,
        correctLaunchModeConfirmed: true,
        goNoGoCriteriaAcknowledged: true,
        expectedLaunchMode: 'invite_only_small_cohort',
        observedLaunchMode: 'invite_only_small_cohort',
      },
      workerHealth: { status: 'green', notes: null, backlogCount: 0, failedCount: 0 },
      cronHealth: { status: 'green', notes: null, staleTaskCount: 0, taskCount: 1 },
      protectedHealth: {
        readinessStatus: 'green',
        readinessRecommendation: 'pilot_go',
        readinessReasons: [],
        worker: {
          status: 'green',
          notes: null,
          summary: 'Worker healthy.',
          lastHeartbeatAt: null,
          lastProcessedJobAt: null,
          backlogCount: 0,
          failedCount: 0,
          oldestBacklogAgeMinutes: null,
        },
        cron: {
          status: 'green',
          notes: null,
          summary: 'Cron healthy.',
          tasks: [],
        },
      },
      commands: [
        { name: 'npm run release:live:required', status: 'passed', output: 'ok', required: true },
      ],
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
        totalRequired: 4,
        completed: 4,
        failed: 0,
        missing: [],
        stale: [],
        items: [],
      },
      preflight: {
        executedAt: '2026-04-16T18:05:00.000Z',
        environmentTag: 'pilot-live-safe',
        expectedLaunchMode: 'invite_only_small_cohort',
        safeLiveTestingConfirmed: true,
        safeDatabaseConfirmed: true,
        requiredEnvironment: ['VERAMI_API_URL', 'RELEASE_SIGNOFF_ADMIN_TOKEN'],
        warnings: [],
        toolchain: {
          requiredNode: '20.19.0',
          requiredNpm: '10.x',
          actualNode: '20.19.0',
          actualNpm: '10.8.0',
        },
      },
      recommendation: 'pilot_go',
      summary: 'Dry-run proof only.',
      liveEvidence: {
        attestationSource: 'backend_capture',
        attestationRecordedAt: '2026-04-16T18:30:00.000Z',
        healthCaptureRecordedAt: '2026-04-16T18:31:00.000Z',
        healthCaptureFreshUntil: '2026-04-16T18:51:00.000Z',
        healthCaptureActor: 'Alex Operator',
        healthCaptureEnvironmentTag: 'pilot-live-safe',
        drillSource: 'backend_capture',
        requiredDrillMaxAgeHours: 168,
        bundleJsonPath: 'docs/release-signoff/2026-04-16-phase-2-10.json',
      },
      releaseMetadata: {
        releaseSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
        environmentLabel: 'pilot-staging',
        expectedLaunchMode: 'invite_only_small_cohort',
        workflowRunId: '24530496088',
        workflowRunUrl: 'https://github.com/example/repo/actions/runs/24530496088',
        operatorName: 'Alex Operator',
        approverName: 'Riley Approver',
        recordedAt: '2026-04-16T19:00:00.000Z',
        dryRun: true,
        source: 'managed_runner',
      },
      authoritativeOutcome: 'awaiting_operator_dispatch',
      recordedAt: '2026-04-16T19:00:00.000Z',
    });

    const blockers = listReleaseSignoffBlockers(parsed, '2026-04-16T19:15:00.000Z');

    expect(blockers.join(' ')).toContain('dry-run');
    expect(blockers.join(' ')).toContain('awaiting operator dispatch');
    expect(blockers.join(' ')).not.toContain('Phase 2.10 release metadata');
  });

  it('drops optional drill keys from required-drill summaries', () => {
    const parsed = parseReleaseSignoffRecord({
      schemaVersion: 'phase_2_10',
      reviewer: 'codex',
      environmentLabel: 'pilot-staging',
      environmentTag: 'pilot-live-safe',
      commitSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
      apiUrl: 'https://api.verami.test',
      webUrl: 'https://web.verami.test',
      migrationVersion: '202604161200_phase2_10',
      attestation: {
        operatorName: 'Alex Operator',
        approverName: 'Riley Approver',
        commitSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
        apiUrlUsed: 'https://api.verami.test',
        webUrlUsed: 'https://web.verami.test',
        startedAt: '2026-04-16T18:15:00.000Z',
        endedAt: '2026-04-16T19:00:00.000Z',
        correctUrlsConfirmed: true,
        correctLaunchModeConfirmed: true,
        goNoGoCriteriaAcknowledged: true,
        expectedLaunchMode: 'invite_only_small_cohort',
        observedLaunchMode: 'invite_only_small_cohort',
      },
      workerHealth: { status: 'green', notes: null, backlogCount: 0, failedCount: 0 },
      cronHealth: { status: 'green', notes: null, staleTaskCount: 0, taskCount: 1 },
      protectedHealth: {
        readinessStatus: 'green',
        readinessRecommendation: 'pilot_go',
        readinessReasons: [],
        worker: {
          status: 'green',
          notes: null,
          summary: 'Worker healthy.',
          lastHeartbeatAt: null,
          lastProcessedJobAt: null,
          backlogCount: 0,
          failedCount: 0,
          oldestBacklogAgeMinutes: null,
        },
        cron: {
          status: 'green',
          notes: null,
          summary: 'Cron healthy.',
          tasks: [],
        },
      },
      commands: [
        { name: 'npm run release:live:required', status: 'passed', output: 'ok', required: true },
      ],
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
        totalRequired: 4,
        completed: 2,
        failed: 0,
        missing: ['verification_vendor_outage', 'mistaken_invite_flood'],
        stale: ['worker_cron_stopped', 'purge_backlog'],
        items: [],
      },
      preflight: {
        executedAt: '2026-04-16T18:05:00.000Z',
        environmentTag: 'pilot-live-safe',
        expectedLaunchMode: 'invite_only_small_cohort',
        safeLiveTestingConfirmed: true,
        safeDatabaseConfirmed: true,
        requiredEnvironment: ['VERAMI_API_URL', 'RELEASE_SIGNOFF_ADMIN_TOKEN'],
        warnings: [],
        toolchain: {
          requiredNode: '20.19.4',
          requiredNpm: '10.x',
          actualNode: '20.19.4',
          actualNpm: '10.8.2',
        },
      },
      recommendation: 'no_go',
      summary: 'Blocked on required drills only.',
      liveEvidence: {
        attestationSource: 'backend_capture',
        attestationRecordedAt: '2026-04-16T18:30:00.000Z',
        healthCaptureRecordedAt: '2026-04-16T18:31:00.000Z',
        healthCaptureFreshUntil: '2026-04-16T18:51:00.000Z',
        healthCaptureActor: 'Alex Operator',
        healthCaptureEnvironmentTag: 'pilot-live-safe',
        drillSource: 'backend_capture',
        requiredDrillMaxAgeHours: 168,
        bundleJsonPath: 'docs/release-signoff/2026-04-16-phase-2-10.json',
      },
      releaseMetadata: {
        releaseSha: '7f1a944d4d2dcb9958f0e2f3e84fb85bcf575ed8',
        environmentLabel: 'pilot-staging',
        expectedLaunchMode: 'invite_only_small_cohort',
        workflowRunId: '24530496088',
        workflowRunUrl: 'https://github.com/example/repo/actions/runs/24530496088',
        operatorName: 'Alex Operator',
        approverName: 'Riley Approver',
        recordedAt: '2026-04-16T19:00:00.000Z',
        dryRun: true,
        source: 'managed_runner',
      },
      authoritativeOutcome: 'no_go/freeze',
      recordedAt: '2026-04-16T19:00:00.000Z',
    });

    expect(parsed.requiredDrills.missing).toEqual(['verification_vendor_outage']);
    expect(parsed.requiredDrills.stale).toEqual(['worker_cron_stopped']);
  });
});

describe('parseReleaseHealthCaptureRecord', () => {
  it('keeps health captures inside the freshness window interpretable for activation gating', () => {
    const parsed = parseReleaseHealthCaptureRecord({
      environmentLabel: 'staging',
      environmentTag: 'staging-live',
      regionKey: 'dfw',
      capturedAt: '2026-04-16T12:00:00.000Z',
      freshnessWindowMinutes: 20,
      backendHealth: {
        ok: true,
        service: 'duet-backend',
        readiness: true,
        commitSha: '4191981',
        checkedAt: '2026-04-16T12:00:00.000Z',
      },
      protectedHealth: {
        readinessStatus: 'green',
        readinessRecommendation: 'pilot_go',
        readinessReasons: [],
        worker: {
          status: 'green',
          notes: null,
          summary: 'Worker healthy.',
          lastHeartbeatAt: '2026-04-16T11:59:00.000Z',
          lastProcessedJobAt: '2026-04-16T11:58:00.000Z',
          backlogCount: 0,
          failedCount: 0,
          oldestBacklogAgeMinutes: null,
        },
        cron: {
          status: 'green',
          notes: null,
          summary: 'Cron healthy.',
          tasks: [],
        },
      },
      pilotReadiness: {
        status: 'green',
        recommendation: 'pilot_go',
        reasons: [],
        effectiveMode: 'waitlist_only',
        effectiveLabel: 'Waitlist only',
        workerStatus: 'healthy',
        cronStatus: 'healthy',
        workerBacklogCount: 0,
        cronTaskCount: 1,
        moderationOpenCases: 0,
        reportsEscalated24h: 0,
        privacyBacklogCount: 0,
        watchWindow: 'pre_activation',
        freezeRecommended: false,
      },
      notes: null,
    });

    expect(parsed?.environmentTag).toBe('staging-live');
    expect(parsed?.protectedHealth.worker.status).toBe('green');
    expect(isReleaseHealthCaptureFresh(parsed, '2026-04-16T12:19:00.000Z')).toBe(true);
    expect(isReleaseHealthCaptureFresh(parsed, '2026-04-16T12:21:00.000Z')).toBe(false);
  });
});
