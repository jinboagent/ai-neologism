// Database access via @libsql/client. One code path serves both worlds:
//  - locally (and in tests): a plain SQLite file (file: URL, incl. :memory:)
//  - in production on Vercel: a Turso database (libsql:// URL + auth token)
// Set TURSO_DATABASE_URL / TURSO_AUTH_TOKEN in the environment to go remote.
// Everything else — schema, SQL, data — is identical in both modes.

import { createClient, type Client, type InValue } from "@libsql/client";
import path from "node:path";

const DEFAULT_DB_PATH = path.join(process.cwd(), "data", "ai-neologism.db");

declare global {
  var __neologismDb: Client | undefined;
  var __neologismSchema: Promise<void> | undefined;
}

function resolveTarget(): { url: string; authToken?: string } {
  if (process.env.TURSO_DATABASE_URL) {
    return { url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN };
  }
  // NEOLOGISM_DB_PATH (used by tests for :memory:) or the default local file.
  const file = process.env.NEOLOGISM_DB_PATH || DEFAULT_DB_PATH;
  // libsql file URLs want forward slashes, including on Windows.
  return { url: `file:${file.replace(/\\/g, "/")}` };
}

/** The libsql client. Schema creation is handled by ensureSchema (see below). */
export function getDb(): Client {
  if (!globalThis.__neologismDb) {
    const { url, authToken } = resolveTarget();
    globalThis.__neologismDb = createClient({ url, authToken });
  }
  return globalThis.__neologismDb;
}

