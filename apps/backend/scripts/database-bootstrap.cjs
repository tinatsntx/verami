const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const schemaPath = 'prisma/schema.prisma';
const migrationsPath = path.join(projectRoot, 'prisma', 'migrations');
const npxCommand = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function createPrismaClient() {
  const { PrismaClient } = require('../prisma/generated/client');
  return new PrismaClient();
}

function listMigrationNames() {
  return fs
    .readdirSync(migrationsPath, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        fs.existsSync(path.join(migrationsPath, entry.name, 'migration.sql')),
    )
    .map((entry) => entry.name)
    .sort();
}

const PUBLIC_SCHEMA_APPLICATION_OBJECTS_SQL = `
WITH RECURSIVE extension_objects(class_id, object_id) AS (
  SELECT dependency.classid, dependency.objid
  FROM pg_depend dependency
  WHERE dependency.refclassid = 'pg_extension'::regclass
    AND dependency.deptype = 'e'

  UNION

  SELECT dependency.classid, dependency.objid
  FROM pg_depend dependency
  JOIN extension_objects parent
    ON parent.class_id = dependency.refclassid
   AND parent.object_id = dependency.refobjid
  WHERE dependency.deptype IN ('a', 'i')
),
candidate_objects AS (
  SELECT 'relation'::text AS object_kind,
         c.relname::text AS object_name,
         'pg_class'::regclass::oid AS class_id,
         c.oid AS object_id
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'

  UNION ALL

  SELECT 'type'::text,
         t.typname::text,
         'pg_type'::regclass::oid,
         t.oid
  FROM pg_type t
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public'
    AND t.typrelid = 0
    AND t.typelem = 0

  UNION ALL

  SELECT 'routine'::text,
         p.proname::text,
         'pg_proc'::regclass::oid,
         p.oid
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'

  UNION ALL

  SELECT 'operator'::text,
         o.oprname::text,
         'pg_operator'::regclass::oid,
         o.oid
  FROM pg_operator o
  JOIN pg_namespace n ON n.oid = o.oprnamespace
  WHERE n.nspname = 'public'

  UNION ALL

  SELECT 'collation'::text,
         c.collname::text,
         'pg_collation'::regclass::oid,
         c.oid
  FROM pg_collation c
  JOIN pg_namespace n ON n.oid = c.collnamespace
  WHERE n.nspname = 'public'

  UNION ALL

  SELECT 'conversion'::text,
         c.conname::text,
         'pg_conversion'::regclass::oid,
         c.oid
  FROM pg_conversion c
  JOIN pg_namespace n ON n.oid = c.connamespace
  WHERE n.nspname = 'public'
),
application_objects AS (
  SELECT candidate.object_kind, candidate.object_name
  FROM candidate_objects candidate
  WHERE NOT EXISTS (
    SELECT 1
    FROM extension_objects extension_object
    WHERE extension_object.class_id = candidate.class_id
      AND extension_object.object_id = candidate.object_id
  )
)
SELECT object_kind AS "objectKind", object_name AS "objectName"
FROM application_objects
ORDER BY object_kind, object_name
LIMIT 20
`;

async function inspectDatabaseState({ prismaFactory = createPrismaClient } = {}) {
  const prisma = prismaFactory();

  try {
    const schemaRows = await prisma.$queryRawUnsafe(
      `SELECT current_schema()::text AS "schemaName"`,
    );
    const schemaName = schemaRows[0]?.schemaName;
    if (schemaName !== 'public') {
      throw new Error(
        `DATABASE_URL resolved to schema '${schemaName ?? 'unknown'}'; empty bootstrap is restricted to public.`,
      );
    }

    const historyRows = await prisma.$queryRawUnsafe(`
      SELECT EXISTS (
        SELECT 1
        FROM pg_class relation
        JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
        WHERE namespace.nspname = 'public'
          AND relation.relname = '_prisma_migrations'
          AND relation.relkind IN ('r', 'p')
      ) AS "hasMigrationHistory"
    `);

    if (historyRows[0]?.hasMigrationHistory === true) {
      return { kind: 'managed' };
    }

    const applicationObjects = await prisma.$queryRawUnsafe(PUBLIC_SCHEMA_APPLICATION_OBJECTS_SQL);
    if (applicationObjects.length === 0) {
      return { kind: 'empty' };
    }

    return {
      kind: 'unmanaged',
      applicationObjects,
    };
  } finally {
    await prisma.$disconnect();
  }
}

function formatCommandFailure(label, result) {
  const status = Number.isInteger(result?.status) ? result.status : 'unknown';
  return new Error(`${label} failed (exit ${status}).`);
}

const MIGRATION_ONLY_SCHEMA_SQL = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

${fs.readFileSync(path.join(migrationsPath, '20260915005500_restore_match_metrics_projections', 'migration.sql'), 'utf8')}

CREATE OR REPLACE FUNCTION set_account_deletion_updated_at()
RETURNS TRIGGER AS $trigger$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$trigger$ LANGUAGE plpgsql;

CREATE TRIGGER trg_account_deletion_requests_updated_at
BEFORE UPDATE ON "account_deletion_requests"
FOR EACH ROW EXECUTE PROCEDURE set_account_deletion_updated_at();

