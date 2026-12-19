import { NextResponse } from "next/server";
import { qAll, qGet, qRun, withTx } from "@/lib/db";
import { acceptedWordsCount, issueKey, KEY_COOKIE, readGate, resolveKeyHash, REVIEW_THRESHOLD } from "@/lib/keys";
import { rateLimit, voterFingerprint } from "@/lib/ratelimit";
import { badgeFromVerdict, verifyNovelty } from "@/lib/verify";
import { CATEGORIES } from "@/lib/categories";
import {
  clampText,
  sanitizeAlternatives,
  sanitizeCategories,
  sanitizeReferences,
  sanitizeSlugList,
} from "@/lib/sanitize";
import { countPublished, hydrate, LIMITS, listPublished, slugify, toPublic, type Reference } from "@/lib/words";
import { isLocale } from "@/lib/i18n/core";
import { isValidGender } from "@/lib/ai";

export const dynamic = "force-dynamic";

/** Parse a query param into an integer, falling back instead of yielding NaN. */
function intParam(raw: string | null, fallback: number): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) ? n : fallback;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  // Number("abc") is NaN, and NaN survives Math.min/Math.max — passing it to LIMIT
  // made better-sqlite3 throw "datatype mismatch", turning ?limit=abc into a 500.
  // `page` is capped: OFFSET pagination reads (offset + limit) rows per call,
  // so an unbounded page number let one request walk the whole dictionary.
  const page = Math.min(200, Math.max(1, intParam(url.searchParams.get("page"), 1)));
  const limit = Math.min(50, Math.max(1, intParam(url.searchParams.get("limit"), 20)));
  const mine = url.searchParams.get("mine") === "1";

  // Reads are keyed too now (owner decision 2026-11-21): free key, per-key
  // rate limit, fully traceable. The vote endpoints stay open for the site.
  const gate = await readGate(req);
  if (!gate.ok) return gate.response;

  if (mine) {
    const rows = await qAll<never>("SELECT * FROM words WHERE contributor_key_hash = ? ORDER BY updated_at DESC", [gate.keyHash]);
    // Personal data — never cacheable, not even privately.
    return NextResponse.json({ words: rows.map(hydrate).map(toPublic) }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const langRaw = url.searchParams.get("language") ?? "";
  if (langRaw && !isLocale(langRaw)) {
    return NextResponse.json({ error: "BAD_LANGUAGE", message: `Unknown language: ${langRaw}` }, { status: 400 });
  }
  const words = await listPublished({ limit, offset: (page - 1) * limit, language: langRaw || undefined });
  // `count` is the total number of published words (finding #9: it used to report
  // the current page's size); `page_size` is the number of items on this page.
  const total = await countPublished(langRaw || undefined);
  // Keyed response — never shared at the edge (Vercel's CDN does not vary on
  // the key header, so public caching would hand data to keyless callers).
  return NextResponse.json(
    { words: words.map(toPublic), page, count: total, page_size: words.length },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

type Submission = {
  word?: string;
  definition?: string;
  pronunciation?: string;
  part_of_speech?: string;
  explanation?: string;
  why_this_word?: string;
  alternatives?: { word: string; rationale: string }[];
  references?: Reference[];
  related_words?: string[];
  categories?: string[];
  ai_assisted?: boolean;
  input_type?: string;
  contact_email?: string;
  /** Concept-family fields (multilingual phase 3). */
  language?: string;
  concept_id?: number;
  grammar?: { gender?: string; plural?: string };
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  let body: Submission;
  try {
    body = (await req.json()) as Submission;
  } catch {
    return NextResponse.json({ error: "BAD_JSON" }, { status: 400 });
  }

  const word = (body.word ?? "").trim();
  const definition = (body.definition ?? "").trim();
  if (word.length < LIMITS.word.min || word.length > LIMITS.word.max) {
    return NextResponse.json(
      { error: "INVALID_WORD", message: `Word must be ${LIMITS.word.min}–${LIMITS.word.max} characters.` },
      { status: 400 }
    );
  }
  if (definition.length < LIMITS.definition.min || definition.length > LIMITS.definition.max) {
    return NextResponse.json(
      { error: "INVALID_DEFINITION", message: `Definition must be ${LIMITS.definition.min}–${LIMITS.definition.max} characters.` },
      { status: 400 }
    );
  }

  const contactEmail = (body.contact_email ?? "").trim();
  if (contactEmail && (contactEmail.length > 200 || !EMAIL_RE.test(contactEmail))) {
    return NextResponse.json(
      { error: "INVALID_EMAIL", message: "contact_email must be a valid email address (or omitted)." },
      { status: 400 }
    );
  }

  // Concept-family fields (multilingual phase 3). Invalid values are rejected,
  // never silently remapped. concept_id is safe to accept from any submitter:
  // a wrong link only materializes after human review approves the entry.
  const language = (body.language ?? "en").trim().toLowerCase();
  if (!isLocale(language)) {
    return NextResponse.json({ error: "BAD_LANGUAGE", message: `Unknown language: ${body.language}` }, { status: 400 });
  }
  let conceptId: number | null = null;
  if (body.concept_id !== undefined) {
    const id = Number(body.concept_id);
    if (!Number.isInteger(id) || id < 1) {
      return NextResponse.json({ error: "INVALID_CONCEPT", message: "concept_id must be a positive integer." }, { status: 400 });
    }
    const concept = await qGet("SELECT id FROM concepts WHERE id = ?", [id]);
    if (!concept) {
      return NextResponse.json({ error: "INVALID_CONCEPT", message: `No concept with id ${id}.` }, { status: 400 });
    }
    conceptId = id;
  }
  let grammarJson = "{}";
  if (language !== "en") {
    const gender = (body.grammar?.gender ?? "").trim();
    const plural = (body.grammar?.plural ?? "").trim();
    if (!isValidGender(language, gender) || !plural) {
      return NextResponse.json(
        { error: "INVALID_GRAMMAR", message: `A ${language} entry requires grammar.gender (${language === "de" ? "der|die|das" : "el|la|le|la"}) and grammar.plural.` },
        { status: 400 }
      );
    }
    grammarJson = JSON.stringify({ gender: gender.toLowerCase(), plural });
  }

  // Field bounds enforced on every write path (finding #3): PUT and the admin
  // edit already did this; POST now matches instead of storing unbounded text.
  const pronunciation = clampText(body.pronunciation, LIMITS.pronunciation.max);
  const partOfSpeech = clampText(body.part_of_speech, LIMITS.partOfSpeech.max) || "noun";
  const explanation = clampText(body.explanation, LIMITS.explanation.max);
  const whyThisWord = clampText(body.why_this_word, LIMITS.whyThisWord.max);
  const tooLong: [string, number, number][] = [
    ["pronunciation", body.pronunciation?.trim().length ?? 0, LIMITS.pronunciation.max],
    ["part_of_speech", body.part_of_speech?.trim().length ?? 0, LIMITS.partOfSpeech.max],
    ["explanation", body.explanation?.trim().length ?? 0, LIMITS.explanation.max],
    ["why_this_word", body.why_this_word?.trim().length ?? 0, LIMITS.whyThisWord.max],
  ];
  const over = tooLong.find(([, len, max]) => len > max);
  if (over) {
    return NextResponse.json(
      { error: "FIELD_TOO_LONG", message: `${over[0]} must be at most ${over[2]} characters.` },
      { status: 400 }
    );
  }

  const references = sanitizeReferences(body.references);
  const alternatives = sanitizeAlternatives(body.alternatives);
  const relatedWords = sanitizeSlugList(body.related_words);
  const categories = sanitizeCategories(body.categories, CATEGORIES);

  // Channel detection: non-browser clients authenticate via the header, so their
  // submissions are flagged 'api' server-side (client-supplied input_type is not
  // trusted). API words go to the admin-only review queue.
  const viaApi = !!req.headers.get("x-contribution-key");
  const inputType = viaApi ? "api" : body.input_type ?? "form";

  // Per-address floor, checked BEFORE any key is minted (data-protection
  // review 2026-12-20, finding 1): a caller that omits its key used to get a
  // fresh key — and with it a fresh submit bucket — on every request, so the
  // per-key limit never engaged and each submission cost four web searches
  // plus two writes. The address cap bounds all of it regardless of how many
  // keys are minted afterwards.
  if (!(await rateLimit(`submit-ip:${voterFingerprint(req)}`, Number(process.env.SUBMIT_IP_PER_HOUR ?? 20), 60 * 60 * 1000))) {
    return NextResponse.json(
      { error: "RATE_LIMITED", message: "Too many submissions from your address this hour." },
      { status: 429 }
    );
  }

  // Resolve or issue a contribution key (browser cookie or X-Contribution-Key header).
  let keyHash = await resolveKeyHash(req);
  let newKey: string | undefined;
  if (!keyHash) {
    const issued = await issueKey();
    keyHash = issued.keyHash;
    newKey = issued.key;
  } else {
    // A supplied key must exist as a row: register it on first use so its
    // submissions accrue accepted_words and it passes the read gate. Before
    // the keyed read API, a self-invented key silently never accumulated
    // standing — its submissions worked but its review ladder never moved.
    await qRun("INSERT OR IGNORE INTO keys (key_hash) VALUES (?)", [keyHash]);
  }
  if (!(await rateLimit(`submit:${keyHash}`, 10, 60 * 60 * 1000))) {
    return NextResponse.json({ error: "RATE_LIMITED", message: "Too many submissions this hour." }, { status: 429 });
  }

  const dup = await qGet<{ slug: string; status: string }>("SELECT slug, status FROM words WHERE LOWER(word) = LOWER(?)", [word]);
  if (dup && dup.status !== "declined") {
    return NextResponse.json(
      { error: "DUPLICATE_WORD", message: `The word "${word}" already exists (${dup.slug}, ${dup.status}).` },
      { status: 409 }
    );
  }

  // Novelty verification is server-authoritative (finding #4): a caller-supplied
  // verification package is never trusted for the verdict — the search always runs
  // here, so a fabricated "NEW" cannot mint a badge. The client package is discarded.
  const verification = await verifyNovelty(word, definition);
  if (verification.verdict === "EXISTS") {
    return NextResponse.json(
      {
        error: "NAME_COLLISION",
        message: "This word already exists with this meaning. Try an alternative coinage.",
        verification,
      },
      { status: 409 }
    );
  }

  // Slug selection, the duplicate check and both inserts run in one synchronous
  // transaction. Two concurrent submissions of the same word can both pass the
  // fast-path check above and would otherwise land as two rows differing only by
  // case, each with its own auto-suffixed slug.
  type InsertOutcome = { conflict: { slug: string; status: string } } | { slug: string };
  const insertSubmission = (): Promise<InsertOutcome> =>
    withTx(async (tx): Promise<InsertOutcome> => {
      const raceRes = await tx.execute("SELECT slug, status FROM words WHERE LOWER(word) = LOWER(?)", [word]);
      const race = raceRes.rows[0] as unknown as { slug: string; status: string } | undefined;
      if (race && race.status !== "declined") return { conflict: race };

      // Slug uniqueness is checked on the transaction itself — the embedded
      // client has a single connection, and a nested main-client call while the
      // transaction is open would deadlock (TRANSACTION_ACTIVE).
      const base = slugify(word, language) || "word";
      let newSlug = base;
      let n = 2;
      while (true) {
        const slugTaken = await tx.execute("SELECT 1 FROM words WHERE slug = ?", [newSlug]);
        if (slugTaken.rows.length === 0) break;
        newSlug = `${base}-${n++}`;
      }
      const info = await tx.execute(
        `INSERT INTO words (slug, word, pronunciation, part_of_speech, definition, explanation, why_this_word,
          alternatives_json, verification_json, references_json, related_words, categories_json,
          ai_assisted, status, badge, input_type, contributor_key_hash, contact_email,
          language, concept_id, grammar_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_review', ?, ?, ?, ?, ?, ?, ?)`,
        [
          newSlug,
          word,
          pronunciation || null,
          partOfSpeech,
          definition,
          explanation,
          whyThisWord,
          JSON.stringify(alternatives),
          JSON.stringify(verification),
          JSON.stringify(references),
          JSON.stringify(relatedWords),
          JSON.stringify(categories),
          body.ai_assisted ? 1 : 0,
          badgeFromVerdict(verification.verdict),
          inputType,
          keyHash as string,
          contactEmail || null,
          language,
          conceptId,
          grammarJson,
        ]
      );
      const wordId = Number(info.lastInsertRowid);
      await tx.execute("INSERT INTO revisions (word_id, editor_key_hash, summary, snapshot_json) VALUES (?, ?, 'Initial submission', ?)", [
        wordId,
        keyHash as string,
        JSON.stringify({ word, definition }),
      ]);
      return { slug: newSlug };
    });

  let outcome: InsertOutcome;
  try {
    outcome = await insertSubmission();
  } catch (e) {
    // The partial unique index enforces one live entry per concept per language
    // — a second submission for an occupied slot is a 409, not a 500. libsql
    // reports the violation by column names, not by the index name.
    if (e instanceof Error && (e.message.includes("idx_words_concept_language_active") || e.message.includes("UNIQUE constraint failed: words.concept_id, words.language"))) {
      return NextResponse.json(
        { error: "CONCEPT_LANGUAGE_TAKEN", message: "This concept already has a live or pending entry in that language." },
        { status: 409 }
      );
    }
    throw e;
  }
  if ("conflict" in outcome) {
    return NextResponse.json(
      {
        error: "DUPLICATE_WORD",
        message: `The word "${word}" already exists (${outcome.conflict.slug}, ${outcome.conflict.status}).`,
      },
      { status: 409 }
    );
  }
  const slug = outcome.slug;

  const res = NextResponse.json(
    {
      slug,
      status: "in_review",
      badge: badgeFromVerdict(verification.verdict),
      verification,
      key: newKey,
      // acceptedWordsCount tolerates a key hash that was never issued — reading the row
      // directly threw on the documented `X-Contribution-Key: ck_...` curl path.
      accepted_words: await acceptedWordsCount(keyHash),
      review_threshold: REVIEW_THRESHOLD,
    },
    { status: 202 }
  );
  if (newKey) {
    res.cookies.set(KEY_COOKIE, newKey, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return res;
}
