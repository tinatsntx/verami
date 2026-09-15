import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';

type CommandResult = {
  status: number | null;
  stdout?: string;
  stderr?: string;
};

type DatabaseState =
  | { kind: 'empty' }
  | { kind: 'managed' }
  | {
      kind: 'unmanaged';
      applicationObjects?: Array<{ objectKind: string; objectName: string }>;
    };

type StartupDependencies = {
  runCommand: (command: string, args: string[]) => CommandResult;
  startServerCommand: () => void;
  exitProcess: (code?: number) => void;
  inspectState: () => Promise<DatabaseState>;
  baselineDatabase: (dependencies: {
    inspectState: () => Promise<DatabaseState>;
    migrationNames: string[];
    runCommand: (command: string, args: string[]) => CommandResult;
  }) => Promise<void>;
  migrationNames: string[];
};

type StartupScript = {
  runStartup: (dependencies: StartupDependencies) => Promise<boolean>;
};

type BootstrapScript = {
  baselineEmptyDatabase: (dependencies: {
    inspectState: () => Promise<DatabaseState>;
    migrationNames: string[];
    runCommand: (command: string, args: string[]) => CommandResult;
  }) => Promise<void>;
  buildAtomicBaselineSql: (input: { currentSchemaSql: string; migrationNames: string[] }) => string;
};

const { runStartup } = require('../../scripts/start-server.cjs') as StartupScript;
const { baselineEmptyDatabase, buildAtomicBaselineSql } =
  require('../../scripts/database-bootstrap.cjs') as BootstrapScript;

function startupDependencies(overrides: Partial<StartupDependencies> = {}): StartupDependencies {
  return {
    runCommand: vi.fn().mockReturnValue({ status: 0 }),
    startServerCommand: vi.fn(),
    exitProcess: vi.fn(),
    inspectState: vi.fn().mockResolvedValue({ kind: 'managed' }),
    baselineDatabase: vi.fn().mockResolvedValue(undefined),
    migrationNames: ['20250101000000_initial', '20250201000000_next'],
    ...overrides,
  };
}

