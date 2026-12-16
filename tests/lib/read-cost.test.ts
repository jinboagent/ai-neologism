import { beforeEach, describe, expect, it } from "vitest";
import type { InStatement } from "@libsql/client";
import { ensureSchema, getDb } from "@/lib/db";
import { keyRecord } from "@/lib/keys";
import {
  alphabetIndex,
  alphabetWithCounts,
  countPublished,
  countPublishedThisWeek,
  countSearchVerified,
  getWord,
  getWordFamily,
  homeStats,
  linkableRelated,
  listByLetter,
  listFeatured,
  listPublished,
  popularity,
  searchWords,
} from "@/lib/words";
import { insertKey, insertVote, insertWord, resetDb } from "../helpers/db";

/**
 * Read-cost guard (read-quota outage 2026-12-16).
 *
 * Turso bills every row a query VISITS, so a public read path that full-scans
 * `words` costs ~10k rows per request. The probe ensureSchema runs on every
 * server start did exactly that, and so did several per-request aggregates; the
 * quota was gone in 16 days. Every statement the public read paths issue is
 * recorded here and run through EXPLAIN QUERY PLAN: none may show `SCAN words`.
 * That catches the whole class — a missing index, a function on an unindexed
 * column, an unbounded filter — whichever function it hides in.
 */

type Recorded = { sql: string; args: unknown[] };

/** Run `run` with the libsql client wrapped so every execute() is recorded. */
async function recordStatements(run: () => Promise<void>): Promise<Recorded[]> {
  const real = getDb();
  const seen: Recorded[] = [];
  const spy = {
    execute: async (stmt: InStatement) => {
      const { sql, args } = typeof stmt === "string" ? { sql: stmt, args: [] } : (stmt as { sql: string; args?: unknown[] });
      seen.push({ sql, args: args ?? [] });
      return real.execute(stmt);
    },
    batch: real.batch.bind(real),
    transaction: real.transaction.bind(real),
    close: real.close.bind(real),
  };
  globalThis.__neologismDb = spy as unknown as typeof real;
  try {
    await run();
  } finally {
    globalThis.__neologismDb = real;
  }
  return seen;
}

/** The plan lines of `seen` that are a full scan of the words table. */
async function fullScansOfWords(seen: Recorded[]): Promise<string[]> {
  const db = getDb();
  const bad: string[] = [];
  for (const { sql, args } of seen) {
    const res = await db.execute({ sql: `EXPLAIN QUERY PLAN ${sql}`, args: args as never[] });
    for (const row of res.rows) {
      const detail = String(row.detail ?? "");
      // \b after `words` keeps words_fts (a virtual table, always "scanned") out.
      if (/^SCAN words\b/.test(detail)) bad.push(`${detail}  <-  ${sql.replace(/\s+/g, " ").slice(0, 110)}`);
    }
  }
  return bad;
}

async function seed(): Promise<void> {
  await resetDb();
  await insertWord({ slug: "apple", word: "apple", status: "published", badge: "new", concept_id: 1, published_at: "2026-10-01 00:00:00" });
  await insertWord({ slug: "avocado", word: "Avocado", status: "published", badge: "new", concept_id: 2, related_words: '["apple"]', published_at: "2026-10-02 00:00:00" });
  await insertWord({ slug: "banana", word: "banana", status: "published", badge: "near_existing", concept_id: 3, use_votes: 2, published_at: "2026-10-03 00:00:00" });
  await insertWord({ slug: "apricot", word: "apricot", status: "in_review", concept_id: 4 });
  await insertWord({ slug: "numeric", word: "4chanism", status: "published", concept_id: 5 });
  await insertWord({ slug: "printertraitor", word: "printertraitor", status: "published", badge: "unverified", concept_id: 6, published_at: "2026-10-05 00:00:00" });
  await insertWord({ slug: "grauwaescherei", word: "Grauwäscherin", language: "de", status: "published", concept_id: 1, published_at: "2026-10-04 00:00:00" });
  await insertWord({ slug: "aergerbank", word: "Ärgerbank", language: "de", status: "published", concept_id: 7 });
  await insertKey("k".repeat(64), 3);
  await insertVote(3, "voter-a", 1, "2020-01-01 00:00:00");
}

