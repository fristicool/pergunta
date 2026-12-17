import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';
import { seedShowcaseFormIfEmpty } from './seed';

interface DbSingleton {
  sqlite: Database.Database;
  db: BetterSQLite3Database<typeof schema>;
  seeded: boolean;
}

const globalForDb = globalThis as typeof globalThis & {
  __scriptformDb?: DbSingleton;
};

export function initSchema(sqlite: Database.Database): void {
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS forms (
      id TEXT PRIMARY KEY NOT NULL,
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

    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY NOT NULL,
      form_id TEXT NOT NULL,
      values_json TEXT NOT NULL,
      server_output_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (form_id) REFERENCES forms(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_submissions_form_id
      ON submissions(form_id);

    CREATE TABLE IF NOT EXISTS script_revisions (
      id TEXT PRIMARY KEY NOT NULL,
      form_id TEXT NOT NULL,
      client_script TEXT NOT NULL DEFAULT '',
      server_script TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (form_id) REFERENCES forms(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_script_revisions_form_id
      ON script_revisions(form_id);

    CREATE TABLE IF NOT EXISTS form_kv (
      form_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (form_id, key),
      FOREIGN KEY (form_id) REFERENCES forms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY NOT NULL,
      form_id TEXT NOT NULL,
      submission_id TEXT,
      url TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      signature TEXT NOT NULL,
      status_code INTEGER,
      ok INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 1,
      duration_ms REAL NOT NULL DEFAULT 0,
      response_preview TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (form_id) REFERENCES forms(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_form_id
      ON webhook_deliveries(form_id);
  `);

  const columns = sqlite
    .prepare('PRAGMA table_info(forms)')
    .all() as Array<{ name: string }>;
  const existingCols = new Set(columns.map((col) => col.name));

  if (!existingCols.has('theme_json')) {
    sqlite.exec(
      "ALTER TABLE forms ADD COLUMN theme_json TEXT NOT NULL DEFAULT '{}'"
    );
  }
  if (!existingCols.has('fixtures_json')) {
    sqlite.exec(
      "ALTER TABLE forms ADD COLUMN fixtures_json TEXT NOT NULL DEFAULT '[]'"
    );
  }
  if (!existingCols.has('script_config_json')) {
    sqlite.exec(
      "ALTER TABLE forms ADD COLUMN script_config_json TEXT NOT NULL DEFAULT '{}'"
    );
  }
}

function getDbPath(): string {
  if (process.env.SCRIPTFORM_DB_PATH) {
    return path.resolve(process.env.SCRIPTFORM_DB_PATH);
  }
  return path.resolve(process.cwd(), 'data', 'scriptform.db');
}

function getOrCreateSingleton(): DbSingleton {
  if (globalForDb.__scriptformDb) {
    return globalForDb.__scriptformDb;
  }

  const dbPath = getDbPath();
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const sqlite = new Database(dbPath);
  initSchema(sqlite);
  const db = drizzle(sqlite, { schema });

  const singleton: DbSingleton = {
    sqlite,
    db,
    seeded: false,
  };

  globalForDb.__scriptformDb = singleton;
  return singleton;
}

const singleton = getOrCreateSingleton();

export const sqlite: Database.Database = singleton.sqlite;
export const db: BetterSQLite3Database<typeof schema> = singleton.db;

export function ensureSeeded(): void {
  const current = getOrCreateSingleton();
  if (current.seeded) {
    return;
  }
  seedShowcaseFormIfEmpty(current.db);
  current.seeded = true;
}
