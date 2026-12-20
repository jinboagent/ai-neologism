import { qAll, qGet, withTx } from "./db";
import type { Client } from "@libsql/client";
import { canReview } from "./keys";
import type { Locale } from "./i18n/core";

export type Reference = {
  type: "news" | "academic" | "essay" | "social" | "internal";
  title: string;
  author?: string;
  outlet?: string;
  date?: string;
  url?: string;
  excerpt?: string;
};

export type Alternative = { word: string; rationale: string };

export type VerificationQuery = {
  query: string;
  results_checked: number;
  meaningful_matches: number;
};

export type Verification = {
  verdict: "NEW" | "NEAR_EXISTING" | "EXISTS" | "UNVERIFIED";
  checked_at?: string;
  method?: string;
  queries?: VerificationQuery[];
  closest_matches?: { url?: string; note: string }[];
  note?: string;
};

export type WordRow = {
  id: number;
  slug: string;
  word: string;
  pronunciation: string | null;
  part_of_speech: string;
  definition: string;
  explanation: string;
  why_this_word: string;
  alternatives_json: string;
  verification_json: string;
  references_json: string;
  related_words: string;
  categories_json: string;
  ai_assisted: number;
  status: string;
  return_notes: string | null;
  badge: string;
  input_type: string | null;
  contributor_key_hash: string | null;
  contact_email: string | null;
  language: string;
  concept_id: number | null;
  grammar_json: string;
  use_votes: number;
  work_votes: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Per-language grammar facts (multilingual phase 1). English entries leave it empty. */
export type Grammar = { gender?: string; plural?: string; [key: string]: unknown };

export type Word = Omit<WordRow, "alternatives_json" | "verification_json" | "references_json" | "related_words" | "categories_json" | "grammar_json" | "ai_assisted"> & {
  alternatives: Alternative[];
  verification: Verification;
  references: Reference[];
  related_words: string[];
  categories: string[];
  grammar: Grammar;
  ai_assisted: boolean;
};

export function parseJsonColumn<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}

/**
 * The verification column only carries a verdict when a search (or a review)
 * actually ran. `{}` parses fine, so parseJsonColumn's fallback never fires and
 * `verification.verdict` comes out undefined — the word page's
 * `verdict.replace(...)` then 500s (2026-11-29: every batch-3R and batch-8
 * page, 4,775 of them). Any object without a string verdict is read as
 * UNVERIFIED, the honest label for "no search ran"; its other fields are kept.
 */
function parseVerification(json: string): Verification {
  const parsed = parseJsonColumn<unknown>(json, null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { verdict: "UNVERIFIED" };
  const v = parsed as Partial<Verification>;
  return typeof v.verdict === "string" && v.verdict ? (v as Verification) : { verdict: "UNVERIFIED", ...v };
}

export function hydrate(row: WordRow): Word {
  // Destructure the raw columns out — spreading the whole row used to leak the
  // *_json duplicates into every API response alongside the parsed fields
  // (spreads bypass excess-property checks, so the declared Word type hid it).
  const {
    alternatives_json,
    verification_json,
    references_json,
    related_words: relatedWordsJson,
    categories_json,
    grammar_json,
    ...rest
  } = row;
  return {
    ...rest,
    alternatives: parseJsonColumn<Alternative[]>(alternatives_json, []),
    verification: parseVerification(verification_json),
    references: parseJsonColumn<Reference[]>(references_json, []),
    related_words: parseJsonColumn<string[]>(relatedWordsJson, []),
    categories: parseJsonColumn<string[]>(categories_json, []),
    grammar: parseJsonColumn<Grammar>(grammar_json, {}),
    ai_assisted: row.ai_assisted === 1,
  };
}

/**
 * Word shape safe to send over the API. `contributor_key_hash` is only a SHA-256
 * digest of a high-entropy key, but it is still an internal ownership identifier;
 * `contact_email` is personal data voluntarily provided for review notifications.
 * Neither belongs in a response body.
 */
export type PublicWord = Omit<Word, "contributor_key_hash" | "contact_email">;

export function toPublic(w: Word): PublicWord {
  const { contributor_key_hash: _internal, contact_email: _contact, ...rest } = w;
  return rest;
}

// Field bounds live in ./limits — a client-safe module (see the note there).
export { LIMITS } from "./limits";

// --- Process-local aggregate cache (2026-11-21 Turso read-cost pass) --------
// The homepage aggregates and the letter/popularity rankings scan the whole
// published partition on every call. ISR + CDN caching keeps those calls rare
// (once per revalidation window per serverless instance), but pagination and
// letter-page traffic still repeats them within seconds. A short TTL turns
// repeats into no-ops. Tests bypass the cache entirely (NODE_ENV=test) so
// per-test mutations stay immediately visible; bustAggregateCache() runs
// wherever published state or votes change (see bustPublicCache below).
const AGG_TTL_MS = process.env.NODE_ENV === "test" ? 0 : 60_000;

declare global {
  // eslint-disable-next-line no-var
  var __wordAggCache: Map<string, { at: number; value: unknown }> | undefined;
}
const aggCache = (globalThis.__wordAggCache ??= new Map<string, { at: number; value: unknown }>());

async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (AGG_TTL_MS === 0) return fn();
  const hit = aggCache.get(key);
  if (hit && Date.now() - hit.at < AGG_TTL_MS) return hit.value as T;
  const value = await fn();
  aggCache.set(key, { at: Date.now(), value });
  return value;
}

