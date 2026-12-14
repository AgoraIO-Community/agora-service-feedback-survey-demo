import { createClient as createHostedClient, type Client, type Transaction } from '@libsql/client/web';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import seed from './survey-definition.json';

let connection: Promise<Client> | undefined;

export function database() {
  return connection ??= open().catch(error => { connection = undefined; throw error; });
}

async function open() {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  let db: Client;
  if (url || authToken || process.env.VERCEL) {
    if (!url || !authToken || !/^(libsql|https):\/\//.test(url)) throw new Error('Configure both Turso settings.');
    db = createHostedClient({
      url: url.replace(/^libsql:/, 'https:'), authToken,
      fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(5500) }),
    });
  } else {
    const file = resolve(/* turbopackIgnore: true */ process.env.SURVEY_DB_PATH || '.scenario-data/survey.sqlite');
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const { createClient } = await import('@libsql/client');
    db = createClient({ url: pathToFileURL(file).href, timeout: 3000 });
    await db.execute('PRAGMA journal_mode=WAL');
  }
  try {
    const tx = await db.transaction('write');
    try {
      await tx.batch([
        'CREATE TABLE IF NOT EXISTS definitions (id TEXT, version INTEGER, published INTEGER NOT NULL, document TEXT NOT NULL, PRIMARY KEY(id,version))',
        "CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE, state TEXT NOT NULL, visitor TEXT NOT NULL DEFAULT '', expires INTEGER)",
        'CREATE TABLE IF NOT EXISTS responses (draft_id TEXT PRIMARY KEY, record_id TEXT NOT NULL UNIQUE, document TEXT NOT NULL)',
        "CREATE TABLE IF NOT EXISTS voice_sessions (ticket TEXT PRIMARY KEY, draft_id TEXT NOT NULL, expires INTEGER NOT NULL, channel TEXT NOT NULL DEFAULT '', agent TEXT)",
      ]);
      // Upgrade the existing single-instance Sandbox without discarding submitted answers.
      for (const [table, columns] of Object.entries({
        drafts: { visitor: "TEXT NOT NULL DEFAULT ''", expires: 'INTEGER' },
        voice_sessions: { channel: "TEXT NOT NULL DEFAULT ''", agent: 'TEXT', reviewed: 'TEXT', observed: 'INTEGER' },
      })) {
        const current = (await tx.execute('PRAGMA table_info(' + table + ')')).rows;
        for (const [name, type] of Object.entries(columns)) {
          if (!current.some(row => row.name === name)) await tx.execute('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + type);
        }
      }
      await tx.batch([
        'CREATE INDEX IF NOT EXISTS survey_visitor ON drafts(visitor, expires)',
        'CREATE INDEX IF NOT EXISTS survey_expiry ON drafts(expires) WHERE expires IS NOT NULL',
        'CREATE INDEX IF NOT EXISTS voice_agent ON voice_sessions(agent)',
        'CREATE INDEX IF NOT EXISTS voice_draft ON voice_sessions(draft_id)',
        'CREATE INDEX IF NOT EXISTS voice_expiry ON voice_sessions(expires)',
        `CREATE TRIGGER IF NOT EXISTS survey_delete AFTER DELETE ON drafts BEGIN
          DELETE FROM responses WHERE draft_id = OLD.id;
          DELETE FROM voice_sessions WHERE draft_id = OLD.id;
        END`,
        { sql: 'INSERT OR IGNORE INTO definitions VALUES (?,?,1,?)', args: [seed.id, seed.version, JSON.stringify(seed)] },
      ]);
      await tx.commit();
    } finally { tx.close(); }
    return db;
  } catch (error) { db.close(); throw error; }
}

// Serialize local writes so the SQLite busy handler cannot block a pending commit on this thread.
let localWrites = Promise.resolve();
export async function transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  const db = await database();
  const run = async () => {
    const tx = await db.transaction('write');
    try {
      const result = await work(tx);
      await tx.commit();
      return result;
    } finally { tx.close(); }
  };
  if (process.env.TURSO_DATABASE_URL) return run();
  const result = localWrites.then(run);
  localWrites = result.then(() => {}, () => {});
  return result;
}
