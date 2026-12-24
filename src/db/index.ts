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
  __perguntaPgDb?: DbSingleton;
};

export const POSTGRES_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS forms (
    id TEXT PRIMARY KEY NOT NULL,
    owner_id TEXT,
    workspace_id TEXT,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    blocks_json TEXT NOT NULL,
    client_script TEXT NOT NULL DEFAULT '',
    server_script TEXT NOT NULL DEFAULT '',
    theme_json TEXT NOT NULL DEFAULT '{}',
    fixtures_json TEXT NOT NULL DEFAULT '[]',
    script_config_json TEXT NOT NULL DEFAULT '{}',
    email_config_json TEXT NOT NULL DEFAULT '{}',
    published_snapshot_json TEXT,
    published_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  ALTER TABLE forms ADD COLUMN IF NOT EXISTS owner_id TEXT;
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS workspace_id TEXT;
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS theme_json TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS fixtures_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS script_config_json TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS email_config_json TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS published_snapshot_json TEXT;
  ALTER TABLE forms ADD COLUMN IF NOT EXISTS published_at TEXT;

  CREATE INDEX IF NOT EXISTS idx_forms_owner_id
    ON forms(owner_id);
  CREATE INDEX IF NOT EXISTS idx_forms_workspace_id
    ON forms(workspace_id);

  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    owner_id TEXT NOT NULL,
    secrets_json TEXT NOT NULL DEFAULT '{}',
    plan TEXT NOT NULL DEFAULT 'free',
    subscription_status TEXT,
    stripe_customer_id TEXT,
    stripe_subscription_id TEXT,
    billing_current_period_end TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS secrets_json TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS plan TEXT NOT NULL DEFAULT 'free';
  ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS subscription_status TEXT;
  ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
  ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
  ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS billing_current_period_end TEXT;

  CREATE INDEX IF NOT EXISTS idx_workspaces_owner_id
    ON workspaces(owner_id);
  CREATE INDEX IF NOT EXISTS idx_workspaces_stripe_customer_id
    ON workspaces(stripe_customer_id);
  CREATE INDEX IF NOT EXISTS idx_workspaces_stripe_subscription_id
    ON workspaces(stripe_subscription_id);

  CREATE TABLE IF NOT EXISTS workspace_members (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'editor',
    invite_token TEXT,
    created_at TEXT NOT NULL
  );

  ALTER TABLE workspace_members ADD COLUMN IF NOT EXISTS invite_token TEXT;

  CREATE INDEX IF NOT EXISTS idx_workspace_members_workspace_id
    ON workspace_members(workspace_id);
  CREATE INDEX IF NOT EXISTS idx_workspace_members_user_id
    ON workspace_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_workspace_members_email
    ON workspace_members(email);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_members_unique_email
    ON workspace_members(workspace_id, email);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_members_invite_token
    ON workspace_members(invite_token) WHERE invite_token IS NOT NULL;

  CREATE TABLE IF NOT EXISTS processed_stripe_events (
    event_id TEXT PRIMARY KEY NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS api_tokens (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    token_prefix TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    last_used_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id
    ON api_tokens(user_id);

  CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY NOT NULL,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    values_json TEXT NOT NULL,
    server_output_json TEXT,
    payment_status TEXT,
    payment_provider TEXT,
    payment_external_id TEXT,
    payment_amount_cents INTEGER,
    payment_currency TEXT,
    payment_checkout_url TEXT,
    payment_reservation_json TEXT,
    created_at TEXT NOT NULL
  );

  ALTER TABLE submissions ADD COLUMN IF NOT EXISTS payment_status TEXT;
  ALTER TABLE submissions ADD COLUMN IF NOT EXISTS payment_provider TEXT;
  ALTER TABLE submissions ADD COLUMN IF NOT EXISTS payment_external_id TEXT;
  ALTER TABLE submissions ADD COLUMN IF NOT EXISTS payment_amount_cents INTEGER;
  ALTER TABLE submissions ADD COLUMN IF NOT EXISTS payment_currency TEXT;
  ALTER TABLE submissions ADD COLUMN IF NOT EXISTS payment_checkout_url TEXT;
  ALTER TABLE submissions ADD COLUMN IF NOT EXISTS payment_reservation_json TEXT;

  CREATE INDEX IF NOT EXISTS idx_submissions_form_id
    ON submissions(form_id);
  CREATE INDEX IF NOT EXISTS idx_submissions_payment_external_id
    ON submissions(payment_external_id);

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

  CREATE TABLE IF NOT EXISTS email_deliveries (
    id TEXT PRIMARY KEY NOT NULL,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    submission_id TEXT,
    kind TEXT NOT NULL,
    provider TEXT NOT NULL,
    to_address TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_text TEXT NOT NULL DEFAULT '',
    ok BOOLEAN NOT NULL DEFAULT FALSE,
    status_code INTEGER,
    provider_message_id TEXT,
    error TEXT,
    attempts INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_email_deliveries_form_id
    ON email_deliveries(form_id);

  CREATE TABLE IF NOT EXISTS "user" (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    image TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS "session" (
    id TEXT PRIMARY KEY NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    token TEXT NOT NULL UNIQUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ip_address TEXT,
    user_agent TEXT,
    user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_session_user_id
    ON "session"(user_id);

  CREATE TABLE IF NOT EXISTS "account" (
    id TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    access_token TEXT,
    refresh_token TEXT,
    id_token TEXT,
    access_token_expires_at TIMESTAMP,
    refresh_token_expires_at TIMESTAMP,
    scope TEXT,
    password TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_account_user_id
    ON "account"(user_id);

  CREATE TABLE IF NOT EXISTS "verification" (
    id TEXT PRIMARY KEY NOT NULL,
    identifier TEXT NOT NULL,
    value TEXT NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_verification_identifier
    ON "verification"(identifier);

  CREATE TABLE IF NOT EXISTS form_analytics_events (
    id TEXT PRIMARY KEY NOT NULL,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    step_index INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_form_analytics_form_id
    ON form_analytics_events(form_id);

  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_indexes WHERE indexname = 'idx_form_analytics_dedup'
    ) THEN
      DELETE FROM form_analytics_events
      WHERE id IN (
        SELECT id FROM (
          SELECT id,
                 ROW_NUMBER() OVER (
                   PARTITION BY form_id, session_id, event_type, step_index
                   ORDER BY created_at ASC, id ASC
                 ) AS rn
          FROM form_analytics_events
        ) dupes
        WHERE dupes.rn > 1
      );
      CREATE UNIQUE INDEX idx_form_analytics_dedup
        ON form_analytics_events(form_id, session_id, event_type, step_index);
    END IF;
  END $$;

  CREATE TABLE IF NOT EXISTS partial_submissions (
    id TEXT PRIMARY KEY NOT NULL,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    step_index INTEGER NOT NULL DEFAULT 0,
    values_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_partial_submissions_form_id
    ON partial_submissions(form_id);

  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM pg_indexes WHERE indexname = 'idx_partial_submissions_form_session'
    ) THEN
      DELETE FROM partial_submissions
      WHERE id IN (
        SELECT id FROM (
          SELECT id,
                 ROW_NUMBER() OVER (
                   PARTITION BY form_id, session_id
                   ORDER BY updated_at DESC, id DESC
                 ) AS rn
          FROM partial_submissions
        ) dupes
        WHERE dupes.rn > 1
      );
      CREATE UNIQUE INDEX idx_partial_submissions_form_session
        ON partial_submissions(form_id, session_id);
    END IF;
  END $$;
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
  const configured = process.env.PERGUNTA_PGLITE_DIR?.trim();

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

function resolvePostgresSslConfig(
  connectionString: string
): { rejectUnauthorized: boolean } | undefined {
  const envSsl = process.env.DATABASE_SSL?.toLowerCase();
  const rejectEnv = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED?.toLowerCase();
  const strictMode = /[?&]sslmode=(verify-ca|verify-full)/i.test(connectionString);
  const requireMode = /[?&]sslmode=require/i.test(connectionString);

  if (envSsl === 'false') {
    return undefined;
  }
  if (strictMode) {
    return { rejectUnauthorized: rejectEnv !== 'false' };
  }
  if (envSsl === 'true' || requireMode) {
    return { rejectUnauthorized: rejectEnv !== 'false' };
  }
  return undefined;
}

function getOrCreateSingleton(): DbSingleton {
  if (globalForDb.__perguntaPgDb) {
    return globalForDb.__perguntaPgDb;
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (databaseUrl) {
    const pool = new Pool({
      connectionString: databaseUrl,
      max: Number(process.env.DATABASE_POOL_MAX ?? 10) || 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      ssl: resolvePostgresSslConfig(databaseUrl),
    });
    pool.on('error', (err) => {
      console.error('[pergunta/db] Unexpected PostgreSQL pool error:', err);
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
    globalForDb.__perguntaPgDb = singleton;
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
  globalForDb.__perguntaPgDb = singleton;
  return singleton;
}

export async function ensureInitialized(): Promise<AppDatabase> {
  const singleton = getOrCreateSingleton();

  if (!singleton.initPromise) {
    singleton.initPromise = (async () => {
      if (singleton.mode === 'postgres' && singleton.pool) {
        const client = await singleton.pool.connect();
        try {
          await client.query('SELECT pg_advisory_lock(84291731)');
          await initSchema(async (statement) => {
            await client.query(statement);
          });
        } finally {
          await client.query('SELECT pg_advisory_unlock(84291731)').catch(() => {});
          client.release();
        }
      } else {
        await initSchema(async (statement) => {
          if (singleton.pglite) {
            await singleton.pglite.exec(statement);
          }
        });
      }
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
