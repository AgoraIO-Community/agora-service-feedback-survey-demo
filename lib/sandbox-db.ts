import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DB_FILENAME = '09-customer-survey.sqlite';
const dbCache = new Map<string, DatabaseSync>();

export function resolveSandboxDbPath(): string {
  const configured = process.env.SCENARIO_DB_PATH?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), '.scenario-data', DEFAULT_DB_FILENAME);
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS survey_definitions (
      survey_id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      definition_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS survey_drafts (
      draft_id TEXT PRIMARY KEY,
      participant_id TEXT NOT NULL,
      channel_name TEXT NOT NULL DEFAULT '',
      survey_id TEXT NOT NULL,
      version TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      answers_json TEXT NOT NULL,
      follow_up_opt_in INTEGER NOT NULL DEFAULT 0,
      follow_up_contact_note TEXT,
      pending_confirmation_id TEXT,
      submitted_response_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(participant_id, survey_id)
    );

    CREATE TABLE IF NOT EXISTS survey_responses (
      response_id TEXT PRIMARY KEY,
      draft_id TEXT NOT NULL,
      participant_id TEXT NOT NULL,
      channel_name TEXT NOT NULL DEFAULT '',
      survey_id TEXT NOT NULL,
      version TEXT NOT NULL,
      approved_revision INTEGER NOT NULL,
      confirmation_id TEXT NOT NULL,
      items_json TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      follow_up_opt_in INTEGER NOT NULL,
      follow_up_contact_note TEXT,
      source TEXT NOT NULL,
      sandbox_label TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      UNIQUE(participant_id, confirmation_id),
      UNIQUE(draft_id, confirmation_id)
    );
  `);
}

export function getSandboxDb(): DatabaseSync {
  const resolvedPath = resolveSandboxDbPath();
  const cached = dbCache.get(resolvedPath);
  if (cached) {
    return cached;
  }

  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  const db = new DatabaseSync(resolvedPath);
  initializeSchema(db);
  dbCache.set(resolvedPath, db);
  return db;
}

export function withImmediateTransaction<T>(
  db: DatabaseSync,
  work: () => T,
): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failures when no transaction is active.
    }
    throw error;
  }
}

export function createSandboxId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}
