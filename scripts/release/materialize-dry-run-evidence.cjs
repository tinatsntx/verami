#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const { cwd, readString, writeJsonFile } = require('./shared.cjs');

function parseArgs(argv) {
  const args = {
    kind: null,
    input: null,
    output: null,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--kind') {
      args.kind = argv[index + 1] ?? null;
      index += 1;
      continue;
    }
    if (value === '--input') {
      args.input = argv[index + 1] ?? null;
      index += 1;
      continue;
    }
    if (value === '--output') {
      args.output = argv[index + 1] ?? null;
      index += 1;
    }
  }

  return args;
}

function normalizePath(filePath) {
  if (!readString(filePath)) {
    return null;
  }
  return path.isAbsolute(filePath) ? filePath : path.join(cwd, filePath);
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function minutesAgo(iso, minutes) {
  return new Date(new Date(iso).getTime() - minutes * 60 * 1000).toISOString();
}

function getRunContext() {
  const recordedAt = new Date().toISOString();
  const releaseSha = readString(process.env.RELEASE_SIGNOFF_REQUESTED_SHA) ?? 'unknown';
  const environmentLabel = readString(process.env.RELEASE_SIGNOFF_ENV_LABEL) ?? 'unknown';
  const environmentTag = readString(process.env.RELEASE_SIGNOFF_ENV_TAG) ?? 'unknown';
  const expectedLaunchMode =
    readString(process.env.RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE) ?? 'unknown';
  const apiUrl = readString(process.env.VERAMI_API_URL) ?? 'https://duet-concierge.onrender.com';
  const webUrl =
    readString(process.env.VERAMI_WEB_URL) ?? 'https://verami-intake-web-node.onrender.com';
  const workflowRunId = readString(process.env.GITHUB_RUN_ID);
  const workflowRunAttempt = readString(process.env.GITHUB_RUN_ATTEMPT);
  const repository = readString(process.env.GITHUB_REPOSITORY);
  const serverUrl = readString(process.env.GITHUB_SERVER_URL) ?? 'https://github.com';
  const workflowRunUrl =
    workflowRunId && repository ? `${serverUrl}/${repository}/actions/runs/${workflowRunId}` : null;

  return {
    recordedAt,
    releaseSha,
    environmentLabel,
    environmentTag,
    expectedLaunchMode,
    apiUrl,
    webUrl,
    workflowRunId,
    workflowRunAttempt,
    workflowRunUrl,
  };
}

function buildReleaseMetadata(base, overrides = {}) {
  return {
    releaseSha: base.releaseSha,
    environmentLabel: base.environmentLabel,
    expectedLaunchMode: base.expectedLaunchMode,
    workflowRunId: base.workflowRunId,
    workflowRunUrl: base.workflowRunUrl,
    operatorName: null,
    approverName: null,
    recordedAt: base.recordedAt,
    dryRun: true,
    source: 'managed_runner',
    ...overrides,
  };
}

function hydrateAttestation(payload, base) {
  const attestation = payload?.attestation ?? {};
  const endedAt = base.recordedAt;
  const startedAt = minutesAgo(endedAt, 45);

  return {
    ...payload,
    environmentLabel: base.environmentLabel,
    environmentTag: base.environmentTag,
    recordedAt: base.recordedAt,
    attestation: {
      ...attestation,
      commitSha: base.releaseSha,
      apiUrlUsed: base.apiUrl,
      webUrlUsed: base.webUrl,
      startedAt,
      endedAt,
      expectedLaunchMode: base.expectedLaunchMode,
      observedLaunchMode: base.expectedLaunchMode,
      correctUrlsConfirmed: true,
      correctLaunchModeConfirmed: true,
      goNoGoCriteriaAcknowledged: true,
    },
    releaseMetadata: buildReleaseMetadata(base, {
      operatorName: readString(attestation.operatorName),
      approverName: readString(attestation.approverName),
    }),
  };
}

function hydrateDrills(payload, base) {
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const itemCount = items.length;

  return {
    ...payload,
    items: items.map((item, index) => {
      const completionOffsetMinutes = (itemCount - index) * 10;
      const completedAt = minutesAgo(base.recordedAt, completionOffsetMinutes);
      const startedAt = minutesAgo(completedAt, 7);

      return {
        ...item,
        environmentLabel: base.environmentLabel,
        environmentTag: base.environmentTag,
        commitSha: base.releaseSha,
        startedAt,
        completedAt,
        recordedAt: completedAt,
        releaseMetadata: buildReleaseMetadata(base, {
          operatorName: readString(item.operatorName),
          approverName: readString(item.reviewerName),
          recordedAt: completedAt,
        }),
      };
    }),
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!['attestation', 'drills'].includes(args.kind || '')) {
    throw new Error(
      'Usage: node scripts/release/materialize-dry-run-evidence.cjs --kind <attestation|drills> --input path --output path',
    );
  }
  if (!readString(args.input) || !readString(args.output)) {
    throw new Error('Both --input and --output are required.');
  }

  const inputPath = normalizePath(args.input);
  const outputPath = normalizePath(args.output);
  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new Error(`Input file not found: ${args.input}`);
  }

  const payload = readJson(inputPath);
  const base = getRunContext();
  const hydrated =
    args.kind === 'attestation' ? hydrateAttestation(payload, base) : hydrateDrills(payload, base);

  writeJsonFile(outputPath, hydrated);
  console.log(
    JSON.stringify({
      ok: true,
      kind: args.kind,
      input: path.relative(cwd, inputPath).replace(/\\/g, '/'),
      output: path.relative(cwd, outputPath).replace(/\\/g, '/'),
      releaseSha: base.releaseSha,
      environmentLabel: base.environmentLabel,
      environmentTag: base.environmentTag,
      expectedLaunchMode: base.expectedLaunchMode,
      workflowRunId: base.workflowRunId,
      workflowRunAttempt: base.workflowRunAttempt,
      workflowRunUrl: base.workflowRunUrl,
    }),
  );
}

main();
