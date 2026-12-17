import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import * as schema from './schema';
import { seedShowcaseFormIfEmpty } from './seed';

export type DbMode = 'postgres' | 'pglite';
export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

interface DbSingleton {
  mode: DbMode;
  db: AppDatabase;
  pool?: Pool;
  pglite?: PGlite;
  initPromise: Promise<void> | null;
  seedPromise: Promise<void> | null;
  seeded: boolean;
}

const globalForDb = globalThis as typeof globalThis & {
  __scriptformPgDb?: DbSingleton;
};

export const POSTGRES_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS forms (
    id TEXT PRIMARY KEY NOT NULL,
    owner_id TEXT,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    blocks_json TEXT NOT NULL,
    client_script TEXT NOT NULL DEFAULT '',
    server_script TEXT NOT NULL DEFAULT '',
    theme_json TEXT NOT NULL DEFAULT '{}',
    fixtures_json TEXT NOT NULL DEFAULT '[]',
    script_config_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  ALTER TABLE forms ADD COLUMN IF NOT EXISTS owner_id TEXT;
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS theme_json TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS fixtures_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS script_config_json TEXT NOT NULL DEFAULT '{}';

  CREATE INDEX IF NOT EXISTS idx_forms_owner_id
    ON forms(owner_id);

  CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY NOT NULL,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    values_json TEXT NOT NULL,
    server_output_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_submissions_form_id
    ON submissions(form_id);

  CREATE TABLE IF NOT EXISTS script_revisions (
    id TEXT PRIMARY KEY NOT NULL,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    client_script TEXT NOT NULL DEFAULT '',
    server_script TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_script_revisions_form_id
    ON script_revisions(form_id);

  CREATE TABLE IF NOT EXISTS form_kv (
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (form_id, key)
  );

  CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id TEXT PRIMARY KEY NOT NULL,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    submission_id TEXT,
    url TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    signature TEXT NOT NULL,
    status_code INTEGER,
    ok BOOLEAN NOT NULL DEFAULT FALSE,
    attempts INTEGER NOT NULL DEFAULT 1,
    duration_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
    response_preview TEXT,
    error TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_form_id
    ON webhook_deliveries(form_id);
`;

export async function initSchema(
  executeSql: (statement: string) => Promise<void>
): Promise<void> {
  await executeSql(POSTGRES_SCHEMA_SQL);
}

export function getDbMode(): DbMode {
  return process.env.DATABASE_URL?.trim() ? 'postgres' : 'pglite';
}

function resolvePgliteTarget(): string {
  const isTest =
    process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
  const configured = process.env.SCRIPTFORM_PGLITE_DIR?.trim();

  if (configured === ':memory:' || configured === 'memory://') {
    return 'memory://';
  }
  if (configured) {
    const resolved = path.resolve(configured);
    fs.mkdirSync(resolved, { recursive: true });
    return resolved;
  }
  if (isTest) {
    return 'memory://';
  }

  const defaultDir = path.resolve(process.cwd(), 'data', 'pglite');
  fs.mkdirSync(defaultDir, { recursive: true });
  return defaultDir;
}

function shouldUsePostgresSsl(connectionString: string): boolean {
  if (process.env.DATABASE_SSL?.toLowerCase() === 'true') {
    return true;
  }
  if (process.env.DATABASE_SSL?.toLowerCase() === 'false') {
    return false;
  }
  return /[?&]sslmode=(require|verify-ca|verify-full)/i.test(connectionString);
}

function getOrCreateSingleton(): DbSingleton {
  if (globalForDb.__scriptformPgDb) {
    return globalForDb.__scriptformPgDb;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (databaseUrl) {
    const pool = new Pool({
      connectionString: databaseUrl,
      max: Number(process.env.DATABASE_POOL_MAX ?? 10) || 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl: shouldUsePostgresSsl(databaseUrl)
        ? { rejectUnauthorized: false }
        : undefined,
    });

    const db = drizzlePg(pool, { schema }) as unknown as AppDatabase;
    const singleton: DbSingleton = {
      mode: 'postgres',
      db,
      pool,
      initPromise: null,
      seedPromise: null,
      seeded: false,
    };
    globalForDb.__scriptformPgDb = singleton;
    return singleton;
  }

  const pgliteTarget = resolvePgliteTarget();
  const pglite = new PGlite(pgliteTarget);
  const db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
  const singleton: DbSingleton = {
    mode: 'pglite',
    db,
    pglite,
    initPromise: null,
    seedPromise: null,
    seeded: false,
  };
  globalForDb.__scriptformPgDb = singleton;
  return singleton;
}

export async function ensureInitialized(): Promise<AppDatabase> {
  const singleton = getOrCreateSingleton();

  if (!singleton.initPromise) {
    singleton.initPromise = (async () => {
      await initSchema(async (statement) => {
        if (singleton.mode === 'postgres' && singleton.pool) {
          await singleton.pool.query(statement);
        } else if (singleton.pglite) {
          await singleton.pglite.exec(statement);
        }
      });
    })().catch((err) => {
      singleton.initPromise = null;
      throw err;
    });
  }

  await singleton.initPromise;
  return singleton.db;
}

export async function ensureSeeded(): Promise<AppDatabase> {
  const singleton = getOrCreateSingleton();
  const db = await ensureInitialized();

  if (singleton.seeded) {
    return db;
  }

  if (!singleton.seedPromise) {
    singleton.seedPromise = (async () => {
      await seedShowcaseFormIfEmpty(db);
      singleton.seeded = true;
    })().catch((err) => {
      singleton.seedPromise = null;
      throw err;
    });
  }

  await singleton.seedPromise;
  return db;
}

export async function checkDatabaseHealth(): Promise<{
  ok: boolean;
  mode: DbMode;
  latencyMs: number;
  error?: string;
}> {
  const start = performance.now();
  const mode = getDbMode();
  try {
    const db = await ensureInitialized();
    await db.execute(sql`SELECT 1`);
    return {
      ok: true,
      mode,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
    };
  } catch (err) {
    return {
      ok: false,
      mode,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      error: err instanceof Error ? err.message : 'Database health check failed',
    };
  }
}
