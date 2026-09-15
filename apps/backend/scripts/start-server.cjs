#!/usr/bin/env node

const { spawnSync } = require('node:child_process');
const path = require('node:path');
const {
  baselineEmptyDatabase,
  inspectDatabaseState,
  listMigrationNames,
} = require('./database-bootstrap.cjs');

const projectRoot = path.resolve(__dirname, '..');
const npxCommand = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function run(command, args) {
  const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : command;
  const executableArgs = process.platform === 'win32' ? ['/d', '/s', '/c', command, ...args] : args;
  const result = spawnSync(executable, executableArgs, {
    cwd: projectRoot,
    stdio: 'pipe',
    encoding: 'utf8',
    env: process.env,
  });

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }

  return result;
}

function startServer() {
  // Migrations have finished and their database client is disconnected. Run the
  // server in this process instead of retaining an idle Node supervisor beside
  // it; this also delivers container shutdown signals directly to the server.
  process.chdir(projectRoot);
  require(path.join(projectRoot, 'dist/server.js'));
}

function normalizeFailureCode(status) {
  return Number.isInteger(status) && status > 0 ? status : 1;
}

function describeUnmanagedState(state) {
  const objects = (state.applicationObjects ?? [])
    .slice(0, 5)
    .map((entry) => `${entry.objectKind}:${entry.objectName}`)
    .join(', ');
  return objects ? ` Detected: ${objects}.` : '';
}

async function runStartup({
  runCommand = run,
  startServerCommand = startServer,
  exitProcess = process.exit,
  inspectState = inspectDatabaseState,
  baselineDatabase = baselineEmptyDatabase,
  migrationNames,
} = {}) {
  try {
    const resolvedMigrationNames = migrationNames ?? listMigrationNames();
    const state = await inspectState();
    if (state.kind === 'unmanaged') {
      throw new Error(
        `Public schema is nonempty but has no _prisma_migrations table; refusing to infer or overwrite migration history.${describeUnmanagedState(state)}`,
      );
    }
    if (state.kind === 'empty') {
      console.warn(
        '[startup] public application schema is empty; creating the current schema and baselining migration history.',
      );
      await baselineDatabase({
        inspectState,
        migrationNames: resolvedMigrationNames,
        runCommand,
      });
    }

    const migrateResult = runCommand(npxCommand, ['prisma', 'migrate', 'deploy']);
    if (migrateResult.status !== 0) {
      const failureCode = normalizeFailureCode(migrateResult.status);
      console.error(
        `[startup] prisma migrate deploy failed (exit ${failureCode}); refusing to start against an unapplied or failed schema.`,
      );
      exitProcess(failureCode);
      return false;
    }

    startServerCommand();
    return true;
  } catch (error) {
    console.error(
      `[startup] database migration gate failed; refusing to start. ${error?.message ?? error}`,
    );
    exitProcess(1);
    return false;
  }
}

if (require.main === module) {
  void runStartup();
}

module.exports = {
  normalizeFailureCode,
  runStartup,
};