describe("read-cost guard: public read paths never full-scan the words table", () => {
  beforeEach(seed);

  it("the probe every server start runs is an index lookup", async () => {
    const seen = await recordStatements(async () => {
      globalThis.__neologismSchema = undefined;
      await ensureSchema();
    });
    expect(seen.some((s) => s.sql.includes("concept_id IS NULL"))).toBe(true);
    expect(await fullScansOfWords(seen)).toEqual([]);
  });

  it("word page: entry, family, related links, revisions", async () => {
    const seen = await recordStatements(async () => {
      const word = await getWord("avocado");
      if (!word) throw new Error("seed word missing");
      await getWordFamily(word.concept_id);
      await linkableRelated(["apple", "apricot", "nope"], "en");
      await dbRevisions(word.id);
    });
    expect(seen.length).toBeGreaterThanOrEqual(4);
    expect(await fullScansOfWords(seen)).toEqual([]);
  });

  it("/index: the whole alphabetical page", async () => {
    const seen = await recordStatements(async () => {
      await alphabetIndex("en");
    });
    // one statement — not one per letter
    expect(seen).toHaveLength(1);
    expect(await fullScansOfWords(seen)).toEqual([]);
  });

  it("homepage: stats, trending, featured", async () => {
    const seen = await recordStatements(async () => {
      await homeStats("en");
      await popularity("trending", 4, "en");
      await listFeatured("en");
    });
    expect(await fullScansOfWords(seen)).toEqual([]);
  });

  it("/popularity: all four lenses, with and without a language", async () => {
    const seen = await recordStatements(async () => {
      for (const lens of ["trending", "endorsed", "contested", "verified"] as const) {
        await popularity(lens, 10, "en");
        await popularity(lens, 10);
      }
    });
    expect(await fullScansOfWords(seen)).toEqual([]);
  });

  it("read API: list pages and the total count", async () => {
    const seen = await recordStatements(async () => {
      await listPublished({ limit: 50, offset: 150, language: "en" });
      await listPublished({ limit: 50, offset: 9950 });
      await countPublished("en");
      await countPublished();
    });
    expect(await fullScansOfWords(seen)).toEqual([]);
  });

  it("search page: the FTS query", async () => {
    const seen = await recordStatements(async () => {
      await searchWords("work", 30);
    });
    expect(await fullScansOfWords(seen)).toEqual([]);
  });

  it("read gate: the key lookup", async () => {
    const seen = await recordStatements(async () => {
      await keyRecord("k".repeat(64));
    });
    expect(await fullScansOfWords(seen)).toEqual([]);
  });

  it("the duplicate checks in submission and nightly coining are indexed", async () => {
    // These statements live in a route handler and in autocoin's private
    // wordExists(); they are checked by text so they cannot drift to a scan.
    const literal = [
      "SELECT slug, status FROM words WHERE LOWER(word) = LOWER(?)",
      "SELECT 1 FROM words WHERE LOWER(word) = LOWER(?)",
      "SELECT * FROM words WHERE contributor_key_hash = ? ORDER BY updated_at DESC",
    ];
    expect(await fullScansOfWords(literal.map((sql) => ({ sql, args: ["apple"] })))).toEqual([]);
  });
});

async function dbRevisions(wordId: number): Promise<void> {
  const { qAll } = await import("@/lib/db");
  await qAll("SELECT * FROM revisions WHERE word_id = ? ORDER BY id DESC", [wordId]);
}

describe("alphabetIndex matches the per-letter functions it replaces", () => {
  beforeEach(seed);

  it("groups the same words under the same letters, in the same order", async () => {
    const sections = await alphabetIndex("en");
    expect(sections.map((s) => ({ letter: s.letter, count: s.words.length }))).toEqual(await alphabetWithCounts("en"));
    for (const section of sections) {
      expect(section.words.map((w) => w.slug)).toEqual((await listByLetter(section.letter, "en")).map((w) => w.slug));
    }
    expect(sections.map((s) => s.letter)).toEqual(["A", "B", "P"]); // numeric initial dropped
  });

  it("keeps German umlaut initials, in the order the per-letter functions used", async () => {
    const sections = await alphabetIndex("de");
    expect(sections.map((s) => s.letter)).toEqual(["G", "Ä"]); // NOCASE/binary order puts Ä after Z
    expect(sections.map((s) => ({ letter: s.letter, count: s.words.length }))).toEqual(await alphabetWithCounts("de"));
  });
});

describe("homeStats matches the four aggregates it replaces", () => {
  beforeEach(seed);

  it("returns the same numbers for each language", async () => {
    for (const language of ["en", "de"] as const) {
      expect(await homeStats(language)).toEqual({
        total: await countPublished(language),
        verified: await countSearchVerified(language),
        weekly: await countPublishedThisWeek(language),
        letters: await alphabetWithCounts(language),
      });
    }
  });
});

describe("popularity trending without recent votes takes the cheap path", () => {
  beforeEach(seed);

  it("returns the same order the join produced: newest first", async () => {
    expect((await popularity("trending", 10, "en")).map((w) => w.slug)).toEqual(
      (await popularity("verified", 10, "en")).map((w) => w.slug)
    );
  });

  it("still ranks by votes cast inside the window", async () => {
    const apple = (await getWord("apple"))!;
    await insertVote(apple.id, "voter-new", 1);
    expect((await popularity("trending", 10, "en")).map((w) => w.slug)).toEqual([
      "apple",
      ...(await popularity("verified", 10, "en")).map((w) => w.slug).filter((s) => s !== "apple"),
    ]);
  });
});
