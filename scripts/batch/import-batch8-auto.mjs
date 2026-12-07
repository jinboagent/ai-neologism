// Import batch-8 auto-translated words (from translate-all-remaining.py output).
// Input: wordstoreview/batch-8-auto-all.json — [{en_slug, de_word, de_glosa, fr_word, fr_glosa, es_word, es_glosa}]
// For each: en_slug → concept_id → insert de/fr/es rows (published, badge new, input_type batch8ml).
// Idempotent via concept+language existence check. Slug: global space, auto -2/-3 suffix.
//
//   node scripts/batch/import-batch8-auto.mjs --dry
//   node scripts/batch/import-batch8-auto.mjs --commit
//
import { createRequire } from "module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire(new URL("../../package.json", import.meta.url));
const { createClient } = require("@libsql/client");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "..");
const WTR = path.join(ROOT, "wordstoreview");
const DRY = !process.argv.includes("--commit");
const db = createClient({ url: "file:" + path.join(ROOT, "data", "ai-neologism.db") });

function slugify(word, lang) {
  let s = word;
  if (lang === "de") {
    s = s.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
         .replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue");
  } else {
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  return s.toLowerCase().trim().replace(/[^a-z0-9\s_-]/g, "").replace(/[\s_]+/g, "-")
          .replace(/-+/g, "-").replace(/^-|-$/g, "");
}

const entries = JSON.parse(fs.readFileSync(path.join(WTR, "batch-8-auto-all.json"), "utf8"));
console.log(`auto-translations: ${entries.length}`);

const slugGlobal = new Set(
  (await db.execute("SELECT slug FROM words WHERE slug NOT LIKE 'zztest%'")).rows.map((x) => String(x.slug))
);

const LANGS = ["de", "fr", "es"];
const stats = { inserted: 0, skippedExisting: 0, skippedNoConcept: 0, renamed: 0 };
const problems = [];

for (const entry of entries) {
  const enSlug = entry.en_slug;
  if (!enSlug) continue;

  const en = await db.execute({
    sql: "SELECT concept_id FROM words WHERE slug = ? AND language='en' AND status='published'",
    args: [enSlug],
  });
  if (!en.rows.length) { stats.skippedNoConcept++; problems.push(`no EN row: ${enSlug}`); continue; }
  const conceptId = Number(en.rows[0].concept_id);

  for (const lang of LANGS) {
    const word = entry[`${lang}_word`];
    const glosa = entry[`${lang}_glosa`];
    if (!word || !glosa) continue;

    const already = await db.execute({
      sql: "SELECT 1 FROM words WHERE concept_id = ? AND language = ?",
      args: [conceptId, lang],
    });
    if (already.rows.length) { stats.skippedExisting++; continue; }

    const base = slugify(word, lang);
    if (!base) { problems.push(`${lang}/${enSlug}: empty slug for "${word}"`); continue; }
    let slug = base;
    let n = 2;
    while (slugGlobal.has(slug)) slug = `${base}-${n++}`;
    if (slug !== base) stats.renamed++;

    if (!DRY) {
      await db.execute({
        sql: `INSERT INTO words (slug, word, pronunciation, part_of_speech, definition, explanation,
                why_this_word, alternatives_json, verification_json, references_json, related_words,
                categories_json, ai_assisted, status, badge, input_type, language, concept_id,
                published_at, created_at, updated_at)
               VALUES (?, ?, NULL, 'noun', ?, '', '', '[]', '{}', '[]', '[]',
                (SELECT categories_json FROM words WHERE slug = ? AND language='en'), 1,
                'published', 'new', 'batch8ml', ?, ?, datetime('now'), datetime('now'), datetime('now'))`,
        args: [slug, word, glosa, enSlug, lang, conceptId],
      });
      slugGlobal.add(slug);
    } else {
      slugGlobal.add(slug);
    }
    stats.inserted++;
  }
}

console.log(`${DRY ? "DRY" : "COMMIT"}: inserted=${stats.inserted} existing=${stats.skippedExisting} noConcept=${stats.skippedNoConcept} renamed=${stats.renamed}`);
if (problems.length) {
  console.log(`PROBLEMS (${problems.length}):`);
  for (const p of problems.slice(0, 20)) console.log("  " + p);
}
