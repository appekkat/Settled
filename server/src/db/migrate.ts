import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { loadConfig } from '../config.js';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));

// Session-level advisory lock so only one migration run can be active.
const LOCK_NAMESPACE = 1304;
const LOCK_KEY = 7;

export interface MigrationFile {
  version: string;
  name: string;
  sql: string;
  checksum: string;
}

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export interface MigrationOptions {
  databaseUrl: string;
  migrationsDir?: string;
  log?: (message: string) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function loadMigrations(migrationsDir: string): Promise<MigrationFile[]> {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const migrations: MigrationFile[] = [];
  const seenVersions = new Set<string>();

  for (const file of files) {
    const match = /^(\d{4})_([a-z0-9_]+)\.sql$/.exec(file);
    const version = match?.[1];
    const name = match?.[2];
    if (!version || !name) {
      throw new Error(
        `Invalid migration filename "${file}". Use NNNN_snake_case.sql (for example 0002_groups.sql).`,
      );
    }
    if (seenVersions.has(version)) {
      throw new Error(`Duplicate migration version "${version}".`);
    }
    seenVersions.add(version);

    const rawSql = await readFile(join(migrationsDir, file), 'utf8');
    // Normalize line endings so checksums are stable across operating systems.
    const sql = rawSql.replace(/\r\n/g, '\n');
    if (!sql.trim()) {
      throw new Error(`Migration "${file}" is empty.`);
    }

    migrations.push({
      version,
      name,
      sql,
      checksum: createHash('sha256').update(sql).digest('hex'),
    });
  }

  return migrations;
}

export async function runMigrations({
  databaseUrl,
  migrationsDir = MIGRATIONS_DIR,
  log = () => undefined,
}: MigrationOptions): Promise<MigrationResult> {
  const migrations = await loadMigrations(migrationsDir);
  const client = new Client({ connectionString: databaseUrl });
  const applied: string[] = [];
  const skipped: string[] = [];
  let lockHeld = false;

  await client.connect();

  try {
    await client.query('SELECT pg_advisory_lock($1, $2)', [LOCK_NAMESPACE, LOCK_KEY]);
    lockHeld = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        name text NOT NULL,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    for (const migration of migrations) {
      const label = `${migration.version}_${migration.name}`;
      const existing = await client.query<{ checksum: string }>(
        'SELECT checksum FROM schema_migrations WHERE version = $1',
        [migration.version],
      );

      if (existing.rows.length > 0) {
        if (existing.rows[0]?.checksum !== migration.checksum) {
          throw new Error(
            `Migration ${label} was changed after it was applied. Add a new migration instead.`,
          );
        }
        skipped.push(label);
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query(
          'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [migration.version, migration.name, migration.checksum],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new Error(`Migration ${label} failed: ${errorMessage(error)}`, {
          cause: error,
        });
      }

      applied.push(label);
      log(`Applied ${label}`);
    }
  } finally {
    if (lockHeld) {
      await client
        .query('SELECT pg_advisory_unlock($1, $2)', [LOCK_NAMESPACE, LOCK_KEY])
        .catch(() => undefined);
    }
    await client.end().catch(() => undefined);
  }

  if (applied.length === 0) {
    log(`No pending migrations. ${skipped.length} already applied.`);
  } else {
    log(`Database is up to date. Applied ${applied.length} migration(s), skipped ${skipped.length}.`);
  }

  return { applied, skipped };
}

async function main(): Promise<void> {
  try {
    const config = loadConfig();
    await runMigrations({
      databaseUrl: config.databaseUrl,
      log: (message) => console.log(message),
    });
  } catch (error) {
    console.error(`Migration failed: ${errorMessage(error)}`);
    process.exitCode = 1;
  }
}

const entryPath = process.argv[1];
const isDirectRun =
  entryPath !== undefined && import.meta.url === pathToFileURL(entryPath).href;

if (isDirectRun) {
  void main();
}
