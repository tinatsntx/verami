import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Prisma } from '../prismaClient';
import { processDueAccountDeletionRequests, requestDataExport } from './accountDeletionService';
import { PRIVACY_COVERAGE } from './privacyCoverage';

type DmmfModel = (typeof Prisma.dmmf.datamodel.models)[number];
type Call = { delegate: string; method: string; args: any };

// Recording fake for the shared client: every delegate method records the call and
// returns an empty result unless the test supplies one for `Model.method`.
const recorder = vi.hoisted(() => ({
  calls: [] as Call[],
  results: {} as Record<string, (args: any) => unknown>,
}));

vi.mock('../db/prisma', () => {
  const delegates = new Map<string, unknown>();
  const delegateFor = (delegate: string) =>
    new Proxy(
      {},
      {
        get(_target, method: string) {
          return async (args: any) => {
            recorder.calls.push({ delegate, method, args });
            const override = recorder.results[`${delegate.charAt(0).toUpperCase()}${delegate.slice(1)}.${method}`];
            if (override) return override(args);
            if (method === 'findMany' || method === 'groupBy') return [];
            if (method === 'count') return 0;
            if (method.startsWith('find') || method === 'aggregate') return null;
            if (method === 'deleteMany' || method === 'updateMany' || method === 'createMany') return { count: 0 };
            return { id: `${delegate}-synthetic`, ...(args?.data ?? {}) };
          };
        },
      },
    );
  const client: any = new Proxy(
    {},
    {
      get(_target, prop: string) {
        if (prop === '$transaction') return async (callback: (tx: unknown) => unknown) => callback(client);
        if (prop === '$queryRaw' || prop === '$executeRaw') return async () => [];
        if (prop === 'then') return undefined;
        if (!delegates.has(prop)) delegates.set(prop, delegateFor(prop));
        return delegates.get(prop);
      },
    },
  );
  return { prisma: client, disconnectPrisma: async () => undefined };
});

const models: readonly DmmfModel[] = Prisma.dmmf.datamodel.models;
const modelByName = new Map(models.map((model) => [model.name, model]));
const modelByDelegate = new Map(models.map((model) => [model.name.charAt(0).toLowerCase() + model.name.slice(1), model.name]));

const READ_METHODS = ['findMany', 'findFirst', 'findFirstOrThrow', 'findUnique', 'findUniqueOrThrow', 'count', 'aggregate', 'groupBy'];

function collectNested(model: string, args: any, method: string, out: { model: string; method: string }[]) {
  const shape = args?.select ?? args?.include;
  if (!shape || typeof shape !== 'object') return;
  const definition = modelByName.get(model);
  for (const [field, value] of Object.entries(shape)) {
    const relation = definition?.fields.find((candidate) => candidate.name === field && candidate.kind === 'object');
    if (!relation || !value) continue;
    out.push({ model: relation.type, method });
    collectNested(relation.type, value, method, out);
  }
}

/** Recorded calls resolved to Prisma model names, nested selects/includes included. */
function recordedModelCalls() {
  const out: { model: string; method: string }[] = [];
  for (const call of recorder.calls) {
    const model = modelByDelegate.get(call.delegate);
    if (!model) throw new Error(`unknown delegate ${call.delegate}`);
    out.push({ model, method: call.method });
    collectNested(model, call.args, call.method, out);
  }
  return out;
}

beforeEach(() => {
  recorder.calls.length = 0;
  recorder.results = {};
});

const userId = '00000000-0000-0000-0000-0000000000f1';
const email = 'coverage.member@example.test';