describe('backend startup migration gate', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('delegates an established database directly to prisma migrate deploy', async () => {
    const dependencies = startupDependencies();

    await expect(runStartup(dependencies)).resolves.toBe(true);
    expect(dependencies.runCommand).toHaveBeenCalledOnce();
    expect(dependencies.runCommand).toHaveBeenCalledWith(expect.stringMatching(/^npx(?:\.cmd)?$/), [
      'prisma',
      'migrate',
      'deploy',
    ]);
    expect(dependencies.baselineDatabase).not.toHaveBeenCalled();
    expect(dependencies.startServerCommand).toHaveBeenCalledOnce();
    expect(dependencies.exitProcess).not.toHaveBeenCalled();
  });

  it('runs the migrated server in the original process and delivers shutdown signals', async () => {
    const fixture = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'verami-startup-process-')));
    fs.mkdirSync(path.join(fixture, 'scripts'));
    fs.mkdirSync(path.join(fixture, 'dist'));
    fs.copyFileSync(path.resolve(__dirname, '../../scripts/start-server.cjs'), path.join(fixture, 'scripts/start-server.cjs'));
    fs.writeFileSync(path.join(fixture, 'scripts/database-bootstrap.cjs'),
      `module.exports = require(${JSON.stringify(path.resolve(__dirname, '../../scripts/database-bootstrap.cjs'))});`);
    fs.writeFileSync(path.join(fixture, 'dist/server.js'), String.raw`
      process.stdout.write(JSON.stringify({ server: process.pid, cwd: process.cwd() }) + '\n');
      process.on('SIGTERM', () => { process.stdout.write('stopped\n'); process.exit(0); });
      setTimeout(() => process.exit(1), 5000);
    `);
    const child = spawn(process.execPath, ['-e', String.raw`
      const { runStartup } = require(${JSON.stringify(path.join(fixture, 'scripts/start-server.cjs'))});
      process.stdout.write(JSON.stringify({ bootstrap: process.pid }) + '\n');
      void runStartup({ inspectState: async () => ({ kind: 'managed' }),
        runCommand: () => ({ status: 0 }), migrationNames: [] });
    `], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let errors = '';
    child.stdout.on('data', (chunk) => { output += chunk.toString(); });
    child.stderr.on('data', (chunk) => { errors += chunk.toString(); });
    const exited = new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    try {
      await vi.waitFor(() => expect(output, errors).toContain('"server"'), { timeout: 3000 });
      const [bootstrap, server] = output.trim().split('\n').map((line) => JSON.parse(line));
      expect(server.server).toBe(bootstrap.bootstrap);
      expect(server.cwd).toBe(fixture);
      child.kill('SIGTERM');
      await expect(exited).resolves.toEqual({ code: 0, signal: null });
      expect(output).toContain('stopped');
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await exited;
      fs.rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('baselines a provably empty database before the required migrate deploy gate', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const dependencies = startupDependencies({
      inspectState: vi.fn().mockResolvedValue({ kind: 'empty' }),
    });

    await expect(runStartup(dependencies)).resolves.toBe(true);
    expect(dependencies.baselineDatabase).toHaveBeenCalledOnce();
    expect(dependencies.baselineDatabase).toHaveBeenCalledWith({
      inspectState: dependencies.inspectState,
      migrationNames: dependencies.migrationNames,
      runCommand: dependencies.runCommand,
    });
    expect(dependencies.runCommand).toHaveBeenCalledWith(expect.stringMatching(/^npx(?:\.cmd)?$/), [
      'prisma',
      'migrate',
      'deploy',
    ]);
    expect(dependencies.startServerCommand).toHaveBeenCalledOnce();
  });

  it('fails closed on any nonempty database without Prisma migration history', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const dependencies = startupDependencies({
      inspectState: vi.fn().mockResolvedValue({
        kind: 'unmanaged',
        applicationObjects: [{ objectKind: 'relation', objectName: 'users' }],
      }),
    });

    await expect(runStartup(dependencies)).resolves.toBe(false);
    expect(dependencies.runCommand).not.toHaveBeenCalled();
    expect(dependencies.baselineDatabase).not.toHaveBeenCalled();
    expect(dependencies.startServerCommand).not.toHaveBeenCalled();
    expect(dependencies.exitProcess).toHaveBeenCalledOnce();
    expect(dependencies.exitProcess).toHaveBeenCalledWith(1);
  });

  it('fails closed when Prisma reports failed or partial migration history', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const dependencies = startupDependencies({
      runCommand: vi.fn().mockReturnValue({
        status: 1,
        stderr: 'Error: P3009 failed migrations found in the target database',
      }),
    });

    await expect(runStartup(dependencies)).resolves.toBe(false);
    expect(dependencies.runCommand).toHaveBeenCalledOnce();
    expect(dependencies.baselineDatabase).not.toHaveBeenCalled();
    expect(dependencies.startServerCommand).not.toHaveBeenCalled();
    expect(dependencies.exitProcess).toHaveBeenCalledWith(1);
  });

  it('fails closed when database inspection errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const dependencies = startupDependencies({
      inspectState: vi.fn().mockRejectedValue(new Error('connection refused')),
    });

    await expect(runStartup(dependencies)).resolves.toBe(false);
    expect(dependencies.runCommand).not.toHaveBeenCalled();
    expect(dependencies.startServerCommand).not.toHaveBeenCalled();
    expect(dependencies.exitProcess).toHaveBeenCalledWith(1);
  });

  it('fails closed when empty-database baselining errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const dependencies = startupDependencies({
      inspectState: vi.fn().mockResolvedValue({ kind: 'empty' }),
      baselineDatabase: vi.fn().mockRejectedValue(new Error('schema apply failed')),
    });

    await expect(runStartup(dependencies)).resolves.toBe(false);
    expect(dependencies.runCommand).not.toHaveBeenCalled();
    expect(dependencies.startServerCommand).not.toHaveBeenCalled();
    expect(dependencies.exitProcess).toHaveBeenCalledWith(1);
  });

  it('fails closed when the migration process has no exit status', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const dependencies = startupDependencies({
      runCommand: vi.fn().mockReturnValue({ status: null }),
    });

    await expect(runStartup(dependencies)).resolves.toBe(false);
    expect(dependencies.startServerCommand).not.toHaveBeenCalled();
    expect(dependencies.exitProcess).toHaveBeenCalledWith(1);
  });
});

