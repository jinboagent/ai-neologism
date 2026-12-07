// Import batch-8 tranche translations (de/fr/es) into the local DB.
// Input: wordstoreview/batch-8-tN-{de,fr,es}.json — [{en, pos, word, glosa}]
// For each entry: en slug → concept_id (must exist, must lack this language's
// published row), localized slug (de: Duden ä→ae ö→oe ü→ue ß→ss; fr/es: NFD
// accent strip), collision → -2/-3 suffix. Insert words row: published, badge
// new, input_type='batch8ml'. Idempotent via slug+language existence check.
//
//   node scripts/batch/import-batch8-ml.mjs --dry
//   node scripts/batch/import-batch8-ml.mjs --commit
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

const LANGS = ["de", "fr", "es"];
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

// gather tranche files
const files = fs.readdirSync(WTR).filter((f) => /^batch-8-t\d+-(de|fr|es)\.json$/.test(f)).sort();
console.log(`tranche files: ${files.join(", ")}`);

// slug space is GLOBAL (words.slug is unique across all languages) — a de/fr/es
// word homonymous with an EN slug gets the -2/-3 suffix, per the cross-language
// collision convention.
const slugGlobal = new Set(
  (await db.execute("SELECT slug FROM words WHERE slug NOT LIKE 'zztest%'")).rows.map((x) => String(x.slug))
);

const stats = { inserted: 0, skippedExisting: 0, skippedNoConcept: 0, renamed: 0 };
const problems = [];

for (const file of files) {
  const lang = file.match(/-(de|fr|es)\.json$/)[1];
  const rows = JSON.parse(fs.readFileSync(path.join(WTR, file), "utf8"));
  for (const row of rows) {
    if (!row.en || !row.word || !row.glosa) { problems.push(`${lang}/${row.en || "?"}: missing fields`); continue; }
    const en = await db.execute({
      sql: "SELECT concept_id FROM words WHERE slug = ? AND language='en' AND status='published'",
      args: [row.en],
    });
    if (!en.rows.length) { stats.skippedNoConcept++; problems.push(`${lang}/${row.en}: no published EN row`); continue; }
    const conceptId = Number(en.rows[0].concept_id);
    const already = await db.execute({
      sql: "SELECT 1 FROM words WHERE concept_id = ? AND language = ?",
      args: [conceptId, lang],
    });
    if (already.rows.length) { stats.skippedExisting++; continue; }

    const base = slugify(row.word, lang);
    if (!base) { problems.push(`${lang}/${row.en}: slug empty for "${row.word}"`); continue; }
    let slug = base;
    let n = 2;
    while (slugGlobal.has(slug)) slug = `${base}-${n++}`;
    if (slug !== base) { stats.renamed++; console.log(`  slug renamed: ${base} → ${slug} (${lang}/${row.en})`); }

    if (!DRY) {
      await db.execute({
        sql: `INSERT INTO words (slug, word, pronunciation, part_of_speech, definition, explanation,
                why_this_word, alternatives_json, verification_json, references_json, related_words,
                categories_json, ai_assisted, status, badge, input_type, language, concept_id,
                published_at, created_at, updated_at)
               VALUES (?, ?, NULL, ?, ?, '', '', '[]', '{}', '[]', '[]',
                (SELECT categories_json FROM words WHERE slug = ? AND language='en'), 1,
                'published', 'new', 'batch8ml', ?, ?, datetime('now'), datetime('now'), datetime('now'))`,
        args: [slug, row.word, row.pos || "noun", row.glosa, row.en, lang, conceptId],
      });
      slugGlobal.add(slug);
    }
    stats.inserted++;
  }
}

console.log(`${DRY ? "DRY" : "COMMIT"}: inserted=${stats.inserted} existing=${stats.skippedExisting} noConcept=${stats.skippedNoConcept} collision=${stats.skippedCollision}`);
if (problems.length) { console.log("PROBLEMS:"); for (const p of problems) console.log("  " + p); }