describe('privacy coverage registry', () => {
  it('has exactly one decision for every Prisma model', () => {
    const modelNames = models.map((model) => model.name).sort();
    expect(Object.keys(PRIVACY_COVERAGE).sort()).toEqual(modelNames);
    for (const [model, entry] of Object.entries(PRIVACY_COVERAGE)) {
      expect(entry.note.trim().length, `${model} needs a note`).toBeGreaterThan(0);
    }
  });

  it('only claims schema_cascade where schema.prisma declares onDelete: Cascade towards the user', () => {
    for (const [model, entry] of Object.entries(PRIVACY_COVERAGE)) {
      if (entry.deletion !== 'schema_cascade') continue;
      const cascades = modelByName.get(model)!.fields.some(
        (field) =>
          field.kind === 'object' &&
          (field.relationFromFields?.length ?? 0) > 0 &&
          field.relationOnDelete === 'Cascade' &&
          ['user_row', 'schema_cascade'].includes(PRIVACY_COVERAGE[field.type as Prisma.ModelName]?.deletion),
      );
      expect(cascades, `${model} is marked schema_cascade without a cascading relation`).toBe(true);
    }
  });

  it('deletes every model marked explicit (and nothing unmarked) in the self-serve deletion path', async () => {
    recorder.results = {
      'AccountDeletionRequest.findMany': () => [{ id: 'synthetic-request', userId }],
      'AccountDeletionRequest.findUnique': () => ({ userId, status: 'pending', metadata: { deletedIdentityHash: 'h' } }),
      'User.findUnique': () => ({ email }),
      // One match with one date (and no stakes) so the match-scoped deletes run.
      'Match.findMany': () => [{ id: '00000000-0000-0000-0000-0000000000f2' }],
      'DatePlan.findMany': () => [{ id: '00000000-0000-0000-0000-0000000000f3' }],
    };

    expect(await processDueAccountDeletionRequests()).toBe(1);
    const calls = recordedModelCalls();

    const deleted = new Set(
      calls.filter((call) => call.method === 'delete' || call.method === 'deleteMany').map((call) => call.model),
    );
    const explicit = Object.entries(PRIVACY_COVERAGE)
      .filter(([, entry]) => entry.deletion === 'explicit')
      .map(([model]) => model);
    for (const model of explicit) {
      expect(deleted.has(model), `${model} is marked explicit but not deleted`).toBe(true);
    }
    deleted.delete('User');
    expect([...deleted].sort()).toEqual(explicit.sort());
  });

  it('reads every model marked included (and only those) when building the export', async () => {
    const createdJobs: any[] = [];
    recorder.results = {
      'User.findUnique': () => ({
        id: userId,
        email,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        verified: true,
        planStatus: 'inactive',
        membershipActiveUntil: null,
        faceCheckStatus: 'not_started',
        chemistryStatus: 'off',
        chemistryTags: [],
        agentSuggestions: [],
        agentFeedback: [],
        faceCheckAttempts: [],
        riskDecisions: [],
        profile: null,
        intakeDraft: null,
        valuesMap: null,
        preferences: null,
      }),
      'AccountDataExportJob.create': (args) => {
        createdJobs.push(args.data);
        return { id: 'job', status: 'ready', expiresAt: new Date(), downloadToken: 'synthetic' };
      },
    };

    await requestDataExport(userId);
    const calls = recordedModelCalls();

    const read = new Set(calls.filter((call) => READ_METHODS.includes(call.method)).map((call) => call.model));
    const included = Object.entries(PRIVACY_COVERAGE)
      .filter(([, entry]) => entry.export === 'included')
      .map(([model]) => model);
    for (const model of included) {
      expect(read.has(model), `${model} is marked included but never read by the export`).toBe(true);
    }
    expect([...read].sort()).toEqual(included.sort());

    const payload = createdJobs[0].payload;
    for (const key of ['generatedAt', 'communicationPreferences', 'user', 'profile', 'intakeDraft', 'valuesMap', 'preferences', 'agents']) {
      expect(payload).toHaveProperty(key);
    }
    for (const key of [
      'account',
      'profileDetails',
      'conciergeConversations',
      'conciergeSnapshots',
      'matches',
      'messagesSent',
      'matchFeedback',
      'dateFeedback',
      'datePlans',
      'reportsFiled',
      'payments',
      'verification',
      'questionnaire',
      'waitlist',
      'experiments',
      'activityDays',
      'deletionRequests',
      'invitesIssued',
    ]) {
      expect(payload).toHaveProperty(key);
    }
  });
});