describe('empty database baseline', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rechecks emptiness and atomically applies schema plus migration history', async () => {
    const inspectState = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'empty' })
      .mockResolvedValueOnce({ kind: 'managed' });
    let executedBaselineSql = '';
    const runCommand = vi.fn().mockImplementation((_command: string, args: string[]) => {
      if (args.includes('--output')) {
        fs.writeFileSync(
          args[args.indexOf('--output') + 1],
          'CREATE TABLE "proof" ("id" INTEGER);',
        );
      }
      if (args.includes('--file') && args.includes('execute')) {
        executedBaselineSql = fs.readFileSync(args[args.indexOf('--file') + 1], 'utf8');
      }
      return { status: 0 };
    });
    const migrationNames = ['20260807120000_durable_intake_drafts'];

    await expect(
      baselineEmptyDatabase({
        inspectState,
        migrationNames,
        runCommand,
      }),
    ).resolves.toBeUndefined();

    expect(inspectState).toHaveBeenCalledTimes(2);
    expect(runCommand).toHaveBeenCalledTimes(2);

    const diffCall = runCommand.mock.calls[0];
    const executeCall = runCommand.mock.calls[1];
    expect(diffCall[0]).toMatch(/^npx(?:\.cmd)?$/);
    expect(diffCall[1].slice(0, 6)).toEqual([
      'prisma',
      'migrate',
      'diff',
      '--from-empty',
      '--to-schema-datamodel',
      'prisma/schema.prisma',
    ]);
    const outputIndex = diffCall[1].indexOf('--output');
    expect(outputIndex).toBeGreaterThan(0);
    expect(executeCall[0]).toMatch(/^npx(?:\.cmd)?$/);
    expect(executeCall[1].slice(0, 5)).toEqual([
      'prisma',
      'db',
      'execute',
      '--schema',
      'prisma/schema.prisma',
    ]);
    expect(executeCall[1][5]).toBe('--file');
    expect(executeCall[1][6]).not.toBe(diffCall[1][outputIndex + 1]);
    expect(executedBaselineSql).toContain('BEGIN;');
    expect(executedBaselineSql).toContain('pg_advisory_xact_lock');
    expect(executedBaselineSql).toContain('VERAMI_EMPTY_BOOTSTRAP_SCHEMA_NOT_EMPTY');
    expect(executedBaselineSql).toContain('CREATE TABLE "proof"');
    expect(executedBaselineSql).toContain('CREATE TABLE "_prisma_migrations"');
    expect(executedBaselineSql).toContain(migrationNames[0]);
    expect(executedBaselineSql).toContain('COMMIT;');
  });

  it('includes every migration-only database artifact in the atomic baseline', () => {
    const baselineSql = buildAtomicBaselineSql({
      currentSchemaSql: 'CREATE TABLE "schema_proof" ("id" INTEGER);',
      migrationNames: ['20260807120000_durable_intake_drafts'],
    });

    expect(baselineSql).toContain('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    expect(baselineSql).toContain('set_account_deletion_updated_at()');
    expect(baselineSql).toContain('trg_account_deletion_requests_updated_at');
    expect(baselineSql).toContain('trg_account_data_export_jobs_updated_at');
    expect(baselineSql).toContain('CREATE TABLE IF NOT EXISTS "user_match_metrics"');
    expect(baselineSql).toContain('CREATE TABLE IF NOT EXISTS "match_system_kpi_daily"');
    expect(baselineSql).toContain('ADD COLUMN IF NOT EXISTS "date_stake_authorizations"');
    expect(baselineSql).toContain('ADD COLUMN IF NOT EXISTS "no_show_or_failed_dates"');
  });

  it('keeps the migration-only artifact allowlist synchronized with raw migration SQL', () => {
    const migrationsRoot = path.resolve(__dirname, '../../prisma/migrations');
    const migrationOnlyStatements = fs
      .readdirSync(migrationsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        const sqlFile = path.join(migrationsRoot, entry.name, 'migration.sql');
        if (!fs.existsSync(sqlFile)) return [];
        const sql = fs.readFileSync(sqlFile, 'utf8');
        return [
          ...sql.matchAll(
            /CREATE\s+(?:OR\s+REPLACE\s+)?(EXTENSION|FUNCTION|TRIGGER|VIEW|MATERIALIZED\s+VIEW|POLICY|PROCEDURE)\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-zA-Z0-9_-]+)"?/gi,
          ),
        ].map((match) => `${match[1].toUpperCase()}:${match[2]}`);
      })
      .sort();

    expect(migrationOnlyStatements).toEqual([
      'EXTENSION:uuid-ossp',
      'FUNCTION:set_account_deletion_updated_at',
      'TRIGGER:trg_account_data_export_jobs_updated_at',
      'TRIGGER:trg_account_deletion_requests_updated_at',
    ]);
  });

  it('treats a concurrent atomic baseline as success after the locked execute loses the race', async () => {
    const inspectState = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'empty' })
      .mockResolvedValueOnce({ kind: 'managed' });
    const runCommand = vi.fn().mockImplementation((_command: string, args: string[]) => {
      if (args.includes('--output')) {
        fs.writeFileSync(
          args[args.indexOf('--output') + 1],
          'CREATE TABLE "proof" ("id" INTEGER);',
        );
        return { status: 0 };
      }
      return { status: 1 };
    });

    await expect(
      baselineEmptyDatabase({
        inspectState,
        migrationNames: ['20260807120000_durable_intake_drafts'],
        runCommand,
      }),
    ).resolves.toBeUndefined();
  });

  it('does nothing if another startup established migration history first', async () => {
    const runCommand = vi.fn();

    await expect(
      baselineEmptyDatabase({
        inspectState: vi.fn().mockResolvedValue({ kind: 'managed' }),
        migrationNames: ['20250101000000_initial'],
        runCommand,
      }),
    ).resolves.toBeUndefined();

    expect(runCommand).not.toHaveBeenCalled();
  });

  it('refuses a nonempty recheck before applying any schema command', async () => {
    const runCommand = vi.fn();

    await expect(
      baselineEmptyDatabase({
        inspectState: vi.fn().mockResolvedValue({
          kind: 'unmanaged',
          applicationObjects: [{ objectKind: 'relation', objectName: 'users' }],
        }),
        migrationNames: ['20250101000000_initial'],
        runCommand,
      }),
    ).rejects.toThrow('became nonempty');

    expect(runCommand).not.toHaveBeenCalled();
  });

  it('fails if the atomic schema command fails and no concurrent history appears', async () => {
    const runCommand = vi.fn().mockImplementation((_command: string, args: string[]) => {
      if (args.includes('--output')) {
        fs.writeFileSync(
          args[args.indexOf('--output') + 1],
          'CREATE TABLE "proof" ("id" INTEGER);',
        );
        return { status: 0 };
      }
      return { status: 2 };
    });
    const inspectState = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'empty' })
      .mockResolvedValueOnce({ kind: 'unmanaged' });

    await expect(
      baselineEmptyDatabase({
        inspectState,
        migrationNames: ['20260807120000_durable_intake_drafts'],
        runCommand,
      }),
    ).rejects.toThrow('prisma db execute');
  });

  it('rejects a generated schema transaction wrapper that could release the bootstrap lock', async () => {
    const runCommand = vi.fn().mockImplementation((_command: string, args: string[]) => {
      if (args.includes('--output')) {
        fs.writeFileSync(
          args[args.indexOf('--output') + 1],
          'BEGIN;\nCREATE TABLE "proof" ("id" INTEGER);\nCOMMIT;',
        );
      }
      return { status: 0 };
    });

    await expect(
      baselineEmptyDatabase({
        inspectState: vi.fn().mockResolvedValue({ kind: 'empty' }),
        migrationNames: ['20260807120000_durable_intake_drafts'],
        runCommand,
      }),
    ).rejects.toThrow('transaction wrapper');
    expect(runCommand).toHaveBeenCalledOnce();
  });

  it('refuses to create a schema without migration files to baseline', async () => {
    const runCommand = vi.fn();

    await expect(
      baselineEmptyDatabase({
        inspectState: vi.fn().mockResolvedValue({ kind: 'empty' }),
        migrationNames: [],
        runCommand,
      }),
    ).rejects.toThrow('No Prisma migrations');
    expect(runCommand).not.toHaveBeenCalled();
  });
});