/** Drop every cached aggregate — call after any write that changes published
 * content or vote counts. */
export function bustAggregateCache(): void {
  aggCache.clear();
}

/**
 * Invalidate everything the public site caches: the per-instance aggregate
 * cache above and the ISR page cache (revalidatePath("/", "layout") marks every
 * rendered page stale; pages re-render lazily on their next request). Safe
 * outside a Next runtime (unit tests, scripts) — the dynamic import simply
 * fails and is swallowed.
 */
export async function bustPublicCache(): Promise<void> {
  bustAggregateCache();
  try {
    const { revalidatePath } = await import("next/cache");
    revalidatePath("/", "layout");
  } catch {
    // Not in a Next request runtime — nothing to invalidate.
  }
}

export function slugify(word: string, locale: Locale = "en"): string {
  let s = word;
  // Per-language transliteration to ASCII slugs. German follows the Duden
  // convention (ä→ae, not ä→a); the other Latin languages drop diacritics.
  if (locale === "de") {
    s = s
      .replace(/ä/g, "ae")
      .replace(/Ä/g, "Ae")
      .replace(/ö/g, "oe")
      .replace(/Ö/g, "Oe")
      .replace(/ü/g, "ue")
      .replace(/Ü/g, "Ue")
      .replace(/ß/g, "ss");
  } else if (locale === "es" || locale === "fr") {
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  return s
    .toLowerCase()
    .trim()
    // Keep "_" here so the next step can turn it into a hyphen; stripping it
    // earlier would silently merge "micro_legacy" into "microlegacy".
    .replace(/[^a-z0-9\s_-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function uniqueSlug(base: string): Promise<string> {
  let slug = slugify(base);
  if (!slug) slug = "word";
  let candidate = slug;
  let n = 2;
  while (await qGet("SELECT 1 FROM words WHERE slug = ?", [candidate])) {
    candidate = `${slug}-${n++}`;
  }
  return candidate;
}

export async function listPublished(opts: { limit?: number; offset?: number; language?: string } = {}): Promise<Word[]> {
  const filter = opts.language ? "AND language = ?" : "";
  const args = opts.language ? [opts.language] : [];
  const rows = await qAll<WordRow>(
    `SELECT * FROM words WHERE status = 'published' ${filter}
     ORDER BY published_at DESC LIMIT ? OFFSET ?`,
    [...args, opts.limit ?? 50, opts.offset ?? 0]
  );
  return rows.map(hydrate);
}

export async function countPublished(language?: string): Promise<number> {
  return cached(`countPublished:${language ?? "*"}`, async () => {
    const filter = language ? "AND language = ?" : "";
    const row = await qGet<{ n: number }>(`SELECT COUNT(*) AS n FROM words WHERE status = 'published' ${filter}`, language ? [language] : []);
    return row?.n ?? 0;
  });
}

/** Published entries added in the last seven days — the homepage's "alive" stat. */
export async function countPublishedThisWeek(language?: string): Promise<number> {
  return cached(`countPublishedThisWeek:${language ?? "*"}`, async () => {
    const filter = language ? "AND language = ?" : "";
    const args = language ? [language] : [];
    const row = await qGet<{ n: number }>(
      `SELECT COUNT(*) AS n FROM words WHERE status = 'published' AND published_at >= datetime('now', '-7 days') ${filter}`,
      args
    );
    return row?.n ?? 0;
  });
}

// Curated "editor's picks" per language edition — the homepage's fun face.
// Kept in code (not a DB flag) so the selection is versioned and deployable;
// upgrade path when the operator wants in-page control: a featured column +
// an admin toggle. Locales without a list fall back to the trending table.
export const FEATURED_SLUGS: Partial<Record<Locale, readonly string[]>> = {
  en: [
    "printertraitor",
    "bossduck",
    "bagserpent",
    "batterypurgatory",
    "sciencefridge",
    "couchsummit",
    "dreamperjury",
    "synthstalgia",
  ],
};

/** The curated entries, in curated order. Unpublished or renamed slugs drop
 * out silently — a depublished word must never break the homepage wall. */
export async function listFeatured(locale: Locale): Promise<Word[]> {
  const slugs = FEATURED_SLUGS[locale];
  if (!slugs || slugs.length === 0) return [];
  const placeholders = slugs.map(() => "?").join(", ");
  const rows = await qAll<WordRow>(
    `SELECT * FROM words WHERE status = 'published' AND language = ? AND slug IN (${placeholders})`,
    [locale, ...slugs]
  );
  const bySlug = new Map(rows.map((r) => [r.slug, hydrate(r)]));
  return slugs.filter((s) => bySlug.has(s)).map((s) => bySlug.get(s)!);
}

/** Published entries whose novelty check produced a verdict (new or
 * near-existing) — the trust-strip number. Honest and unmisleading: it counts
 * what the search-verified badge actually attests. */
export async function countSearchVerified(language?: string): Promise<number> {
  return cached(`countSearchVerified:${language ?? "*"}`, async () => {
    const filter = language ? "AND language = ?" : "";
    const row = await qGet<{ n: number }>(
      `SELECT COUNT(*) AS n FROM words WHERE status = 'published' AND badge IN ('new', 'near_existing') ${filter}`,
      language ? [language] : []
    );
    return row?.n ?? 0;
  });
}

/** Visibility: published words are public; drafts/queue items only to their owner or a reviewer. */
export async function getWord(slug: string, viewerKeyHash?: string | null, language?: string): Promise<Word | null> {
  const row = await qGet<WordRow>("SELECT * FROM words WHERE slug = ?", [slug]);
  if (!row) return null;
  // A localized page must never render another language's entry under its URL.
  if (language && row.language !== language) return null;
  const w = hydrate(row);
  const isOwner = viewerKeyHash && w.contributor_key_hash === viewerKeyHash;
  const isReviewer = viewerKeyHash ? await canReview(viewerKeyHash) : false;
  if (w.status !== "published" && !isOwner && !isReviewer) return null;
  return w;
}

export async function listByLetter(letter: string, language?: string): Promise<Word[]> {
  return cached(`letter:${letter}:${language ?? "*"}`, async () => {
    // Escape LIKE metacharacters so a "%" or "_" in `letter` matches literally
    // instead of acting as a wildcard.
    const escaped = letter.replace(/[\\%_]/g, (m) => `\\${m}`);
    const filter = language ? "AND language = ?" : "";
    const rows = await qAll<WordRow>(
      `SELECT * FROM words WHERE status = 'published' AND word LIKE ? ESCAPE '\\' ${filter}
       ORDER BY word COLLATE NOCASE`,
      language ? [`${escaped}%`, language] : [`${escaped}%`]
    );
    return rows.map(hydrate);
  });
}

export async function alphabetWithCounts(language?: string): Promise<{ letter: string; count: number }[]> {
  return cached(`alphabet:${language ?? "*"}`, async () => {
    const filter = language ? "AND language = ?" : "";
    const rows = await qAll<{ letter: string; n: number }>(
      `SELECT UPPER(SUBSTR(word, 1, 1)) AS letter, COUNT(*) AS n FROM words
       WHERE status = 'published' ${filter} GROUP BY letter ORDER BY letter`,
      language ? [language] : []
    );
    // German coinages may start with an umlaut — count those letters too.
    return rows.filter((r) => /^[A-ZÄÖÜ]$/.test(r.letter)).map((r) => ({ letter: r.letter, count: r.n }));
  });
}

export type AlphabetSection = { letter: string; words: Word[] };

/**
 * The whole alphabetical index of one language in ONE pass over its published
 * partition, grouped by first letter here instead of in SQL. It replaces
 * alphabetWithCounts + one listByLetter per letter on /index, which walked the
 * same partition 26–30 times per render (≈ 70–80k billed rows; 21k such renders
 * in the first half of December 2026 helped exhaust the Turso read quota).
 * Letter rules are those of alphabetWithCounts, which they must stay in sync
 * with: ASCII initials are upper-cased (SQLite's UPPER is ASCII-only), words
 * starting with anything else are dropped.
 */
export async function alphabetIndex(locale: Locale): Promise<AlphabetSection[]> {
  const rows = await qAll<WordRow>(
    `SELECT * FROM words WHERE status = 'published' AND language = ?
     ORDER BY word COLLATE NOCASE`,
    [locale]
  );
  const byLetter = new Map<string, Word[]>();
  for (const row of rows) {
    const initial = row.word.charAt(0);
    const letter = /^[a-z]$/.test(initial) ? initial.toUpperCase() : initial;
    if (!/^[A-ZÄÖÜ]$/.test(letter)) continue;
    let list = byLetter.get(letter);
    if (!list) byLetter.set(letter, (list = []));
    list.push(hydrate(row));
  }
  return [...byLetter].map(([letter, words]) => ({ letter, words }));
}

export type HomeStats = { total: number; verified: number; weekly: number; letters: { letter: string; count: number }[] };

/**
 * Every count the homepage shows, from ONE pass over the language's published
 * partition. The page used to call four aggregates that each walked it
 * (countSearchVerified alone picked the badge index and read ~10k rows) — about
 * 18k billed rows per render, times four locales.
 */
export async function homeStats(locale: Locale): Promise<HomeStats> {
  const rows = await qAll<{ letter: string | null; n: number; verified: number | null; weekly: number | null }>(
    `SELECT UPPER(SUBSTR(word, 1, 1)) AS letter, COUNT(*) AS n,
            SUM(CASE WHEN badge IN ('new', 'near_existing') THEN 1 ELSE 0 END) AS verified,
            SUM(CASE WHEN published_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS weekly
     FROM words WHERE status = 'published' AND language = ?
     GROUP BY letter ORDER BY letter`,
    [locale]
  );
  const stats: HomeStats = { total: 0, verified: 0, weekly: 0, letters: [] };
  for (const r of rows) {
    stats.total += Number(r.n);
    stats.verified += Number(r.verified ?? 0);
    stats.weekly += Number(r.weekly ?? 0);
    if (r.letter && /^[A-ZÄÖÜ]$/.test(r.letter)) stats.letters.push({ letter: r.letter, count: Number(r.n) });
  }
  return stats;
}

export type FamilyMember = { language: string; word: string; slug: string; pronunciation: string | null };

/**
 * The concept family (multilingual phase 1): published entries in every language
 * describing the same phenomenon, ordered en → de → es → fr. A family may be
 * partial — languages without an entry simply don't appear. Powers the entry-page
 * language row and the hreflang alternates from phase 2 on.
 */
export async function getWordFamily(conceptId: number | null): Promise<FamilyMember[]> {
  if (!conceptId) return [];
  return qAll<FamilyMember>(
    `SELECT language, word, slug, pronunciation FROM words
     WHERE concept_id = ? AND status = 'published'
     ORDER BY CASE language WHEN 'en' THEN 0 WHEN 'de' THEN 1 WHEN 'es' THEN 2 WHEN 'fr' THEN 3 ELSE 4 END`,
    [conceptId]
  );
}

export async function searchWords(q: string, limit = 30, language?: string): Promise<Word[]> {
  // Phrase-quote the query so user punctuation can't break FTS syntax. Hard-cap
  // the length first: a multi-KB query would otherwise become a giant FTS phrase
  // (the query string is user-controlled; nothing else bounds it).
  const raw = q.slice(0, 200);
  const sanitized = raw.replace(/["*()]/g, " ").replace(/['-]/g, " ").trim();
  if (!sanitized) return [];
  const filter = language ? "AND w.language = ?" : "";
  const rows = await qAll<WordRow>(
    `SELECT w.* FROM words_fts f
     JOIN words w ON w.id = f.rowid
     WHERE words_fts MATCH ? AND w.status = 'published' ${filter}
     ORDER BY rank LIMIT ?`,
    language ? [`"${sanitized}"`, language, limit] : [`"${sanitized}"`, limit]
  );
  return rows.map(hydrate);
}

/**
 * The related-word links a page may show: `slugs` that are published in
 * `language`, in their stored order. References are plain slug text that
 * nothing keeps in sync — only a hard delete repairs them — so a declined,
 * unpublished, returned or renamed target would otherwise leave a 404 link on
 * a live page (14 such links sat on prod until 2026-11-30). Filtering here
 * keeps the stored list intact for the owner's edit form and the API.
 */
export async function linkableRelated(slugs: string[], language: string): Promise<string[]> {
  if (slugs.length === 0) return [];
  const rows = await qAll<{ slug: string }>(
    `SELECT slug FROM words WHERE status = 'published' AND language = ? AND slug IN (${slugs.map(() => "?").join(", ")})`,
    [language, ...slugs]
  );
  const published = new Set(rows.map((r) => r.slug));
  return slugs.filter((s) => published.has(s));
}

export type PopularityLens = "trending" | "endorsed" | "contested" | "verified";

export async function popularity(lens: PopularityLens, limit = 10, language?: string): Promise<Word[]> {
  return cached(`popularity:${lens}:${limit}:${language ?? "*"}`, async () => {
    const langFilter = language ? " AND language = ?" : " ";
    const wLangFilter = language ? " AND w.language = ?" : " ";
    const langArgs = language ? [language] : [];
    let sql: string;
    switch (lens) {
      case "endorsed":
        sql = `SELECT * FROM words WHERE status='published'${langFilter} AND use_votes > 0
               ORDER BY use_votes DESC, work_votes ASC LIMIT ?`;
        break;
      case "contested":
        sql = `SELECT *, (use_votes * work_votes) AS heat FROM words
               WHERE status='published'${langFilter} AND use_votes > 0 AND work_votes > 0
               ORDER BY heat DESC LIMIT ?`;
        break;
      case "verified":
        sql = `SELECT * FROM words WHERE status='published'${langFilter}
               ORDER BY published_at DESC LIMIT ?`;
        break;
      case "trending":
      default: {
        // With no vote inside the window every word scores 0 and the join below
        // returns plain newest-first order — after walking the whole language
        // partition to learn that. That is the default state of a young
        // dictionary, and /popularity and the homepage asked for it on every
        // request, so one indexed probe on votes(created_at) picks the path.
        const recent = await qGet("SELECT 1 AS hit FROM votes WHERE created_at > datetime('now', '-7 days') LIMIT 1");
        if (!recent) {
          sql = `SELECT * FROM words WHERE status='published'${langFilter}
                 ORDER BY published_at DESC LIMIT ?`;
          break;
        }
        sql = `SELECT w.*, COALESCE(v.points, 0) AS points FROM words w
               LEFT JOIN (
                 SELECT word_id, SUM(vote) AS points FROM votes
                 WHERE created_at > datetime('now', '-7 days') GROUP BY word_id
               ) v ON v.word_id = w.id
               WHERE w.status='published'${wLangFilter}
               ORDER BY points DESC, w.published_at DESC LIMIT ?`;
        break;
      }
    }
    const rows = await qAll<WordRow>(sql, [...langArgs, limit]);
    return rows.map(hydrate);
  });
}

export function recordVote(
  slug: string,
  voterHash: string,
  vote: 1 | -1
): Promise<{ ok: boolean; use_votes: number; work_votes: number }> {
  return withTx(async (tx) => {
    const wordRes = await tx.execute(
      "SELECT id, use_votes, work_votes FROM words WHERE slug = ? AND status='published'",
      [slug]
    );
    const word = wordRes.rows[0] as unknown as { id: number; use_votes: number; work_votes: number } | undefined;
    if (!word) return { ok: false, use_votes: 0, work_votes: 0 };

    const existingRes = await tx.execute("SELECT vote FROM votes WHERE word_id = ? AND voter_hash = ?", [
      word.id,
      voterHash,
    ]);
    const existing = existingRes.rows[0] as unknown as { vote: number } | undefined;
    if (existing) {
      if (existing.vote === vote) {
        await tx.execute("DELETE FROM votes WHERE word_id = ? AND voter_hash = ?", [word.id, voterHash]);
      } else {
        await tx.execute("UPDATE votes SET vote = ?, created_at = datetime('now') WHERE word_id = ? AND voter_hash = ?", [
          vote,
          word.id,
          voterHash,
        ]);
      }
    } else {
      await tx.execute("INSERT INTO votes (word_id, voter_hash, vote) VALUES (?, ?, ?)", [word.id, voterHash, vote]);
    }
    const countsRes = await tx.execute(
      "SELECT COALESCE(SUM(CASE WHEN vote = 1 THEN 1 ELSE 0 END),0) AS u, COALESCE(SUM(CASE WHEN vote = -1 THEN 1 ELSE 0 END),0) AS w FROM votes WHERE word_id = ?",
      [word.id]
    );
    const counts = countsRes.rows[0] as unknown as { u: number; w: number };
    await tx.execute("UPDATE words SET use_votes = ?, work_votes = ?, updated_at = datetime('now') WHERE id = ?", [
      counts.u,
      counts.w,
      word.id,
    ]);
    return { ok: true, use_votes: counts.u, work_votes: counts.w };
  }).then((r) => {
    // Votes feed the trending/endorsed/contested lenses — drop the cached
    // aggregates so the next ranking call sees the new counts.
    if (r.ok) bustAggregateCache();
    return r;
  });
}

/**
 * Permanently remove a word and its children (votes, revisions, reviews) and
 * repair related-word links on surviving entries. Runs on the caller's
 * executor so it can join an open transaction — the single-word DELETE and the
 * admin batch delete share this exact semantics.
 */
export async function deleteWordCascade(
  tx: { execute: Client["execute"] },
  id: number,
  slug: string
): Promise<void> {
  await tx.execute("DELETE FROM votes WHERE word_id = ?", [id]);
  await tx.execute("DELETE FROM revisions WHERE word_id = ?", [id]);
  await tx.execute("DELETE FROM reviews WHERE word_id = ?", [id]);
  await tx.execute("DELETE FROM words WHERE id = ?", [id]);
  // Clean dangling related-word references on surviving entries.
  const others = await tx.execute("SELECT id, related_words FROM words WHERE related_words LIKE ?", [`%${slug}%`]);
  for (const o of others.rows) {
    let arr: unknown;
    try {
      arr = JSON.parse(String(o.related_words));
    } catch {
      continue;
    }
    if (!Array.isArray(arr)) continue;
    const next = arr.filter((s) => s !== slug);
    if (next.length !== arr.length) {
      await tx.execute("UPDATE words SET related_words = ? WHERE id = ?", [JSON.stringify(next), Number(o.id)]);
    }
  }
}