// Each statement stands alone: CREATE ... IF NOT EXISTS keeps runs idempotent.
// Triggers keep their internal semicolons — they are single array entries, never split.
const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS themes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      label_en TEXT NOT NULL,
      label_de TEXT,
      label_es TEXT,
      label_fr TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  `CREATE TABLE IF NOT EXISTS words (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      word TEXT NOT NULL,
      pronunciation TEXT,
      part_of_speech TEXT NOT NULL DEFAULT 'noun',
      definition TEXT NOT NULL,
      explanation TEXT NOT NULL DEFAULT '',
      why_this_word TEXT NOT NULL DEFAULT '',
      alternatives_json TEXT NOT NULL DEFAULT '[]',
      verification_json TEXT NOT NULL DEFAULT '{}',
      references_json TEXT NOT NULL DEFAULT '[]',
      related_words TEXT NOT NULL DEFAULT '[]',
      categories_json TEXT NOT NULL DEFAULT '[]',
      ai_assisted INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_review',
      return_notes TEXT,
      badge TEXT NOT NULL DEFAULT 'unverified',
      input_type TEXT,
      contributor_key_hash TEXT,
      contact_email TEXT,
      use_votes INTEGER NOT NULL DEFAULT 0,
      work_votes INTEGER NOT NULL DEFAULT 0,
      published_at TEXT,
      language TEXT NOT NULL DEFAULT 'en',
      concept_id INTEGER,
      theme_id INTEGER REFERENCES themes(id),
      grammar_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  `CREATE TABLE IF NOT EXISTS concepts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  `CREATE TABLE IF NOT EXISTS revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      word_id INTEGER NOT NULL REFERENCES words(id),
      editor_key_hash TEXT,
      summary TEXT NOT NULL DEFAULT '',
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  `CREATE TABLE IF NOT EXISTS votes (
      word_id INTEGER NOT NULL REFERENCES words(id),
      voter_hash TEXT NOT NULL,
      vote INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(word_id, voter_hash)
    )`,
  `CREATE TABLE IF NOT EXISTS keys (
      key_hash TEXT PRIMARY KEY,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      accepted_words INTEGER NOT NULL DEFAULT 0
    )`,
  `CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      word_id INTEGER NOT NULL REFERENCES words(id),
      reviewer_key_hash TEXT NOT NULL,
      action TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  `CREATE TABLE IF NOT EXISTS seeds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      slug TEXT,
      contributor_key_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS words_fts USING fts5(
      word, definition, explanation, why_this_word,
      content='words', content_rowid='id', tokenize='porter unicode61'
    )`,
  `CREATE TRIGGER IF NOT EXISTS words_fts_ai AFTER INSERT ON words BEGIN
      INSERT INTO words_fts(rowid, word, definition, explanation, why_this_word)
      VALUES (new.id, new.word, new.definition, new.explanation, new.why_this_word);
    END`,
  `CREATE TRIGGER IF NOT EXISTS words_fts_ad AFTER DELETE ON words BEGIN
      INSERT INTO words_fts(words_fts, rowid, word, definition, explanation, why_this_word)
      VALUES ('delete', old.id, old.word, old.definition, old.explanation, old.why_this_word);
    END`,
  `CREATE TRIGGER IF NOT EXISTS words_fts_au AFTER UPDATE OF word, definition, explanation, why_this_word ON words BEGIN
      INSERT INTO words_fts(words_fts, rowid, word, definition, explanation, why_this_word)
      VALUES ('delete', old.id, old.word, old.definition, old.explanation, old.why_this_word);
      INSERT INTO words_fts(rowid, word, definition, explanation, why_this_word)
      VALUES (new.id, new.word, new.definition, new.explanation, new.why_this_word);
    END`,
  `CREATE INDEX IF NOT EXISTS idx_words_status ON words(status)`,
  // Hot-path composite indexes (2026-11-21 Turso read-cost pass): the corpus
  // grew from ~30 rows to ~5k across four languages and the listing/count/
  // ranking queries were full-table scans — every scanned row is billed as a
  // row read on Turso. These turn them into range scans; IF NOT EXISTS applies
  // them on the next process start in every environment, no migration step.
  `CREATE INDEX IF NOT EXISTS idx_words_lang_pub ON words(language, status, published_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_words_status_pub ON words(status, published_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_words_use_votes ON words(status, use_votes DESC, work_votes)`,
  `CREATE INDEX IF NOT EXISTS idx_words_badge ON words(status, badge)`,
  `CREATE INDEX IF NOT EXISTS idx_revisions_word ON revisions(word_id)`,
  `CREATE INDEX IF NOT EXISTS idx_votes_word ON votes(word_id)`,
  `CREATE INDEX IF NOT EXISTS idx_votes_created ON votes(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_seeds_key ON seeds(contributor_key_hash)`,
  // Read-quota outage 2026-12-16 (Turso BLOCKED at 2.59B rows of a 2.5B plan):
  //  - ensureSchema's concept-backfill probe (WHERE concept_id IS NULL) had no
  //    usable index and scanned every word row on EVERY server start — ~10k
  //    billed rows per cold start, on every route.
  //  - LOWER(word) equality (submission and nightly-coining duplicate checks)
  //    was a full scan per call.
  //  - "my words" looked rows up by an unindexed column.
  `CREATE INDEX IF NOT EXISTS idx_words_concept_null ON words(concept_id) WHERE concept_id IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_words_word_lower ON words(LOWER(word))`,
  `CREATE INDEX IF NOT EXISTS idx_words_contributor ON words(contributor_key_hash)`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
      identity TEXT NOT NULL,
      window_start INTEGER NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (identity, window_start)
    )`,
];

/** Retry a statement briefly on local-SQLite lock contention. Next's build
 * workers share one file database and each runs the DDL below; the busy
 * timeout makes them queue and this absorbs the residual races instead of
 * failing the prerender. Remote Turso serializes server-side and never sees
 * SQLITE_BUSY. */
async function execDdl(db: Client, sql: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await db.execute(sql);
      return;
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      if (attempt < 4 && (code === "SQLITE_BUSY" || code === "SQLITE_LOCKED")) {
        await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
        continue;
      }
      throw e;
    }
  }
}

/** Create the schema once per process. Safe to call concurrently and repeatedly. */
export async function ensureSchema(): Promise<void> {
  if (!globalThis.__neologismSchema) {
    globalThis.__neologismSchema = (async () => {
      const db = getDb();
      try {
        // Queue on file locks instead of failing instantly (build workers race
        // on the local file DB). Remote clients may reject pragmas — harmless.
        await db.execute("PRAGMA busy_timeout = 8000");
      } catch {
        // ignore
      }
      for (const sql of SCHEMA_STATEMENTS) {
        await execDdl(db, sql);
      }
      // Column migration for databases created before a column existed.
      const info = await db.execute("PRAGMA table_info(words)");
      const names = info.rows.map((r) => String(r.name));
      if (!names.includes("contact_email")) {
        await db.execute("ALTER TABLE words ADD COLUMN contact_email TEXT");
      }
      // Multilingual phase 1 (2026-11-14): language/concept columns. ensureSchema
      // self-migrates so every environment (fresh clone, prod boot) converges
      // without a manual step; scripts/migrate-multilingual.mjs performs the same
      // steps on demand with a printed verification report.
      if (!names.includes("language")) {
        await db.execute("ALTER TABLE words ADD COLUMN language TEXT NOT NULL DEFAULT 'en'");
      }
      if (!names.includes("concept_id")) {
        await db.execute("ALTER TABLE words ADD COLUMN concept_id INTEGER");
      }
      if (!names.includes("grammar_json")) {
        await db.execute("ALTER TABLE words ADD COLUMN grammar_json TEXT NOT NULL DEFAULT '{}'");
      }
      // funny/novelty ratings were introduced by ad-hoc ALTERs and never added to
      // SCHEMA_STATEMENTS, so a fresh clone / Turso DB lacked them and batch import
      // crashed. Reconciled here so every environment converges.
      if (!names.includes("funny_level")) {
        await db.execute("ALTER TABLE words ADD COLUMN funny_level INTEGER");
      }
      if (!names.includes("novelty_level")) {
        await db.execute("ALTER TABLE words ADD COLUMN novelty_level INTEGER");
      }
      // Theme tag (2026-11-14): nullable FK to the themes table. Data seeding +
      // backfill is done by scripts/migrate-themes.mjs, not here, so ensureSchema
      // only guarantees the column and index exist.
      if (!names.includes("theme_id")) {
        await db.execute("ALTER TABLE words ADD COLUMN theme_id INTEGER REFERENCES themes(id)");
      }
      await db.execute("CREATE INDEX IF NOT EXISTS idx_words_theme ON words(theme_id)");
      // Concept-family backfill: every pre-existing word becomes the anchor of its
      // own concept (label = headword); per-language siblings join the same concept
      // later. Only unlinked rows are processed, so this is a no-op after the first
      // successful run. MAX(id) is safe because batch statements run sequentially.
      const pending = await db.execute("SELECT id, word FROM words WHERE concept_id IS NULL ORDER BY id");
      if (pending.rows.length > 0) {
        const statements = pending.rows.flatMap((r) => [
          { sql: "INSERT INTO concepts (label) VALUES (?)", args: [String(r.word)] },
          { sql: "UPDATE words SET concept_id = (SELECT MAX(id) FROM concepts) WHERE id = ?", args: [Number(r.id)] },
        ]);
        for (let i = 0; i < statements.length; i += 100) {
          await db.batch(statements.slice(i, i + 100), "write");
        }
      }
      // Family uniqueness: one live entry per concept per language (rejected
      // entries are exempt). Created only after the backfill above has had its
      // chance to link every row.
      await db.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_words_concept_language_active ON words(concept_id, language) WHERE status IN ('published', 'in_review')"
      );
    })().catch((e) => {
      globalThis.__neologismSchema = undefined; // allow a retry on the next call
      throw e;
    });
  }
  await globalThis.__neologismSchema;
}

/** All rows matching the query. */
export async function qAll<T = Record<string, unknown>>(sql: string, args: InValue[] = []): Promise<T[]> {
  await ensureSchema();
  const res = await getDb().execute({ sql, args });
  return res.rows as unknown as T[];
}

/** First row or undefined. */
export async function qGet<T = Record<string, unknown>>(sql: string, args: InValue[] = []): Promise<T | undefined> {
  const rows = await qAll<T>(sql, args);
  return rows[0];
}

/** Run a write statement; returns the inserted row id when applicable. */
export async function qRun(sql: string, args: InValue[] = []): Promise<{ lastInsertRowid: number }> {
  await ensureSchema();
  const res = await getDb().execute({ sql, args });
  return { lastInsertRowid: Number(res.lastInsertRowid) };
}

/** Atomic multi-statement work: fn receives a transactional client (execute only).
 * The executor normalizes the Client's two-argument form — the raw Transaction
 * object takes a single InStatement and silently DROPS a second (args)
 * argument, which the previous `tx as unknown as {execute: Client["execute"]}`
 * cast hid: on the local sqlite3 driver both forms bind, but over the remote
 * Turso (Hrana) protocol every positional tx.execute(sql, args) ran with
 * unbound parameters (SELECTs matched nothing, writes hit constraints), so
 * votes, submissions and review actions all failed 2026-11-01 → 11-19. */
export async function withTx<T>(fn: (tx: { execute: Client["execute"] }) => Promise<T>): Promise<T> {
  await ensureSchema();
  const db = getDb();
  const tx = await db.transaction("write");
  const safeTx = {
    execute: (stmtOrSql: Parameters<Client["execute"]>[0], args?: Parameters<Client["execute"]>[1]) => {
      if (typeof stmtOrSql === "string") {
        return tx.execute(args === undefined ? stmtOrSql : { sql: stmtOrSql, args });
      }
      return tx.execute(stmtOrSql);
    },
  };
  try {
    const out = await fn(safeTx as unknown as { execute: Client["execute"] });
    await tx.commit();
    return out;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}