CREATE TRIGGER trg_account_data_export_jobs_updated_at
BEFORE UPDATE ON "account_data_export_jobs"
FOR EACH ROW EXECUTE PROCEDURE set_account_deletion_updated_at();
`;

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function migrationHistorySql(migrationNames) {
  const rows = migrationNames.map((migrationName) => {
    if (!/^[a-zA-Z0-9_]+$/.test(migrationName)) {
      throw new Error(`Unsafe migration directory name '${migrationName}'.`);
    }
    const migrationSql = fs.readFileSync(path.join(migrationsPath, migrationName, 'migration.sql'));
    const checksum = crypto.createHash('sha256').update(migrationSql).digest('hex');
    return `(${sqlLiteral(crypto.randomUUID())}, ${sqlLiteral(checksum)}, CURRENT_TIMESTAMP, ${sqlLiteral(migrationName)}, NULL, NULL, CURRENT_TIMESTAMP, 1)`;
  });

  return `
CREATE TABLE "_prisma_migrations" (
  "id" VARCHAR(36) PRIMARY KEY NOT NULL,
  "checksum" VARCHAR(64) NOT NULL,
  "finished_at" TIMESTAMPTZ,
  "migration_name" VARCHAR(255) NOT NULL,
  "logs" TEXT,
  "rolled_back_at" TIMESTAMPTZ,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0
);

INSERT INTO "_prisma_migrations" (
  "id", "checksum", "finished_at", "migration_name", "logs",
  "rolled_back_at", "started_at", "applied_steps_count"
) VALUES
${rows.join(',\n')};
`;
}

const EMPTY_SCHEMA_GUARD_SQL = `
DO $empty_schema_guard$
BEGIN
  IF EXISTS (
    ${PUBLIC_SCHEMA_APPLICATION_OBJECTS_SQL.replace(
      /SELECT object_kind[\s\S]*$/,
      'SELECT 1 FROM application_objects LIMIT 1',
    )}
  ) THEN
    RAISE EXCEPTION 'VERAMI_EMPTY_BOOTSTRAP_SCHEMA_NOT_EMPTY';
  END IF;
END;
$empty_schema_guard$;
`;

function buildAtomicBaselineSql({ currentSchemaSql, migrationNames }) {
  return `
BEGIN;
SELECT pg_advisory_xact_lock(86260621420260807::bigint);
${EMPTY_SCHEMA_GUARD_SQL}
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;
${currentSchemaSql}
${MIGRATION_ONLY_SCHEMA_SQL}
${migrationHistorySql(migrationNames)}
COMMIT;
`;
}

function applyCurrentSchema({ runCommand, migrationNames }) {
  const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'verami-prisma-baseline-'));
  const schemaSqlFile = path.join(tempDirectory, 'current-schema.sql');
  const baselineSqlFile = path.join(tempDirectory, 'atomic-baseline.sql');

  try {
    const diffResult = runCommand(npxCommand, [
      'prisma',
      'migrate',
      'diff',
      '--from-empty',
      '--to-schema-datamodel',
      schemaPath,
      '--script',
      '--output',
      schemaSqlFile,
    ]);
    if (diffResult.status !== 0) {
      throw formatCommandFailure('prisma migrate diff', diffResult);
    }

    const currentSchemaSql = fs.readFileSync(schemaSqlFile, 'utf8');
    if (/^\s*(?:BEGIN|COMMIT|START\s+TRANSACTION)\s*;/im.test(currentSchemaSql)) {
      throw new Error(
        'Prisma schema diff unexpectedly contained a transaction wrapper; refusing to weaken the atomic bootstrap lock.',
      );
    }
    fs.writeFileSync(
      baselineSqlFile,
      buildAtomicBaselineSql({ currentSchemaSql, migrationNames }),
      'utf8',
    );

    const executeResult = runCommand(npxCommand, [
      'prisma',
      'db',
      'execute',
      '--schema',
      schemaPath,
      '--file',
      baselineSqlFile,
    ]);
    if (executeResult.status !== 0) {
      throw formatCommandFailure('prisma db execute', executeResult);
    }
  } finally {
    fs.rmSync(tempDirectory, { recursive: true, force: true });
  }
}

async function baselineEmptyDatabase({
  inspectState = inspectDatabaseState,
  migrationNames,
  runCommand,
}) {
  const resolvedMigrationNames = migrationNames ?? listMigrationNames();
  if (resolvedMigrationNames.length === 0) {
    throw new Error('No Prisma migrations were found; refusing to create an untracked schema.');
  }

  const recheckedState = await inspectState();
  if (recheckedState.kind === 'managed') {
    return;
  }
  if (recheckedState.kind !== 'empty') {
    throw new Error(
      'Public schema became nonempty before bootstrap and has no Prisma migration history.',
    );
  }

  try {
    applyCurrentSchema({ runCommand, migrationNames: resolvedMigrationNames });
  } catch (error) {
    const concurrentState = await inspectState();
    if (concurrentState.kind === 'managed') {
      return;
    }
    throw error;
  }

  const completedState = await inspectState();
  if (completedState.kind !== 'managed') {
    throw new Error('Atomic baseline completed without establishing Prisma migration history.');
  }
}

module.exports = {
  applyCurrentSchema,
  baselineEmptyDatabase,
  buildAtomicBaselineSql,
  inspectDatabaseState,
  listMigrationNames,
  migrationHistorySql,
};
