// Clean dangling related_words references: remove slugs that don't exist as
// published words, keep the rest. Backs up current values before update.
//
//   node scripts/batch/clean-dangling-related.mjs --apply     (Turso)
//   node scripts/batch/clean-dangling-related.mjs --apply --local   (local file DB)
//
import { createClient } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

const APPLY = process.argv.includes("--apply");
const LOCAL = process.argv.includes("--local");

let db;
if (LOCAL) {
  db = createClient({ url: "file:" + path.join(process.cwd(), "data", "ai-neologism.db").replace(/\\/g, "/") });
  console.log("target: LOCAL db");
} else {
  const env = {};
  for (const line of fs.readFileSync(path.join(process.cwd(), ".env.turso"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  db = createClient({ url: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN });
  console.log("target: TURSO");
}

const report = JSON.parse(fs.readFileSync(path.join(process.cwd(), "wordstoreview", "dangling-related-report.json"), "utf8"));
console.log(`rows to clean: ${report.length}`);

const backup = [];
for (const r of report) {
  const cur = await db.execute({
    sql: "SELECT related_words FROM words WHERE id = ?",
    args: [r.id],
  });
  const current = String(cur.rows[0]?.related_words ?? "[]");
  backup.push({ id: r.id, slug: r.slug, before: current, after: JSON.stringify(r.keep) });
  if (!APPLY) {
    console.log(`  [${r.lang}] ${r.slug}: ${current} → ${JSON.stringify(r.keep)}`);
  } else {
    await db.execute({
      sql: "UPDATE words SET related_words = ?, updated_at = datetime('now') WHERE id = ?",
      args: [JSON.stringify(r.keep), r.id],
    });
    console.log(`  cleaned [${r.lang}] ${r.slug}`);
  }
}

if (APPLY) {
  const stamp = new Date().toISOString().slice(0, 10);
  const fname = `wordstoreview/related-words-backup-${LOCAL ? "local-" : "turso-"}${stamp}.json`;
  fs.writeFileSync(fname, JSON.stringify(backup, null, 1), "utf8");
  console.log(`\nbackup → ${fname}`);
} else {
  console.log("\nDRY — re-run with --apply to clean.");
}
