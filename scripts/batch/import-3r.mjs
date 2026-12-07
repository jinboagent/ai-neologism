// Import the approved batch-3R replacement words into the local DB.
// 1 concept per word + 1 EN row (matching the batch-2/3 'batch' shape):
//   status='published', badge='new', input_type='batch', published_at=now.
// Related words are resolved to published slugs AFTER all inserts (so
// replacement→replacement links resolve), filtered to what exists.
// Also: the 15 form-occupied REVISE originals held in_review are declined
// with a pointer to their replacement.
//
//   node scripts/batch/import-3r.mjs            (dry-run default)
//   node scripts/batch/import-3r.mjs --commit
//
import { createClient } from "@libsql/client";
import fs from "node:fs";

const DRY = !process.argv.includes("--commit");
const db = createClient({ url: `file:data/ai-neologism.db`.replace(/\\/g, "/") });

const REJECTED = new Set(["unopenables", "smilegrind"]);
const HELD_ORIGINALS = ["repsplaining","setlock","crushcardio","cairnvanity","bleacherlaw","shadeempire","goaliegap","rookierites","remotegrandstand","funfront","lanesort","hedgebleed","slanglag"];

const entries = JSON.parse(fs.readFileSync("wordstoreview/batch-3r-all.json", "utf8"))
  .filter((e) => !REJECTED.has(e.word));

// resolve related names to slugs after insert — build a name→slug map of
// (a) all entries being inserted, (b) already-published DB words
const existing = await db.execute("SELECT slug, word FROM words WHERE status='published'");
const nameToSlug = new Map(existing.rows.map((r) => [String(r.word).toLowerCase(), String(r.slug)]));
for (const e of entries) nameToSlug.set(e.word.toLowerCase(), e.word); // slugs = words (already lowercase ascii)

let inserted = 0, skipped = 0;
const relatedUpdates = [];
const declined = [];

for (const e of entries) {
  const dupe = await db.execute({ sql: "SELECT slug FROM words WHERE slug = ? OR LOWER(word) = LOWER(?)", args: [e.word, e.word] });
  if (dupe.rows.length > 0) { console.log(`SKIP ${e.word} (already exists)`); skipped++; continue; }

  if (DRY) { inserted++; continue; }

  const concept = await db.execute("INSERT INTO concepts (label) VALUES (?)", [e.word]);
  const conceptId = Number(concept.lastInsertRowid);
  await db.execute({
    sql: `INSERT INTO words (slug, word, pronunciation, part_of_speech, definition, explanation,
            why_this_word, alternatives_json, verification_json, references_json, related_words,
            categories_json, ai_assisted, status, badge, input_type, language, concept_id,
            published_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, '[]', '{}', '[]', '[]', ?, 1, 'published', 'new', 'batch', 'en', ?,
            datetime('now'), datetime('now'), datetime('now'))`,
    args: [e.word, e.word, e.pronunciation || null, e.pos || "noun", e.definition, e.explanation || "",
           e.why || "", JSON.stringify(e.categories ? e.categories.split(",").map((s) => s.trim()).filter(Boolean) : []),
           conceptId],
  });
  inserted++;
  // stash related names for the second pass
  const rel = (e.related || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (rel.length) relatedUpdates.push({ word: e.word, rel });
}

if (!DRY) {
  // related_words pass: only link to slugs that now exist as published
  const slugs = new Set((await db.execute("SELECT slug FROM words WHERE status='published'")).rows.map((r) => String(r.slug)));
  for (const { word, rel } of relatedUpdates) {
    const linked = rel.map((n) => nameToSlug.get(n)).filter((s) => s && slugs.has(s));
    if (linked.length) {
      await db.execute({ sql: "UPDATE words SET related_words = ? WHERE slug = ?", args: [JSON.stringify(linked), word] });
    }
  }
  // decline the 15 form-occupied REVISE originals
  for (const slug of HELD_ORIGINALS) {
    const res = await db.execute({
      sql: "UPDATE words SET status='declined', return_notes = ?, updated_at = datetime('now') WHERE slug = ? AND status='in_review'",
      args: ["Form occupied by an existing product/phrase — REVISE slot replaced by a batch-3R re-derivation.", slug],
    });
    if (Number(res.rowsAffected) > 0) declined.push(slug);
  }
}

console.log(`\n${DRY ? "DRY RUN" : "COMMITTED"}: inserted=${inserted} skipped=${skipped} declined-originals=${declined.length}`);
if (declined.length) console.log("declined:", declined.join(", "));
